import { Router } from "express";
import type { Pool } from "pg";
import { ballColumns, matchColumns } from "../db/columns.ts";
import { computeScoreboard } from "../services/computeScoreboard.ts";
import type { Ball, Match } from "../types.ts";

export function matchesRouter(pool: Pool) {
  const router = Router();
  router.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });

  router.get("/", async (_req, res) => {
    const { rows } = await pool.query<Match & { balls: Ball[] }>(`
      SELECT ${matchColumns}, history.balls
      FROM matches
      CROSS JOIN LATERAL (
        SELECT COALESCE(json_agg(delivery ORDER BY seq), '[]'::json) AS balls
        FROM (SELECT ${ballColumns} FROM balls WHERE match_id = matches.id AND cycle = matches.cycle) delivery
      ) history
      ORDER BY id
    `);
    res.json({ matches: rows.map(({ balls, ...match }) => ({
      ...match,
      innings: balls.at(-1)?.innings ?? 1,
      scoreboard: [1, 2].map((innings) => ({
        innings,
        ...computeScoreboard(balls.filter((ball) => ball.innings === innings)),
      })),
    })) });
  });

  router.get("/:id/balls", async (req, res) => {
    const since = req.query.since ?? "0";
    if (typeof since !== "string" || !/^\d+$/.test(since) || !Number.isSafeInteger(Number(since))) {
      res.status(400).json({ error: "since must be a non-negative safe integer" });
      return;
    }
    const { rows: [history] } = await pool.query<{ balls: Ball[] }>(`
      SELECT COALESCE(json_agg(delivery ORDER BY seq) FILTER (WHERE seq IS NOT NULL), '[]'::json) AS balls
      FROM matches
      LEFT JOIN LATERAL (
        SELECT ${ballColumns} FROM balls WHERE match_id = matches.id AND seq > $2::bigint
      ) delivery ON true
      WHERE matches.id = $1
      GROUP BY matches.id
    `,
      [req.params.id, Number(since)]);
    if (!history) {
      res.status(404).json({ error: "Match not found" });
      return;
    }
    res.json(history);
  });

  return router;
}
