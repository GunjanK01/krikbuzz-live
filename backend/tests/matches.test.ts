import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { test } from "node:test";
import { once } from "node:events";
import { Pool } from "pg";
import { WebSocket } from "ws";
import { createApp } from "../src/app.ts";
import { attachHub } from "../src/realtime/hub.ts";
import { getTestDatabaseUrl } from "../src/config/testDatabase.ts";
import { setupDatabase } from "../src/db/setup.ts";
import { ingestBall } from "../src/services/ingestBall.ts";
import type { Delivery } from "../src/types.ts";

const dot: Delivery = { batRuns: 0, extras: 0, extraType: null, dismissal: null };

test("V1 API exposes stored deliveries in order and scopes scoring to the current cycle", async (t) => {
  const connectionString = getTestDatabaseUrl();
  const pool = new Pool({ connectionString, connectionTimeoutMillis: 10_000 });
  const id = `test-${randomUUID()}`;
  const email = `${id}@example.com`;
  const server = createServer();
  const hub = attachHub(server, pool);
  server.on("request", createApp(pool, { jwtSecret: randomUUID(), publish: hub.publish }));
  let inserted = false;
  t.after(async () => {
    try {
      await hub.close();
      if (server.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
      if (inserted) {
        await pool.query("DELETE FROM matches WHERE id = $1", [id]);
        await pool.query("DELETE FROM users WHERE email = $1", [email]);
      }
    } finally {
      await pool.end();
    }
  });

  await setupDatabase(pool);
  await pool.query("INSERT INTO matches (id, home_team, away_team) VALUES ($1, 'India', 'Australia')", [id]);
  inserted = true;
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const get = (path: string) => fetch(`http://127.0.0.1:${address.port}${path}`);
  const matchPath = `/api/matches/${id}`;
  assert.deepEqual(await (await get("/api/health")).json(), { status: "ok" });
  const onOrigin = (origin: string) => fetch(`http://127.0.0.1:${address.port}/api/health`, { headers: { Origin: origin } });
  assert.equal((await onOrigin("http://localhost:3000")).headers.get("Access-Control-Allow-Origin"), "http://localhost:3000");
  assert.equal((await onOrigin("https://another.example")).headers.get("Access-Control-Allow-Origin"), null);
  assert.deepEqual(await (await get(`${matchPath}/balls`)).json(), { balls: [] });

  await assert.rejects(ingestBall(pool, id, { ...dot, batRuns: -1 }), { code: "23514" });
  const wide = await ingestBall(pool, id, { ...dot, extras: 1, extraType: "wide" });
  assert.equal(wide.seq, 1);
  const wickets = await Promise.all(Array.from({ length: 10 }, () =>
    ingestBall(pool, id, { ...dot, dismissal: "bowled" })));
  assert.deepEqual(wickets.map((ball) => ball.seq).sort((a, b) => a - b),
    Array.from({ length: 10 }, (_, i) => i + 2));
  const chase = await ingestBall(pool, id, { ...dot, batRuns: 2 });
  assert.equal(chase.innings, 2);
  const rollover = await ingestBall(pool, id, dot);
  assert.equal(rollover.cycle, 2);
  assert.equal(rollover.seq, 13);

  const replay = await (await get(`${matchPath}/balls?since=10`)).json();
  assert.deepEqual(replay.balls.map((ball: { seq: number }) => ball.seq), [11, 12, 13]);
  const snapshot = await (await get("/api/matches")).json();
  const match = snapshot.matches.find((entry: { id: string }) => entry.id === id);
  assert.equal(match.lastSeq, 13);
  assert.deepEqual(match.scoreboard[0], { innings: 1, runs: 0, wickets: 0, legalBalls: 1, overs: "0.1", runRate: 0 });
  assert.equal((await get(`${matchPath}/balls?since=-1`)).status, 400);
  assert.equal((await get("/api/matches/missing-match/balls")).status, 404);

  const post = (path: string, payload?: object, token?: string) => fetch(`http://127.0.0.1:${address.port}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
  const simulatePath = `${matchPath}/simulate`;
  const password = "test-only password";
  assert.equal((await post(simulatePath)).status, 401);
  assert.equal((await post("/api/auth/signup", { email, password: "é".repeat(37), name: "Test Fan" })).status, 400);
  assert.equal((await post("/api/auth/signup", { email, password: "short", name: "Test Fan" })).status, 400);
  const created = await post("/api/auth/signup", { email: ` ${email.toUpperCase()} `, password, name: "Test Fan", role: "admin" });
  assert.equal(created.status, 201);
  const { user } = await created.json();
  assert.deepEqual(user, { id: user.id, email, name: "Test Fan", role: "fan" });
  assert.equal((await post("/api/auth/signup", { email, password, name: "Duplicate" })).status, 409);
  assert.equal((await post("/api/auth/login", { email, password: "wrong password" })).status, 401);
  const login = await post("/api/auth/login", { email: ` ${email.toUpperCase()} `, password });
  assert.equal(login.status, 200);
  const { token, user: loggedIn } = await login.json();
  assert.deepEqual(loggedIn, user);
  assert.equal((await post(simulatePath, {}, token)).status, 403);
  await pool.query("UPDATE users SET role = 'admin' WHERE id = $1", [user.id]);
  assert.equal((await post("/api/matches/missing-match/simulate", undefined, token)).status, 404);
  assert.equal((await post(simulatePath, { batRuns: -1, extras: 0 }, token)).status, 400);

  const endpoint = `ws://127.0.0.1:${address.port}/ws`;
  for (const [query, code] of [
    ["since=0", 1008], [`matchId=${id}&since=-1`, 1008],
    [`matchId=${id}&token=query-token`, 1008], ["matchId=missing-match&since=0", 4404],
  ] as const) {
    const socket = new WebSocket(`${endpoint}?${query}`);
    const [actual] = await once(socket, "close", { signal: AbortSignal.timeout(5000) });
    assert.equal(actual, code);
  }

  const first = observe(`${endpoint}?matchId=${id}&since=10`);
  await first.waitForReady();
  assert.deepEqual(first.balls.map((ball) => ball.seq), [11, 12, 13]);
  assert.deepEqual(first.balls.map((ball) => ball.cycle), [1, 1, 2]);
  const createdBall = await post(simulatePath, { batRuns: 4, extras: 0 }, token);
  assert.equal(createdBall.status, 201);
  assert.equal((await createdBall.json()).ball.seq, 14);
  await first.waitForSeq(14);
  await first.close();

  assert.equal((await post(simulatePath, undefined, token)).status, 201);
  assert.equal((await post(simulatePath, {}, token)).status, 201);
  const resumed = observe(`${endpoint}?matchId=${id}&since=14`);
  const live = post(simulatePath, { batRuns: 0, extras: 1, extraType: "wide" }, token);
  await resumed.waitForReady();
  assert.equal((await live).status, 201);
  await resumed.waitForSeq(17);
  assert.deepEqual(resumed.balls.map((ball) => ball.seq), [15, 16, 17]);
  assert.equal(resumed.balls.at(-1)?.extraType, "wide");
  await resumed.close();

  await pool.query("UPDATE users SET role = 'fan' WHERE id = $1", [user.id]);
  assert.equal((await post(simulatePath, {}, token)).status, 403);
  await pool.query("DELETE FROM users WHERE id = $1", [user.id]);
  assert.equal((await post(simulatePath, {}, token)).status, 401);
});

function observe(url: string) {
  const socket = new WebSocket(url);
  const balls: Array<{ seq: number; cycle: number; extraType: string | null }> = [];
  let ready = false;
  let failure: Error | undefined;
  socket.on("error", (error) => { failure = error; });
  socket.on("message", (raw) => {
    const message = JSON.parse(raw.toString());
    if (message.type === "ball") balls.push(message);
    if (message.type === "ready") ready = true;
  });

  async function waitFor(predicate: () => boolean) {
    const deadline = Date.now() + 5000;
    while (!predicate()) {
      if (failure) throw failure;
      assert.ok(socket.readyState !== WebSocket.CLOSED && Date.now() < deadline, "Waiting for WS deliveries");
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }

  return {
    balls,
    waitForReady: () => waitFor(() => ready),
    waitForSeq: (seq: number) => waitFor(() => (balls.at(-1)?.seq ?? 0) >= seq),
    async close() {
      const closed = once(socket, "close", { signal: AbortSignal.timeout(5000) });
      socket.close();
      await closed;
    },
  };
}
