import { json, Router, type RequestHandler } from "express";
import type { Pool } from "pg";
import { parsePrediction } from "../services/predictionRules.ts";
import { getLeaderboard, getPredictions, submitPrediction } from "../services/predictions.ts";

export function predictionsRouter(pool: Pool, requireAuth: RequestHandler) {
  const router = Router();

  router.post("/:id/predictions", requireAuth, json(), async (req, res) => {
    const input = parsePrediction(req.body);
    if (!input) {
      res.status(400).json({ error: "Choose innings 1 or 2, an over index from 0 to 19, and a valid runs bucket." });
      return;
    }
    const result = await submitPrediction(pool, req.params.id as string, res.locals.user.id, input);
    switch (result.status) {
      case "missing":
        res.status(404).json({ error: "Match not found" });
        break;
      case "locked":
        res.status(409).json({ error: "Predictions are locked for this over." });
        break;
      case "duplicate":
        res.status(409).json({ error: "You already predicted this over." });
        break;
      case "created":
        res.status(201).json({ cycle: result.cycle, prediction: result.prediction });
        break;
    }
  });

  router.get("/:id/predictions/me", requireAuth, async (req, res) => {
    const result = await getPredictions(pool, req.params.id as string, res.locals.user.id);
    if (!result) {
      res.status(404).json({ error: "Match not found" });
      return;
    }
    res.json(result);
  });

  router.get("/:id/leaderboard", async (req, res) => {
    const result = await getLeaderboard(pool, req.params.id);
    if (!result) {
      res.status(404).json({ error: "Match not found" });
      return;
    }
    res.json(result);
  });
  return router;
}
