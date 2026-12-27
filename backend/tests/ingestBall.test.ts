import assert from "node:assert/strict";
import { test } from "node:test";
import { nextDeliveryPosition } from "../src/services/ingestBall.ts";
import type { Ball } from "../src/types.ts";

const dot: Ball = {
  matchId: "demo", seq: 1, cycle: 4, innings: 1, over: 0, ball: 1,
  batRuns: 0, extras: 0, extraType: null, dismissal: null, commentary: null, createdAt: new Date(),
};

test("moves to the next innings after 120 legal balls or ten wickets", () => {
  const wide: Ball = { ...dot, extraType: "wide", extras: 1 };
  const balls = [...Array<Ball>(119).fill(dot), wide];
  assert.deepEqual(nextDeliveryPosition(4, balls), { cycle: 4, innings: 1, legalBalls: 119 });
  assert.deepEqual(nextDeliveryPosition(4, [...balls, dot]), { cycle: 4, innings: 2, legalBalls: 0 });
  const allOut = Array<Ball>(10).fill({ ...dot, dismissal: "caught" });
  assert.deepEqual(nextDeliveryPosition(4, allOut), { cycle: 4, innings: 2, legalBalls: 0 });
});

test("starts a new cycle when a chase succeeds or innings two ends", () => {
  const first = Array<Ball>(120).fill(dot);
  assert.deepEqual(nextDeliveryPosition(4, [...first, { ...dot, innings: 2, batRuns: 1 }]),
    { cycle: 5, innings: 1, legalBalls: 0 });
  assert.deepEqual(nextDeliveryPosition(4, [...first, ...Array<Ball>(120).fill({ ...dot, innings: 2 })]),
    { cycle: 5, innings: 1, legalBalls: 0 });
});
