import assert from "node:assert/strict";
import { test } from "node:test";
import type { PoolClient } from "pg";
import type { Ball } from "../src/types.ts";
import { nextDeliveryPosition } from "../src/services/ingestBall.ts";
import { buckets, isOverLocked, parsePrediction, predictionPoints, runsBucket } from "../src/services/predictionRules.ts";
import { scoreCompletedOver } from "../src/services/scorePredictions.ts";

const delivery: Ball = {
  matchId: "demo", cycle: 1, innings: 1, seq: 1, over: 0, ball: 1,
  batRuns: 0, extras: 0, extraType: null, dismissal: null, commentary: null, createdAt: new Date(0),
};

test("scores all nine bucket combinations and uses inclusive run boundaries", () => {
  assert.deepEqual(buckets.map((pick) => buckets.map((actual) => predictionPoints(pick, actual))),
    [[10, 3, 0], [3, 10, 3], [0, 3, 10]]);
  assert.deepEqual([0, 5, 6, 10, 11].map(runsBucket), ["0-5", "0-5", "6-10", "6-10", "11+"]);
});

test("accepts only valid innings, zero-based over indices and buckets; ignores client identity and scoring fields", () => {
  const choice = { innings: 1, over: 0, bucket: "0-5" };
  assert.deepEqual(parsePrediction({ ...choice, userId: "other", cycle: 99, points: 10 }), choice);
  assert.deepEqual(parsePrediction({ ...choice, innings: 2, over: 19 }), { ...choice, innings: 2, over: 19 });
  for (const invalid of [null, [], {}, ...[
    { innings: 0 }, { innings: "1" }, { innings: 1.5 }, { innings: 3 }, { over: "0" },
    { over: -1 }, { over: 20 }, { over: 0.5 }, { bucket: "5-10" },
  ].map((change) => ({ ...choice, ...change }))]) {
    assert.equal(parsePrediction(invalid), null);
  }
});

test("locks at any opening delivery, leaves the next over open at the exact boundary, and isolates innings", () => {
  const locked = (innings: 1 | 2, over: number, balls: Ball[]) =>
    isOverLocked({ innings, over }, 1, nextDeliveryPosition(1, balls), balls);
  assert.equal(locked(1, 0, []), false);
  for (const extraType of [null, "wide", "no_ball"] as const) {
    const opening = { ...delivery, extraType, extras: Number(extraType !== null) };
    assert.equal(locked(1, 0, [opening]), true);
    assert.equal(locked(1, 1, [opening]), false);
    assert.equal(locked(2, 0, [opening]), false);
  }
  const six = Array<Ball>(6).fill(delivery);
  assert.equal(locked(1, 1, six), false);
  assert.equal(locked(1, 1, [...six, { ...delivery, over: 1, extraType: "wide", extras: 1 }]), true);
  assert.equal(locked(1, 0, six), true);
  const allOut = Array<Ball>(10).fill({ ...delivery, dismissal: "bowled" });
  assert.equal(locked(1, 19, allOut), true);
  assert.equal(locked(2, 0, allOut), false);
  assert.equal(locked(2, 19, [...allOut, { ...delivery, innings: 2, batRuns: 1 }]), true);
});

test("only the sixth legal ball scores; earlier extras in the same over count", async () => {
  const updates: unknown[][] = [];
  const client = {
    async query(sql: string, values: unknown[]) {
      assert.match(sql, /scored_at IS NULL/);
      updates.push(values);
      return { rowCount: 1 };
    },
  } as unknown as PoolClient;
  const sixth = { ...delivery, ball: 6, batRuns: 5 };
  assert.equal(await scoreCompletedOver(client, { ...sixth, extraType: "no_ball" }, []), undefined);
  assert.equal(await scoreCompletedOver(client, { ...sixth, ball: 5 }, []), undefined);
  assert.equal(updates.length, 0);
  assert.deepEqual(await scoreCompletedOver(client, sixth, [
    { ...delivery, extras: 1, extraType: "wide" },
    { ...delivery, cycle: 2, batRuns: 6 },
    { ...delivery, over: 1, batRuns: 6 },
    { ...delivery, innings: 2, batRuns: 6 },
  ]), { matchId: "demo", cycle: 1, innings: 1, over: 0 });
  assert.deepEqual(updates, [["demo", 1, 1, 0, 3, 10, 3]]);
});
