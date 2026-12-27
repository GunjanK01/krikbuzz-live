import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { Pool } from "pg";
import { WebSocket } from "ws";
import { createApp } from "../src/app.ts";
import { getTestDatabaseUrl } from "../src/config/testDatabase.ts";
import { setupDatabase } from "../src/db/setup.ts";
import { attachHub } from "../src/realtime/hub.ts";
import { ASK_REFUSAL, verifiedSentences } from "../src/services/askMatch.ts";
import { createCommentaryGenerator, createCommentaryJobs, fallbackCommentary } from "../src/services/commentary.ts";
import { LlmError } from "../src/services/llmClient.ts";
import type { Ball, ChatMessage, Delivery } from "../src/types.ts";

const dot: Delivery = { batRuns: 0, extras: 0, extraType: null, dismissal: null };
const guess = { innings: 1, over: 0, bucket: "6-10" };
const ballKeys = ["ball", "batRuns", "commentary", "createdAt", "cycle", "dismissal", "extraType",
  "extras", "innings", "matchId", "over", "seq"];

function keys(value: object, expected: string[]) {
  assert.deepEqual(Object.keys(value).sort(), [...expected].sort());
}

function openSpectator(base: string, matchId: string, since: number) {
  const url = new URL("/ws", base.replace(/^http/, "ws"));
  url.searchParams.set("matchId", matchId);
  url.searchParams.set("since", String(since));
  const socket = new WebSocket(url);
  const frames: Array<{ type: string; seq?: number; cycle?: number; matchId?: string; message?: ChatMessage }> = [];
  let failure: Error | undefined;
  socket.on("error", (error) => { failure = error; });
  socket.on("message", (raw) => { frames.push(JSON.parse(raw.toString())); });

  return {
    socket,
    frames,
    ballSeqs: () => frames.filter((frame) => frame.type === "ball").map((frame) => frame.seq),
    async waitFor(type: string, seq?: number, count = 1) {
      const deadline = Date.now() + 5000;
      while (frames.filter((frame) => frame.type === type && (seq === undefined || frame.seq === seq)).length < count) {
        if (failure) throw failure;
        assert.ok(socket.readyState !== WebSocket.CLOSED && Date.now() < deadline, `Waiting for WS ${type}`);
        await delay(10);
      }
    },
    async close() {
      const closed = once(socket, "close", { signal: AbortSignal.timeout(5000) });
      socket.close(1000);
      await closed;
    },
  };
}

test("evaluator HTTP and WebSocket contract", { timeout: 60_000 }, async (t) => {
  const pool = new Pool({ connectionString: getTestDatabaseUrl(), connectionTimeoutMillis: 10_000 });
  const matchId = `contract-${randomUUID()}`;
  const emails = [`fan@${matchId}.example.com`, `admin@${matchId}.example.com`];
  const password = "contract-test-password";
  const now = () => 100_000;
  const jobs = createCommentaryJobs(
    pool,
    createCommentaryGenerator(async (ball) => fallbackCommentary(ball), { now }),
    (update) => hub.publishCommentary(update),
  );
  const app = createApp(pool, {
    jwtSecret: randomUUID(),
    corsOrigin: " https://frontend.example/ , http://localhost:3000/ ",
    now,
    publish: (ball, update) => publishBall(ball, update),
    publishChat: (message) => hub.publishChat(message),
    moderate: async (text) => {
      if (text === "outage fixture") throw new LlmError("timeout");
      return text !== "blocked fixture";
    },
    answerQuestion: async (stats, question) => question === "Who is the top scorer?"
      ? { refused: true, answer: "Unavailable" }
      : { refused: false, answer: verifiedSentences(stats).find((line) => line.startsWith("India are")) ?? "" },
  });
  const server = createServer(app);
  const hub = attachHub(server, pool);
  const publishBall = jobs.afterBallBroadcast(hub.publish);
  let inserted = false;
  t.after(async () => {
    try {
      await hub.close();
      if (server.listening) await new Promise<void>((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
        server.closeIdleConnections();
      });
    } finally {
      try {
        await jobs.drain();
        if (inserted) {
          await pool.query("DELETE FROM matches WHERE id = $1", [matchId]);
          await pool.query("DELETE FROM users WHERE email IN ($1, $2)", emails);
        }
      } finally {
        await pool.end();
      }
    }
  });

  await setupDatabase(pool);
  await pool.query("INSERT INTO matches (id, home_team, away_team) VALUES ($1, 'India', 'Australia')", [matchId]);
  inserted = true;
  const listening = once(server, "listening", { signal: AbortSignal.timeout(5000) });
  server.listen(0, "127.0.0.1");
  await listening;
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}`;
  const matchPath = `/api/matches/${matchId}`;

  type RequestOptions = { body?: object; token?: string; origin?: string };
  const http = (path: string, { body, token, origin }: RequestOptions = {}) => fetch(base + path, {
    method: body ? "POST" : "GET",
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(origin ? { Origin: origin } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(5000),
  });

  async function expectJson<T>(path: string, status: number, options?: RequestOptions): Promise<T> {
    const response = await http(path, options);
    assert.equal(response.status, status, `${options?.body ? "POST" : "GET"} ${path}`);
    assert.match(response.headers.get("Content-Type") ?? "", /^application\/json/);
    return response.json();
  }

  // Health, exact-origin CORS, signup and login.
  const health = await http("/api/health", { origin: "https://frontend.example" });
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: "ok" });
  assert.equal(health.headers.get("Access-Control-Allow-Origin"), "https://frontend.example");
  assert.equal((await http("/api/health", { origin: "https://frontend.example.attacker.example" }))
    .headers.get("Access-Control-Allow-Origin"), null);
  type Session = { token: string; user: { id: string; email: string; name: string; role: string } };
  async function signup(email: string, name: string) {
    const result = await expectJson<Session>("/api/auth/signup", 201, { body: { email, password, name, role: "admin" } });
    keys(result, ["token", "user"]);
    assert.equal(typeof result.token, "string");
    assert.match(result.user.id, /^[\da-f-]{36}$/i);
    assert.deepEqual(result.user, { id: result.user.id, email, name, role: "fan" });
    return result;
  }
  const fan = await signup(emails[0], "Contract Fan");
  const admin = await signup(emails[1], "Contract Admin");
  const login = await expectJson<Session>("/api/auth/login", 200, { body: { email: emails[0], password } });
  keys(login, ["token", "user"]);
  assert.equal(typeof login.token, "string");
  assert.deepEqual(login.user, fan.user);
  const token = login.token;

  // Public snapshots and protected mutations with explicit role boundaries.
  const matches = await expectJson<{ matches: Array<{ id: string; lastSeq: number; cycle: number }> }>("/api/matches", 200);
  keys(matches, ["matches"]);
  const match = matches.matches.find(({ id }) => id === matchId);
  assert.ok(match);
  keys(match, ["id", "homeTeam", "awayTeam", "cycle", "lastSeq", "innings", "scoreboard"]);
  assert.equal(match.cycle, 1);
  assert.equal(match.lastSeq, 0);
  assert.deepEqual(await expectJson(`${matchPath}/balls?since=0`, 200), { balls: [] });
  assert.equal((await http(`${matchPath}/simulate`, { body: dot })).status, 401);
  assert.equal((await http(`${matchPath}/simulate`, { body: dot, token })).status, 403);
  assert.equal((await http(`${matchPath}/predictions`, { body: guess })).status, 401);
  assert.equal((await http(`${matchPath}/chat`, { body: { text: "hello" } })).status, 401);
  assert.equal((await http(`${matchPath}/predictions/me`)).status, 401);

  const prediction = await expectJson<{ cycle: number; prediction: object }>(`${matchPath}/predictions`, 201, { body: guess, token });
  keys(prediction, ["cycle", "prediction"]);
  keys(prediction.prediction, ["id", "innings", "over", "bucket", "points", "scoredAt"]);
  assert.equal(prediction.cycle, 1);
  assert.equal((await http(`${matchPath}/predictions`, { body: guess, token })).status, 409);
  await pool.query("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);

  async function bowl(body = dot) {
    const result = await expectJson<{ ball: Ball }>(`${matchPath}/simulate`, 201, { body, token: admin.token });
    keys(result, ["ball"]);
    keys(result.ball, ballKeys);
    assert.equal(result.ball.matchId, matchId);
    assert.equal(result.ball.cycle, 1);
    assert.equal(result.ball.commentary, null);
    return result.ball;
  }

  // Public spectator cannot write, and reconnect replays its missed cursor range before live balls.
  const spectator = openSpectator(base, matchId, 0);
  await spectator.waitFor("ready", 0);
  spectator.socket.send(JSON.stringify({ type: "ball", seq: 99 }));
  const pong = once(spectator.socket, "pong", { signal: AbortSignal.timeout(5000) });
  spectator.socket.ping("read-only");
  await pong;
  assert.deepEqual(await expectJson(`${matchPath}/balls?since=0`, 200), { balls: [] });
  assert.equal((await bowl({ ...dot, extraType: "wide", extras: 1 })).seq, 1);
  await spectator.waitFor("ball", 1);
  await spectator.waitFor("commentary", 1);
  assert.deepEqual(spectator.ballSeqs(), [1]);
  keys(spectator.frames.find(({ type }) => type === "ball")!, [...ballKeys, "type", "wicket", "publishedAt"]);
  assert.equal((await http(`${matchPath}/predictions`, { body: guess, token: admin.token })).status, 409);
  await spectator.close();

  const single = { ...dot, batRuns: 1 };
  await bowl(single);
  await bowl(single);
  const resumed = openSpectator(base, matchId, 1);
  await resumed.waitFor("ready", 3);
  assert.deepEqual(resumed.frames.filter(({ type }) => type === "ball" || type === "ready").map(({ type, seq }) => [type, seq]), [["ball", 2], ["ball", 3], ["ready", 3]]);
  for (const frame of resumed.frames.filter(({ type }) => type === "ball")) {
    keys(frame, [...ballKeys, "type", "wicket"]);
  }
  await bowl(single);
  await resumed.waitFor("ball", 4);
  const history = await expectJson<{ balls: Ball[] }>(`${matchPath}/balls?since=1`, 200);
  keys(history, ["balls"]);
  for (const ball of history.balls) keys(ball, ballKeys);
  assert.deepEqual(history.balls.map(({ seq }) => seq), [2, 3, 4]);
  await bowl(single);
  await bowl(single);

  // An illegal sixth delivery leaves scoring pending. The next legal ball commits the leaderboard.
  const boardPath = `${matchPath}/leaderboard`;
  const illegal = await bowl({ ...dot, extraType: "no_ball", extras: 1 });
  assert.equal(illegal.ball, 6);
  assert.deepEqual(await expectJson(boardPath, 200), { matchId, cycle: 1, leaderboard: [] });
  const sixth = await bowl();
  assert.equal(sixth.ball, 6);
  await resumed.waitFor("leaderboard");
  assert.deepEqual(await expectJson(boardPath, 200), {
    matchId, cycle: 1, leaderboard: [{ userId: fan.user.id, name: fan.user.name, points: 10 }],
  });
  const personal = await expectJson<{ matchId: string; cycle: number; predictions: Array<{ points: number; scoredAt: string }> }>(
    `${matchPath}/predictions/me`, 200, { token },
  );
  keys(personal, ["matchId", "cycle", "predictions"]);
  assert.equal(personal.predictions[0].points, 10);
  assert.ok(personal.predictions[0].scoredAt);
  assert.deepEqual(resumed.ballSeqs(), [2, 3, 4, 5, 6, 7, 8]);
  assert.ok(resumed.frames.filter(({ type }) => type === "ball").every((frame) => frame.cycle === 1 && frame.matchId === matchId));

  // Mocked moderation covers allowed, blocked and fail-closed responses within the same limit.
  const chat = `${matchPath}/chat`;
  assert.deepEqual(await expectJson(chat, 200), { messages: [] });
  const accepted = await expectJson<{ message: ChatMessage }>(chat, 201, { body: { text: "Great over!" }, token });
  keys(accepted, ["message"]);
  keys(accepted.message, ["id", "matchId", "userId", "userName", "text", "createdAt"]);
  assert.equal(accepted.message.userId, fan.user.id);
  await resumed.waitFor("chat");
  assert.deepEqual(resumed.frames.find(({ type }) => type === "chat"), { type: "chat", matchId, message: accepted.message });
  const rejected = await expectJson<{ error: string }>(chat, 422, { body: { text: "blocked fixture" }, token });
  keys(rejected, ["error"]);
  assert.doesNotMatch(rejected.error, /blocked fixture/);
  const unavailable = await expectJson<{ error: string }>(chat, 503, { body: { text: "outage fixture" }, token });
  keys(unavailable, ["error"]);
  const second = await expectJson<{ message: ChatMessage }>(chat, 201, { body: { text: "One over done." }, token });
  const third = await expectJson<{ message: ChatMessage }>(chat, 201, { body: { text: "Good start." }, token });
  const limited = await http(chat, { body: { text: "sixth attempt" }, token, origin: "https://frontend.example" });
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("Retry-After"), "10");
  assert.equal(limited.headers.get("Access-Control-Expose-Headers"), "Retry-After");
  assert.deepEqual(await expectJson(chat, 200), { messages: [accepted.message, second.message, third.message] });
  await resumed.waitFor("chat", undefined, 3);
  assert.equal(resumed.frames.filter(({ type }) => type === "chat").length, 3);

  // Ask is public and returns exactly one grounded or refused answer field.
  assert.deepEqual(await expectJson(`${matchPath}/ask`, 200, { body: { question: "What is the score?" } }), {
    answer: "India are 7/0 after 1.0 overs at a run rate of 7.00.",
  });
  assert.deepEqual(await expectJson(`${matchPath}/ask`, 200, { body: { question: "Who is the top scorer?" } }), { answer: ASK_REFUSAL });
  await resumed.close();
});
