import type { Pool } from "pg";
import { withTransaction } from "../config/db.ts";
import { ballColumns, matchColumns } from "../db/columns.ts";
import type { Ball, Delivery, Match } from "../types.ts";
import { scoreCompletedOver, type LeaderboardUpdate } from "./scorePredictions.ts";
import { computeScoreboard } from "./computeScoreboard.ts";

const MAX_LEGAL_BALLS = 120;

export function nextDeliveryPosition(cycle: number, balls: readonly Ball[]) {
  const first = computeScoreboard(balls.filter((ball) => ball.innings === 1));
  if (first.legalBalls < MAX_LEGAL_BALLS && first.wickets < 10) {
    return { cycle, innings: 1, legalBalls: first.legalBalls };
  }
  const second = computeScoreboard(balls.filter((ball) => ball.innings === 2));
  if (second.legalBalls < MAX_LEGAL_BALLS && second.wickets < 10 && second.runs <= first.runs) {
    return { cycle, innings: 2, legalBalls: second.legalBalls };
  }
  return { cycle: cycle + 1, innings: 1, legalBalls: 0 };
}

export class MatchNotFoundError extends Error {}

export type BallPublisher = (ball: Ball, leaderboard?: LeaderboardUpdate) => void;

export async function ingestBall(
  pool: Pool,
  matchId: string,
  nextDelivery: Delivery | ((inningsBalls: readonly Ball[]) => Delivery),
  publish?: BallPublisher,
): Promise<Ball> {
  const { ball, leaderboard } = await withTransaction(pool, async (client) => {
    const { rows: [match] } = await client.query<Match>(
      `SELECT ${matchColumns} FROM matches WHERE id = $1 FOR UPDATE`, [matchId],
    );
    if (!match) throw new MatchNotFoundError(`Match ${matchId} does not exist`);

    const { rows: activeBalls } = await client.query<Ball>(
      `SELECT ${ballColumns} FROM balls WHERE match_id = $1 AND cycle = $2 ORDER BY seq`,
      [matchId, match.cycle],
    );
    const { cycle, innings, legalBalls } = nextDeliveryPosition(match.cycle, activeBalls);
    const delivery = typeof nextDelivery === "function"
      ? nextDelivery(activeBalls.filter((ball) => ball.cycle === cycle && ball.innings === innings))
      : nextDelivery;
    const seq = match.lastSeq + 1;
    await client.query("UPDATE matches SET last_seq = $2, cycle = $3 WHERE id = $1", [matchId, seq, cycle]);
    const { rows: [ball] } = await client.query<Ball>(`
      INSERT INTO balls (match_id, seq, cycle, innings, over_number, ball_number, bat_runs, extras, extra_type, dismissal)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      RETURNING ${ballColumns}
    `, [matchId, seq, cycle, innings, Math.floor(legalBalls / 6), (legalBalls % 6) + 1,
      delivery.batRuns, delivery.extras, delivery.extraType, delivery.dismissal]);
    const leaderboard = await scoreCompletedOver(client, ball, activeBalls);
    return { ball, leaderboard };
  });
  publish?.(ball, leaderboard);
  return ball;
}
