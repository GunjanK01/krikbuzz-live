import type { Delivery } from "../types.ts";

export function countsAsWicket({ dismissal, extraType }: Delivery): boolean {
  if (!dismissal) return false;
  if (extraType === null) return true;
  if (dismissal === "run_out" || dismissal === "obstructing_the_field") return true;
  if (extraType === "wide") return dismissal === "stumped" || dismissal === "hit_wicket";
  return dismissal === "hit_the_ball_twice";
}

export function computeScoreboard(balls: readonly Delivery[]) {
  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  for (const ball of balls) {
    runs += ball.batRuns + ball.extras;
    if (countsAsWicket(ball)) wickets++;
    if (ball.extraType === null) legalBalls++;
  }
  return {
    runs,
    wickets,
    legalBalls,
    overs: `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`,
    runRate: legalBalls ? Number((runs * 6 / legalBalls).toFixed(2)) : 0,
  };
}
