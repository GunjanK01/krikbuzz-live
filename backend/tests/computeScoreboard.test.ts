import assert from "node:assert/strict";
import { test } from "node:test";
import { computeScoreboard, countsAsWicket } from "../src/services/computeScoreboard.ts";
import type { Delivery } from "../src/types.ts";

const dot: Delivery = { batRuns: 0, extras: 0, extraType: null, dismissal: null };

test("counts runs from extras without advancing legal balls", () => {
  assert.deepEqual(computeScoreboard([
    { ...dot, extras: 2, extraType: "wide" },
    { ...dot, batRuns: 4, extras: 1, extraType: "no_ball" },
  ]), { runs: 7, wickets: 0, legalBalls: 0, overs: "0.0", runRate: 0 });
});

test("rolls over 0.5 to 1.0 only on the sixth legal ball", () => {
  const balls = [...Array<Delivery>(5).fill(dot), { ...dot, extraType: "wide" as const, extras: 1 }];
  assert.equal(computeScoreboard(balls).overs, "0.5");
  balls.push({ ...dot, dismissal: "bowled", batRuns: 0 });
  assert.deepEqual(computeScoreboard(balls), {
    runs: 1, wickets: 1, legalBalls: 6, overs: "1.0", runRate: 1,
  });
});

test("applies delivery-specific dismissal rules", () => {
  for (const [extraType, dismissal, expected] of [
    [null, "caught", true],
    ["wide", "stumped", true],
    ["wide", "hit_wicket", true],
    ["wide", "caught", false],
    ["wide", "run_out", true],
    ["no_ball", "bowled", false],
    ["no_ball", "stumped", false],
    ["no_ball", "run_out", true],
    ["no_ball", "hit_the_ball_twice", true],
    ["no_ball", "obstructing_the_field", true],
  ] as const) {
    assert.equal(countsAsWicket({ ...dot, extraType, dismissal }), expected, `${extraType} / ${dismissal}`);
  }
  const score = computeScoreboard([{ ...dot, extraType: "no_ball", extras: 1, dismissal: "run_out" }]);
  assert.equal(score.wickets, 1);
  assert.equal(score.legalBalls, 0);
});
