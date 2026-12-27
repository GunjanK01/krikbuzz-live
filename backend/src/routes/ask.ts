import { json, Router } from "express";
import type { Pool } from "pg";
import { ballColumns, matchColumns } from "../db/columns.ts";
import type { Ball, Match } from "../types.ts";
import { computeMatchStats } from "../services/matchStats.ts";
import { createSlidingWindow } from "../services/chatRateLimit.ts";
import { parseQuestion, resolveMatchAnswer, type AnswerQuestion } from "../services/askMatch.ts";

export interface AskOptions {
  answerQuestion: AnswerQuestion;
  verifyAuthorization: (header?: string) => string | null;
  now?: () => number;
}

export function askRouter(pool: Pool, options: AskOptions) {
  const router = Router();
  const retryAfter = createSlidingWindow(10, 60_000, options.now);

  router.post("/:id/ask", json(), async (req, res) => {
    const question = parseQuestion(req.body?.question);
    if (question === null) {
      res.status(400).json({ error: "Enter a question of 1 to 300 characters." });
      return;
    }
    // A single statement observes the match and every active-cycle ball in the same snapshot.
    const { rows: [snapshot] } = await pool.query<Match & { balls: Ball[] }>(`
      SELECT ${matchColumns}, history.balls
      FROM matches
      CROSS JOIN LATERAL (
        SELECT COALESCE(json_agg(delivery ORDER BY seq ASC), '[]'::json) AS balls
        FROM (
          SELECT ${ballColumns} FROM balls WHERE match_id = matches.id AND cycle = matches.cycle
        ) delivery
      ) history
      WHERE matches.id = $1
    `, [req.params.id]);
    if (!snapshot) {
      res.status(404).json({ error: "Match not found" });
      return;
    }

    const claimedId = options.verifyAuthorization(req.get("Authorization"));
    const user = claimedId ? await pool.query("SELECT id FROM users WHERE id = $1", [claimedId]) : null;
    const key = user?.rowCount ? `user:${claimedId}` : `ip:${req.ip ?? req.socket.remoteAddress ?? "unknown"}`;
    const wait = retryAfter(key);
    if (wait !== null) {
      res.set("Retry-After", String(wait)).status(429).json({ error: "Too many questions. Try again shortly." });
      return;
    }

    const { balls, ...match } = snapshot;
    const stats = computeMatchStats(match, balls);
    try {
      const verdict = await options.answerQuestion(stats, question);
      res.json({ answer: resolveMatchAnswer(verdict, stats, question) });
    } catch {
      res.status(503).json({ error: "Ask the match is temporarily unavailable." });
    }
  });
  return router;
}
