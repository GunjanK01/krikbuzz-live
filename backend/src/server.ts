import { createServer } from "node:http";
import { Pool } from "pg";
import { createApp } from "./app.ts";
import { attachHub } from "./realtime/hub.ts";
import { createLlmClient } from "./services/llmClient.ts";
import { createChatModerator } from "./services/moderation.ts";
import { startSimulator } from "./services/simulator.ts";

export async function startServer() {
  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret?.trim()) throw new Error("JWT_SECRET is required.");
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("Set DATABASE_URL to the Neon application connection string.");
  const port = Number(process.env.PORT) || 4000;
  const pool = new Pool({ connectionString, connectionTimeoutMillis: 10_000 });
  pool.on("error", (error) => console.error("Idle database connection failed", error));
  const app = createApp(pool, {
    jwtSecret,
    corsOrigin: process.env.CORS_ORIGIN,
    publish: (ball, leaderboard) => hub.publish(ball, leaderboard),
    publishChat: (message) => hub.publishChat(message),
    moderate: createChatModerator(createLlmClient({
      baseUrl: process.env.LLM_BASE_URL,
      apiKey: process.env.LLM_API_KEY,
      model: process.env.LLM_MODEL,
    })),
  });
  const server = createServer(app);
  const hub = attachHub(server, pool);

  try {
    const { rows } = await pool.query("SELECT id FROM matches WHERE id = 'demo'");
    if (!rows.length) throw new Error("Demo match is missing. Run npm run db:setup first.");
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, () => {
        server.off("error", reject);
        resolve();
      });
    });
  } catch (error) {
    await hub.close().finally(() => pool.end());
    throw error;
  }

  const stopSimulator = startSimulator(pool, hub.publish);
  console.log(`API on port ${port}`);

  let closing = false;
  async function shutdown() {
    if (closing) return;
    closing = true;
    const forceExit = setTimeout(() => {
      console.error("Server shutdown timed out");
      process.exit(1);
    }, 10_000).unref();
    const pendingDelivery = stopSimulator();
    const hubClosed = hub.close();
    const serverClosed = new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
    server.closeIdleConnections?.();
    try {
      const results = await Promise.allSettled([pendingDelivery, hubClosed, serverClosed]);
      for (const result of results) if (result.status === "rejected") throw result.reason;
    } finally {
      try {
        await pool.end();
      } finally {
        clearTimeout(forceExit);
      }
    }
  }
  function onSignal() {
    void shutdown().catch((error: unknown) => {
      console.error("Shutdown failed", error);
      process.exitCode = 1;
    });
  }
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);
}
