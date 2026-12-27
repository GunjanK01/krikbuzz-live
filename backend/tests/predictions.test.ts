import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { Pool } from "pg";
import { WebSocket } from "ws";
import { createApp } from "../src/app.ts";
import { withTransaction } from "../src/config/db.ts";
import { getTestDatabaseUrl } from "../src/config/testDatabase.ts";
import { setupDatabase } from "../src/db/setup.ts";
import { attachHub } from "../src/realtime/hub.ts";
import { ingestBall } from "../src/services/ingestBall.ts";
import { scoreCompletedOver } from "../src/services/scorePredictions.ts";
import type { Delivery } from "../src/types.ts";

const dot: Delivery = { batRuns: 0, extras: 0, extraType: null, dismissal: null };
const wide: Delivery = { ...dot, extras: 1, extraType: "wide" };
const wicket: Delivery = { ...dot, dismissal: "bowled" };

test("V3 predictions lock at over start, score once, and isolate innings and cycles", { timeout: 60_000 }, async (t) => {
  const pool = new Pool({ connectionString: getTestDatabaseUrl(), connectionTimeoutMillis: 10_000 });
  const id = `prediction-test-${randomUUID()}`;
  const suffix = `@${id}.example.com`;
  const secret = randomUUID();
  const app = createApp(pool, { jwtSecret: secret, publish: (ball, update) => hub.publish(ball, update) });
  const server = createServer(app);
  const hub = attachHub(server, pool);
  let inserted = false;
  t.after(async () => {
    try {
      await hub.close();
      if (server.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
      if (inserted) {
        await pool.query("DELETE FROM matches WHERE id = $1", [id]);
        await pool.query("DELETE FROM users WHERE email LIKE $1", [`%${suffix}`]);
      }
    } finally {
      await pool.end();
    }
  });

  await setupDatabase(pool);
  await pool.query("INSERT INTO matches (id, home_team, away_team) VALUES ($1, 'India', 'Australia')", [id]);
  inserted = true;
  const listening = once(server, "listening", { signal: AbortSignal.timeout(5000) });
  server.listen(0, "127.0.0.1");
  await listening;
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const path = `/api/matches/${id}`;
  const request = (endpoint: string, token?: string, body?: object) => fetch(`http://127.0.0.1:${address.port}${endpoint}`, {
    method: body ? "POST" : "GET",
    headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  const choose = { innings: 1, over: 0, bucket: "0-5" };
  const submit = (token: string, choice = choose) => request(`${path}/predictions`, token, choice);
  const personal = async (token: string) => {
    const response = await request(`${path}/predictions/me`, token);
    assert.equal(response.status, 200);
    return response.json();
  };
  const board = async () => {
    const response = await request(`${path}/leaderboard`);
    assert.equal(response.status, 200);
    return response.json();
  };
  const bowl = (ball = dot) => ingestBall(pool, id, ball, hub.publish);

  assert.equal((await request(`${path}/predictions`, undefined, choose)).status, 401);
  assert.equal((await request(`${path}/predictions/me`)).status, 401);
  assert.equal((await request("/api/matches/missing/leaderboard")).status, 404);
  assert.deepEqual(await board(), { matchId: id, cycle: 1, leaderboard: [] });
  const fans = await Promise.all(["A", "B", "C", "D"].map(async (name) => {
    const response = await request("/api/auth/signup", undefined, {
      name, email: `${name.toLowerCase()}${suffix}`, password: "test password",
    });
    assert.equal(response.status, 201);
    return response.json();
  }));
  const [a, b, c, d] = fans;
  assert.equal((await request("/api/matches/missing/predictions", a.token, choose)).status, 404);
  assert.equal((await request("/api/matches/missing/predictions/me", a.token)).status, 404);
  for (const choice of [{ ...choose, innings: 3 }, { ...choose, over: 20 }, { ...choose, bucket: "other" }]) {
    assert.equal((await submit(a.token, choice)).status, 400);
  }

  const duplicateRace = await Promise.all([
    submit(a.token, { ...choose, cycle: 8, userId: b.user.id, points: 10 } as typeof choose),
    submit(a.token),
  ]);
  assert.deepEqual(duplicateRace.map((response) => response.status).sort(), [201, 409]);
  const saved = await duplicateRace.find((response) => response.status === 201)!.json();
  assert.equal(saved.cycle, 1);
  assert.equal(saved.prediction.points, 0);
  assert.equal(saved.prediction.scoredAt, null);
  assert.deepEqual((await personal(b.token)).predictions, []);

  assert.equal((await submit(a.token, { ...choose, innings: 2 })).status, 201);
  assert.equal((await submit(a.token, { ...choose, over: 2 })).status, 201);
  assert.equal((await submit(b.token, { ...choose, bucket: "6-10" })).status, 201);
  assert.equal((await submit(c.token, { ...choose, bucket: "11+" })).status, 201);

  const socket = new WebSocket(`ws://127.0.0.1:${address.port}/ws?matchId=${id}&since=0`);
  const messages: Array<Record<string, unknown>> = [];
  socket.on("message", (data) => messages.push(JSON.parse(data.toString())));
  let socketError: Error | undefined;
  socket.on("error", (error) => { socketError = error; });
  async function waitFor(predicate: () => boolean) {
    const end = Date.now() + 5000;
    while (!predicate()) {
      if (socketError) throw socketError;
      assert.ok(Date.now() < end, "Timed out listening to the match feed");
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
  await waitFor(() => messages.some(({ type }) => type === "ready"));

  await bowl(wide);
  assert.equal((await submit(d.token)).status, 409);
  for (let i = 0; i < 5; i++) await bowl();
  const illegalSixth = await bowl({ ...dot, extras: 1, extraType: "no_ball" });
  assert.equal(illegalSixth.ball, 6);
  assert.deepEqual((await board()).leaderboard, []);
  const completed = await bowl();
  assert.equal(completed.ball, 6);
  await waitFor(() => messages.some(({ type }) => type === "leaderboard"));
  assert.deepEqual(messages.find(({ type }) => type === "leaderboard"),
    { type: "leaderboard", matchId: id, cycle: 1, innings: 1, over: 0 });
  assert.deepEqual(messages.filter(({ type }) => type === "ball").map(({ seq }) => seq),
    Array.from({ length: completed.seq }, (_, i) => i + 1));
  assert.deepEqual((await board()).leaderboard, [
    { userId: a.user.id, name: "A", points: 10 },
    { userId: b.user.id, name: "B", points: 3 },
    { userId: c.user.id, name: "C", points: 0 },
  ]);
  const beforeRetry = await personal(a.token);
  assert.ok(beforeRetry.predictions[0].scoredAt);
  assert.equal(beforeRetry.predictions.find((p: { innings: number }) => p.innings === 2).scoredAt, null);
  assert.equal(await withTransaction(pool, (client) => scoreCompletedOver(client, { ...completed, batRuns: 16 }, [])), undefined);
  assert.deepEqual(await personal(a.token), beforeRetry);

  // Both requests contend on the same match row. Either insertion wins or the new over locks it.
  const [race, openingBall] = await Promise.all([
    submit(d.token, { ...choose, over: 1 }),
    bowl(wide),
  ]);
  assert.equal(openingBall.over, 1);
  assert.ok([201, 409].includes(race.status));
  assert.equal((await personal(d.token)).predictions.length, race.status === 201 ? 1 : 0);
  assert.equal((await submit(c.token, { ...choose, over: 1 })).status, 409);
  for (let i = 0; i < 10; i++) await bowl(wicket);
  assert.equal((await submit(d.token, { ...choose, over: 19 })).status, 409);
  const incomplete = (await personal(a.token)).predictions.find((p: { innings: number; over: number }) => p.innings === 1 && p.over === 2);
  assert.equal(incomplete.scoredAt, null);
  assert.equal(incomplete.points, 0);

  for (let i = 0; i < 6; i++) await bowl();
  assert.equal((await personal(a.token)).predictions.find((p: { innings: number }) => p.innings === 2).points, 10);
  await bowl({ ...dot, batRuns: 6 });
  assert.equal((await submit(b.token, { ...choose, innings: 2, over: 2 })).status, 409);
  assert.equal((await board()).leaderboard[0].points, 20);
  const rolled = await bowl(wide);
  assert.equal(rolled.cycle, 2);
  assert.ok(rolled.seq > completed.seq);
  assert.deepEqual(await board(), { matchId: id, cycle: 2, leaderboard: [] });
  assert.deepEqual(await personal(a.token), { matchId: id, cycle: 2, predictions: [] });
  assert.equal((await submit(a.token, { ...choose, over: 2 })).status, 201);
});
