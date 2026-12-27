import type { PoolClient } from "pg";
import type { Ball } from "../types.ts";
import { predictionPoints, runsBucket } from "./predictionRules.ts";

export interface LeaderboardUpdate {
  matchId: string;
  cycle: number;
  innings: number;
  over: number;
}

export async function scoreCompletedOver(
  client: PoolClient,
  ball: Ball,
  earlierBalls: readonly Ball[],
): Promise<LeaderboardUpdate | undefined> {
  if (ball.extraType !== null || ball.ball !== 6) return;

  let runs = ball.batRuns + ball.extras;
  for (const earlier of earlierBalls) {
    if (earlier.cycle === ball.cycle && earlier.innings === ball.innings && earlier.over === ball.over) {
      runs += earlier.batRuns + earlier.extras;
    }
  }

  const actual = runsBucket(runs);
  const { rowCount } = await client.query(
    `UPDATE predictions
     SET points = CASE bucket WHEN '0-5' THEN $5::integer WHEN '6-10' THEN $6::integer ELSE $7::integer END,
         scored_at = now(), updated_at = now()
     WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over_number = $4 AND scored_at IS NULL`,
    [ball.matchId, ball.cycle, ball.innings, ball.over,
      predictionPoints("0-5", actual), predictionPoints("6-10", actual), predictionPoints("11+", actual)],
  );
  if (rowCount) return { matchId: ball.matchId, cycle: ball.cycle, innings: ball.innings, over: ball.over };
}
