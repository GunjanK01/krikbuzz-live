import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { withTransaction } from "../config/db.ts";
import { ballColumns } from "../db/columns.ts";
import type { Ball } from "../types.ts";
import { nextDeliveryPosition } from "./ingestBall.ts";
import { isOverLocked, type PredictionInput } from "./predictionRules.ts";

const predictionColumns = 'id, innings, over_number AS "over", bucket, points, scored_at AS "scoredAt"';

interface Prediction extends PredictionInput {
  id: string;
  points: number;
  scoredAt: Date | null;
}

type Submission =
  | { status: "missing" | "locked" | "duplicate" }
  | { status: "created"; cycle: number; prediction: Prediction };

export async function submitPrediction(pool: Pool, matchId: string, userId: string, input: PredictionInput) {
  return withTransaction<Submission>(pool, async (client) => {
    const { rows: [match] } = await client.query<{ cycle: number }>(
      "SELECT cycle FROM matches WHERE id = $1 FOR SHARE", [matchId],
    );
    if (!match) return { status: "missing" };

    const { rows: balls } = await client.query<Ball>(
      `SELECT ${ballColumns} FROM balls WHERE match_id = $1 AND cycle = $2 ORDER BY seq`,
      [matchId, match.cycle],
    );
    const next = nextDeliveryPosition(match.cycle, balls);
    if (isOverLocked(input, match.cycle, next, balls)) return { status: "locked" };

    const { rows: [prediction] } = await client.query<Prediction>(
      `INSERT INTO predictions (id, match_id, cycle, innings, over_number, user_id, bucket)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (match_id, cycle, innings, over_number, user_id) DO NOTHING
       RETURNING ${predictionColumns}`,
      [randomUUID(), matchId, match.cycle, input.innings, input.over, userId, input.bucket],
    );
    return prediction ? { status: "created", cycle: match.cycle, prediction } : { status: "duplicate" };
  });
}

export async function getPredictions(pool: Pool, matchId: string, userId: string) {
  const { rows: [result] } = await pool.query(
    `SELECT m.id AS "matchId", m.cycle, history.predictions
     FROM matches m
     CROSS JOIN LATERAL (
       SELECT COALESCE(json_agg(p ORDER BY innings, "over"), '[]'::json) AS predictions
       FROM (
         SELECT ${predictionColumns} FROM predictions
         WHERE match_id = m.id AND cycle = m.cycle AND user_id = $2
       ) p
     ) history
     WHERE m.id = $1`,
    [matchId, userId],
  );
  return result;
}

export async function getLeaderboard(pool: Pool, matchId: string) {
  const { rows: [result] } = await pool.query(
    `SELECT m.id AS "matchId", m.cycle, rankings.leaderboard
     FROM matches m
     CROSS JOIN LATERAL (
       SELECT COALESCE(json_agg(t ORDER BY points DESC, name COLLATE "C", "userId"), '[]'::json) AS leaderboard
       FROM (
         SELECT u.id AS "userId", u.name, sum(p.points) AS points
         FROM predictions p JOIN users u ON u.id = p.user_id
         WHERE p.match_id = m.id AND p.cycle = m.cycle AND p.scored_at IS NOT NULL
         GROUP BY u.id, u.name
       ) t
     ) rankings
     WHERE m.id = $1`,
    [matchId],
  );
  return result;
}
