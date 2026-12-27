import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import jwt from "jsonwebtoken";
import { Pool } from "pg";
import { WebSocket } from "ws";
import { createApp } from "../src/app.ts";
import { withTransaction } from "../src/config/db.ts";
import { getTestDatabaseUrl } from "../src/config/testDatabase.ts";
import { setupDatabase } from "../src/db/setup.ts";
import { attachHub } from "../src/realtime/hub.ts";
import { ASK_REFUSAL, verifiedSentences } from "../src/services/askMatch.ts";
import { createCommentaryGenerator, createCommentaryJobs, fallbackCommentary } from "../src/services/commentary.ts";
import { ingestBall } from "../src/services/ingestBall.ts";
import { LlmError } from "../src/services/llmClient.ts";
import type { Delivery } from "../src/types.ts";

const dot: Delivery = { batRuns: 0, extras: 0, extraType: null, dismissal: null };

test("commentary and public questions use committed, cycle-scoped match facts", { timeout: 45_000 }, async (t) => {
  const pool = new Pool({ connectionString: getTestDatabaseUrl(), connectionTimeoutMillis: 10_000 });
  const id = `ai-test-${randomUUID()}`;
  const askId = `${id}-ask`;
  const email = `fan@${id}.example.com`;
  const secret = randomUUID();
  let clock = 10_000;
  let askCalls = 0;
  let release!: () => void;
  const firstLine = new Promise<void>((resolve) => { release = resolve; });
  const generate = createCommentaryGenerator(async (ball) => {
    if (ball.seq === 1) {
      await firstLine;
      return "A delivery with no run.";
    }
    throw new LlmError("http", 503);
  });
  const jobs = createCommentaryJobs(pool, generate, (update) => hub.publishCommentary(update));
  const app = createApp(pool, {
    jwtSecret: secret,
    now: () => clock,
    publish: (ball, leaderboard) => publishBall(ball, leaderboard),
    answerQuestion: async (stats, question) => {
      askCalls++;
      assert.equal(stats.cycle, 2);
      assert.equal(stats.lastSeq, 42);
      assert.equal(stats.innings[0].wides, 40);
      assert.equal(stats.innings[0].runs, 44);
      if (question === "Who is the top scorer?") return { answer: "Unknown", refused: true };
      if (question === "Fabricated output test?") return { answer: "India scored 900 runs.", refused: false };
      if (question === "Provider failure?") throw new LlmError("http", 503);
      return { answer: verifiedSentences(stats).find((line) => line.startsWith("India are"))!, refused: false };
    },
  });
  const server = createServer(app);
  const hub = attachHub(server, pool);
  const publishBall = jobs.afterBallBroadcast(hub.publish);
  t.after(async () => {
    release();
    try {
      await jobs.drain();
      await hub.close();
      if (server.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
      if (setupDone) {
        await pool.query("DELETE FROM matches WHERE id IN ($1, $2)", [id, askId]);
        await pool.query("DELETE FROM users WHERE email = $1", [email]);
      }
    } finally {
      await pool.end();
    }
  });
  let setupDone = false;
  await setupDatabase(pool);
  setupDone = true;
  await pool.query("INSERT INTO matches (id, home_team, away_team) VALUES ($1, 'India', 'Australia'), ($2, 'India', 'Australia')", [id, askId]);
  const listening = once(server, "listening", { signal: AbortSignal.timeout(5000) });
  server.listen(0, "127.0.0.1");
  await listening;
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const request = (path: string, body?: object, authorization?: string) => fetch(`http://127.0.0.1:${address.port}${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(authorization ? { Authorization: authorization } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(5000),
  });
  const deliveries = async () => (await (await request(`/api/matches/${id}/balls`)).json()).balls;
  const signup = await request("/api/auth/signup", { name: "Fan", email, password: "test-only password" });
  assert.equal(signup.status, 201);
  const { token, user } = await signup.json();
  await pool.query("UPDATE users SET role = 'admin' WHERE id = $1", [user.id]);

  const socket = new WebSocket(`ws://127.0.0.1:${address.port}/ws?matchId=${id}&since=0`);
  const frames: Array<Record<string, unknown>> = [];
  let socketError: Error | undefined;
  socket.on("message", (data) => frames.push(JSON.parse(data.toString())));
  socket.on("error", (error) => { socketError = error; });
  async function waitFor(type: string, seq?: number) {
    const end = Date.now() + 5000;
    while (!frames.some((frame) => frame.type === type && (seq === undefined || frame.seq === seq))) {
      if (socketError) throw socketError;
      assert.ok(Date.now() < end, `Waiting for ${type} frame`);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
  await waitFor("ready");

  // This is the same post-commit publisher passed to the simulator.
  const first = await ingestBall(pool, id, dot, publishBall);
  assert.equal(first.commentary, null);
  await waitFor("ball", 1);
  assert.equal(frames.find((frame) => frame.type === "ball" && frame.seq === 1)?.commentary, null);
  assert.equal((await deliveries())[0].commentary, null);
  assert.equal(frames.find((frame) => frame.type === "commentary"), undefined);
  const before = (await (await request("/api/matches")).json()).matches.find((match: { id: string }) => match.id === id);
  release();
  await waitFor("commentary", 1);
  assert.deepEqual(frames.find((frame) => frame.type === "commentary"), {
    type: "commentary", matchId: id, cycle: 1, seq: 1, commentary: "A delivery with no run.",
  });
  assert.equal((await deliveries())[0].commentary, "A delivery with no run.");
  const after = (await (await request("/api/matches")).json()).matches.find((match: { id: string }) => match.id === id);
  assert.deepEqual(after, before);

  const admin = await request(`/api/matches/${id}/simulate`, dot, `Bearer ${token}`);
  assert.equal(admin.status, 201);
  const { ball: simulated } = await admin.json();
  assert.equal(simulated.commentary, null);
  assert.equal(simulated.seq, 2);
  await waitFor("commentary", 2);
  assert.equal((await deliveries())[1].commentary, fallbackCommentary(simulated));

  const unannotated = await ingestBall(pool, id, dot);
  const retryCommentary = jobs.afterBallBroadcast(() => {});
  retryCommentary({ ...unannotated, cycle: 2 });
  retryCommentary(first); // An already persisted result must not be replaced or announced twice.
  await jobs.drain();
  assert.equal((await deliveries())[2].commentary, null);
  assert.deepEqual(frames.filter((frame) => frame.type === "commentary").map((frame) => frame.seq), [1, 2]);

  // Include an old cycle and more active deliveries than the browser's recent feed.
  await withTransaction(pool, async (db) => {
    await db.query("UPDATE matches SET cycle = 2, last_seq = 42 WHERE id = $1", [askId]);
    await db.query(`
      INSERT INTO balls (match_id, seq, cycle, innings, over_number, ball_number, bat_runs, extras, extra_type)
      SELECT $1, n, CASE WHEN n = 1 THEN 1 ELSE 2 END, 1, 0, 1,
             CASE WHEN n = 1 THEN 6 WHEN n = 42 THEN 4 ELSE 0 END,
             CASE WHEN n BETWEEN 2 AND 41 THEN 1 ELSE 0 END,
             CASE WHEN n BETWEEN 2 AND 41 THEN 'wide' ELSE NULL END
      FROM generate_series(1, 42) AS seqs(n)
    `, [askId]);
  });
  const ask = (question: unknown, authorization?: string) => request(`/api/matches/${askId}/ask`, { question }, authorization);
  for (const invalid of [" ", 5, "x\0x", "x".repeat(301)]) assert.equal((await ask(invalid)).status, 400);
  assert.equal((await request("/api/matches/missing/ask", { question: "Score?" })).status, 404);
  const answer = "India are 44/0 after 0.1 overs at a run rate of 264.00.";
  assert.deepEqual(await (await ask("Score?")).json(), { answer });
  assert.deepEqual(await (await ask("Who is the top scorer?", "invalid header")).json(), { answer: ASK_REFUSAL });
  const expired = jwt.sign({}, secret, { subject: user.id, expiresIn: -1 });
  assert.deepEqual(await (await ask("Fabricated output test?", `Bearer ${expired}`)).json(), { answer: ASK_REFUSAL });
  assert.equal((await ask("Provider failure?")).status, 503);
  for (let i = 0; i < 6; i++) assert.equal((await ask("Score?")).status, 200);
  const limited = await ask("Score?");
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("Retry-After"), "60");
  assert.equal(askCalls, 10);
  assert.equal((await ask("Score?", `Bearer ${token}`)).status, 200);
  clock += 60_000;
  assert.equal((await ask("Score?")).status, 200);
});
