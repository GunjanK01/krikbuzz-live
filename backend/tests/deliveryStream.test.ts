import assert from "node:assert/strict";
import { test } from "node:test";
import { DeliveryStream } from "../src/realtime/deliveryStream.ts";
import type { Ball } from "../src/types.ts";

const ball = (seq: number, cycle = 1): Ball => ({
  seq, cycle, matchId: "demo", innings: 1, over: 0, ball: 1,
  batRuns: 1, extras: 0, extraType: null, dismissal: null, commentary: null, createdAt: new Date(0),
});

test("replays persisted rows and drains overlapping live events before declaring readiness", () => {
  const seen: (number | string)[] = [];
  const stream = new DeliveryStream(5, ({ ball }) => seen.push(ball.seq));
  stream.publish({ ball: ball(9, 2) });
  stream.publish({ ball: ball(7) });
  stream.publish({ ball: ball(8, 2) });
  assert.equal(seen.length, 0);
  stream.finishReplay([ball(6), ball(7)], () => seen.push("ready"));
  assert.deepEqual(seen, [6, 7, 8, 9, "ready"]);
  assert.equal(stream.lastSeq, 9);
  assert.equal(stream.bufferedCount, 0);
});

test("holds an earlier delivery gap when concurrent commit notifications arrive out of order", () => {
  const seen: number[] = [];
  const stream = new DeliveryStream(1, ({ ball }) => seen.push(ball.seq));
  stream.finishReplay([], () => {});
  stream.publish({ ball: ball(3) });
  assert.equal(seen.length, 0);
  stream.publish({ ball: ball(2) });
  stream.publish({ ball: ball(3) });
  assert.deepEqual(seen, [2, 3]);
});
