import { createServer } from "node:http";
import { Pool } from "pg";
import { createApp } from "./app.ts";
import { startSimulator } from "./services/simulator.ts";

export async function startServer() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("Set DATABASE_URL to the Neon application connection string.");
  const port = Number(process.env.PORT) || 4000;
  const pool = new Pool({ connectionString, connectionTimeoutMillis: 10_000 });
  pool.on("error", (error) => console.error("Idle database connection failed", error));
  const server = createServer(createApp(pool));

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
    await pool.end();
    throw error;
  }

  const stopSimulator = startSimulator(pool);
  console.log(`API on port ${port}`);

  let closing = false;
  async function shutdown() {
    if (closing) return;
    closing = true;
    const serverClosed = new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
    try {
      await Promise.all([serverClosed, stopSimulator()]);
    } finally {
      await pool.end();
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
