import assert from "node:assert/strict";
import { test } from "node:test";
import { chatHistoryLimit, parseChatText } from "../src/services/chatInput.ts";
import { createChatRateLimit } from "../src/services/chatRateLimit.ts";

test("accepts trimmed text up to 280 characters and rejects blank or invalid values", () => {
  assert.equal(parseChatText(" \tNice catch!\n"), "Nice catch!");
  assert.equal(parseChatText("🏏".repeat(280)), "🏏".repeat(280));
  for (const invalid of [undefined, null, 10, {}, ["hi"], "", " \r\t\n ", "a\0b", "a".repeat(281)]) {
    assert.equal(parseChatText(invalid), null);
  }
});

test("clamps history limit to 1–100 with a safe default for malformed input", () => {
  for (const [value, result] of [
    [undefined, 50], [["10", "20"], 50], ["oops", 50], ["2.5", 50], ["", 50],
    ["12", 12], ["0", 1], ["-7", 1], ["101", 100], ["9".repeat(400), 100],
  ] as const) assert.equal(chatHistoryLimit(value), result);
});

test("uses a sliding 5-in-10s window and rounds Retry-After up at the boundary", () => {
  let time = 0;
  const takeSlot = createChatRateLimit(() => time);
  assert.equal(takeSlot("a"), null);
  time = 1_100;
  for (let i = 0; i < 4; i++) assert.equal(takeSlot("a"), null);
  assert.equal(takeSlot("a"), 9);
  assert.equal(takeSlot("b"), null);
  time = 9_999;
  assert.equal(takeSlot("a"), 1);
  time = 10_000;
  assert.equal(takeSlot("a"), null);
  assert.equal(takeSlot("a"), 2);
  time = 11_100;
  assert.equal(takeSlot("a"), null);
});

test("records at most five concurrent attempts before any moderation finishes", async () => {
  const takeSlot = createChatRateLimit(() => 0);
  let release!: () => void;
  const moderator = new Promise<void>((resolve) => { release = resolve; });
  let moderated = 0;
  const sends = Array.from({ length: 10 }, async () => {
    const retry = takeSlot("fan");
    if (retry !== null) return retry;
    moderated++;
    await moderator;
    return null;
  });
  assert.equal(moderated, 5);
  release();
  assert.deepEqual(await Promise.all(sends), [null, null, null, null, null, 10, 10, 10, 10, 10]);
});

test("bounds memory without losing active slots and frees expired entries on demand", () => {
  let time = 0;
  const takeSlot = createChatRateLimit(() => time, 2);
  for (let i = 0; i < 5; i++) assert.equal(takeSlot("first"), null);
  time = 200;
  assert.equal(takeSlot("second"), null);
  assert.equal(takeSlot("third"), 10);
  assert.equal(takeSlot("first"), 10);
  time = 10_000;
  assert.equal(takeSlot("third"), null);
  assert.equal(takeSlot("second"), null);
});
