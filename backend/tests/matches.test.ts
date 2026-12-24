import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { test } from "node:test";
import { Pool } from "pg";
import { createApp } from "../src/app.ts";
import { setupDatabase } from "../src/db/setup.ts";
import { ingestBall } from "../src/services/ingestBall.ts";
import type { Delivery } from "../src/types.ts";

const dot: Delivery = { batRuns: 0, extras: 0, extraType: null, dismissal: null };

test("V1 API exposes stored deliveries in order and scopes scoring to the current cycle", async (t) => {
  const connectionString = process.env.TEST_DATABASE_URL;
  assert.ok(connectionString, "Set TEST_DATABASE_URL to a dedicated Neon test branch.");
  const endpoint = (value: string) => {
    const url = new URL(value);
    return `${url.hostname.replace(/-pooler(?=\.)/, "")}/${url.pathname}`;
  };
  for (const appUrl of [process.env.DATABASE_URL, process.env.DIRECT_URL, process.env.DATABASE_URL_UNPOOLED]) {
    if (appUrl) assert.notEqual(endpoint(connectionString), endpoint(appUrl), "Use a separate Neon test branch.");
  }

  const pool = new Pool({ connectionString, connectionTimeoutMillis: 10_000 });
  const id = `test-${randomUUID()}`;
  const server = createServer(createApp(pool));
  let inserted = false;
  t.after(async () => {
    try {
      if (server.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
      if (inserted) await pool.query("DELETE FROM matches WHERE id = $1", [id]);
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
  assert.equal((await fetch(`http://127.0.0.1:${address.port}${matchPath}/simulate`, { method: "POST" })).status, 404);
});
