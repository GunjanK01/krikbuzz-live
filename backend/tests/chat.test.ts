import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { Pool } from "pg";
import { WebSocket } from "ws";
import { createApp } from "../src/app.ts";
import { getTestDatabaseUrl } from "../src/config/testDatabase.ts";
import { setupDatabase } from "../src/db/setup.ts";
import { attachHub } from "../src/realtime/hub.ts";
import { createLlmClient } from "../src/services/llmClient.ts";
import { createChatModerator } from "../src/services/moderation.ts";

test("public history and authenticated chat enforce moderation, rate limits and match-scoped live delivery", { timeout: 45_000 }, async (t) => {
  const pool = new Pool({ connectionString: getTestDatabaseUrl(), connectionTimeoutMillis: 10_000 });
  const id = `chat-test-${randomUUID()}`;
  const other = `${id}-other`;
  const email = `fan@${id}.example.com`;
  let time = 50_000;
  let calls = 0;
  const client = createLlmClient({ baseUrl: "https://unused.example/v1", apiKey: "mock-key", model: "mock-model" }, {
    timeoutMs: 10,
    fetch: async (_url, init) => {
      const text = JSON.parse(JSON.parse(String(init?.body)).messages[1].content).text;
      if (text === "timeout test") return new Promise<Response>(() => {});
      if (text === "provider error") return new Response(null, { status: 429 });
      const verdict = text === "blocked test"
        ? { allowed: false, reason: "raw internal model output", category: "untrusted category" }
        : { allowed: true };
      return Response.json({ choices: [{ message: { content: JSON.stringify(verdict) } }] });
    },
  });
  const moderate = createChatModerator(client);
  const app = createApp(pool, {
    jwtSecret: randomUUID(),
    now: () => time,
    moderate: async (text) => {
      calls++;
      return moderate(text);
    },
    publishChat: (message) => hub.publishChat(message),
  });
  const server = createServer(app);
  const hub = attachHub(server, pool);
  let inserted = false;
  t.after(async () => {
    try {
      await hub.close();
      if (server.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
      if (inserted) {
        await pool.query("DELETE FROM matches WHERE id IN ($1, $2)", [id, other]);
        await pool.query("DELETE FROM users WHERE email = $1", [email]);
      }
    } finally {
      await pool.end();
    }
  });

  await setupDatabase(pool);
  await pool.query("INSERT INTO matches (id, home_team, away_team) VALUES ($1, 'India', 'Australia'), ($2, 'India', 'Australia')", [id, other]);
  inserted = true;
  const listening = once(server, "listening", { signal: AbortSignal.timeout(5000) });
  server.listen(0, "127.0.0.1");
  await listening;
  const address = server.address();
  assert.ok(address && typeof address !== "string");

  const path = (match: string) => `/api/matches/${match}/chat`;
  const request = (route: string, body?: object, token?: string) => fetch(`http://127.0.0.1:${address.port}${route}`, {
    method: body ? "POST" : "GET",
    headers: {
      Origin: "http://localhost:3000",
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });

  assert.equal((await request(path(id), { text: "hi" })).status, 401);
  assert.equal((await request(path("missing"))).status, 404);
  assert.deepEqual(await (await request(path(id))).json(), { messages: [] });
  const signup = await request("/api/auth/signup", { email, name: "Fan", password: "test-only password" });
  assert.equal(signup.status, 201);
  const { token, user } = await signup.json();
  for (const text of [5, " \n", "x".repeat(281)]) assert.equal((await request(path(id), { text }, token)).status, 400);
  assert.equal((await request(path("missing"), { text: "hi" }, token)).status, 404);
  assert.equal(calls, 0);

  const listen = (match: string) => {
    const socket = new WebSocket(`ws://127.0.0.1:${address.port}/ws?matchId=${match}&since=0`);
    const frames: Array<Record<string, unknown>> = [];
    let error: Error | undefined;
    socket.on("message", (raw) => { frames.push(JSON.parse(raw.toString())); });
    socket.on("error", (failure) => { error = failure; });
    return {
      frames,
      async waitFor(type: string, count = 1) {
        const expires = Date.now() + 5000;
        while (frames.filter((frame) => frame.type === type).length < count) {
          if (error) throw error;
          assert.ok(Date.now() < expires, `Waiting for ${type} frame`);
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
      },
    };
  };
  const room = listen(id);
  const separateRoom = listen(other);
  await Promise.all([room.waitFor("ready"), separateRoom.waitFor("ready")]);

  const rejected = await request(path(id), { text: "blocked test" }, token);
  assert.equal(rejected.status, 422);
  assert.deepEqual(await rejected.json(), { error: "This message didn't pass moderation. Edit it and try again." });
  for (const text of ["timeout test", "provider error"]) {
    const failed = await request(path(id), { text }, token);
    assert.equal(failed.status, 503);
    assert.match((await failed.json()).error, /temporarily unavailable/);
    assert.equal(failed.headers.get("Retry-After"), null);
  }

  const messageOne = await request(path(id), {
    text: "  Nice catch!  ", userId: randomUUID(), userName: "Forged name",
  }, token);
  assert.equal(messageOne.status, 201);
  const { message: first } = await messageOne.json();
  assert.deepEqual(first, {
    id: first.id, matchId: id, userId: user.id, userName: "Fan", text: "Nice catch!", createdAt: first.createdAt,
  });
  const messageTwo = await request(path(id), { text: "<strong>Good over</strong>" }, token);
  assert.equal(messageTwo.status, 201);
  const { message: second } = await messageTwo.json();
  await room.waitFor("chat", 2);

  assert.equal(calls, 5);
  time += 2_501;
  const limited = await request(path(other), { text: "chat in another match" }, token);
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("Retry-After"), "8");
  assert.equal(limited.headers.get("Access-Control-Expose-Headers"), "Retry-After");
  assert.equal(calls, 5);

  assert.deepEqual(await (await request(path(id))).json(), { messages: [first, second] });
  assert.deepEqual(await (await request(`${path(id)}?limit=1`)).json(), { messages: [second] });
  assert.deepEqual(await (await request(path(other))).json(), { messages: [] });
  assert.deepEqual(room.frames.filter(({ type }) => type === "chat"), [
    { type: "chat", matchId: id, message: first }, { type: "chat", matchId: id, message: second },
  ]);

  time = 60_000;
  const allowed = await request(path(other), { text: "new window" }, token);
  assert.equal(allowed.status, 201);
  const { message } = await allowed.json();
  await separateRoom.waitFor("chat");
  assert.deepEqual(separateRoom.frames.filter(({ type }) => type === "chat"), [
    { type: "chat", matchId: other, message },
  ]);
  assert.equal(room.frames.filter(({ type }) => type === "chat").length, 2);
  assert.equal(calls, 6);
});
