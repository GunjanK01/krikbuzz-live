import cors from "cors";
import express, { type ErrorRequestHandler } from "express";
import type { Pool } from "pg";
import { matchesRouter } from "./routes/matches.ts";

export function createApp(pool: Pool) {
  const app = express();
  app.use(cors());
  app.use(express.json());

  app.get("/", (_req, res) => {
    res.json({ name: "Krikbuzz Live API, gonna solve this assignment greatly and learn too ✨" });
  });
  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok" });
  });
  app.use("/api/matches", matchesRouter(pool));

  const handleError: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.status === 400) {
      res.status(400).json({ error: "Invalid request" });
      return;
    }
    console.error("Request failed", error);
    res.status(500).json({ error: "Internal server error" });
  };
  app.use(handleError);
  return app;
}
