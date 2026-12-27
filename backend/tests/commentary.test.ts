import assert from "node:assert/strict";
import { test } from "node:test";
import { commentaryEnabled, createCommentaryGenerator, createLlmCommentary, fallbackCommentary } from "../src/services/commentary.ts";
import { createLlmClient, LlmError } from "../src/services/llmClient.ts";
import type { Ball } from "../src/types.ts";

const ball: Ball = {
  matchId: "demo", seq: 1, cycle: 2, innings: 1, over: 0, ball: 1,
  batRuns: 0, extras: 1, extraType: "wide", dismissal: "stumped", commentary: null, createdAt: new Date(0),
};
const config = { baseUrl: "https://mock.example/v1", apiKey: "mock-key", model: "mock-model" };
const fallback = "Innings 1, 0.1 — wide, wicket (stumped), 1 run.";

test("deterministic commentary accounts for extras and dismissal from this delivery", () => {
  assert.equal(fallbackCommentary(ball), fallback);
  assert.equal(fallbackCommentary({ ...ball, innings: 2, over: 5, ball: 6, batRuns: 4,
    extras: 0, extraType: null, dismissal: null }), "Innings 2, 5.6 — 4 runs.");
});

test("the model receives only delivery data; strict commentary JSON is trimmed", async () => {
  const generate = createLlmCommentary(createLlmClient(config, { fetch: async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    assert.equal(body.temperature, 0.2);
    assert.match(body.messages[0].content, /Do not invent player names/);
    assert.deepEqual(JSON.parse(body.messages[1].content), {
      innings: 1, over: 0, ball: 1, batRuns: 0, extras: 1, extraType: "wide", dismissal: "stumped",
    });
    return Response.json({ choices: [{ message: { content: '{"commentary":"  Wide and stumped.  "}' } }] });
  } }));
  assert.equal(await generate(ball), "Wide and stumped.");
});

test("falls back on timeout, missing config, malformed output, preamble, newline and oversized output", async () => {
  const timeout = createLlmClient(config, { timeoutMs: 5, fetch: async () => new Promise<Response>(() => {}) });
  for (const client of [timeout, createLlmClient({})]) {
    assert.equal(await createCommentaryGenerator(createLlmCommentary(client))(ball), fallback);
  }
  for (const content of [
    '{"commentary":', '{"commentary":123}', '{"commentary":"   "}', '{"commentary":"Wide","extra":"field"}',
    ...["Sure! Here is a line.", "Line\nbreak", "x".repeat(181)].map((commentary) => JSON.stringify({ commentary })),
  ]) {
    const client = createLlmClient(config, { fetch: async () => Response.json({ choices: [{ message: { content } }] }) });
    assert.equal(await createCommentaryGenerator(createLlmCommentary(client))(ball), fallback);
  }
});

test("only an explicit, normalized false disables commentary generation", async () => {
  for (const value of [undefined, "", "  ", "true", "0"]) assert.equal(commentaryEnabled(value), true);
  assert.equal(commentaryEnabled(" FaLsE "), false);
  let calls = 0;
  const generate = createCommentaryGenerator(async () => {
    calls++;
    return "A proposed commentary line.";
  }, { enabled: commentaryEnabled("false") });
  assert.equal(await generate(ball), fallback);
  assert.equal(calls, 0);
});

test("saturation uses fallback immediately and upstream 429 activates a 30 second cooldown", async () => {
  let now = 100;
  let calls = 0;
  let release!: () => void;
  const inFlight = new Promise<void>((resolve) => { release = resolve; });
  const generate = createCommentaryGenerator(async () => {
    calls++;
    if (calls === 1) {
      await inFlight;
      throw new LlmError("http", 429);
    }
    return "A wide with a stumping.";
  }, { now: () => now });
  const first = generate(ball);
  assert.equal(await generate(ball), fallback);
  assert.equal(calls, 1);
  release();
  assert.equal(await first, fallback);
  now += 29_999;
  assert.equal(await generate(ball), fallback);
  assert.equal(calls, 1);
  now++;
  assert.equal(await generate(ball), "A wide with a stumping.");
  assert.equal(calls, 2);
});
