import cors from "cors";
import express, { type ErrorRequestHandler } from "express";
import type { Pool } from "pg";
import { createAuth } from "./auth/auth.ts";
import { authRouter } from "./routes/auth.ts";
import type { BallPublisher } from "./services/ingestBall.ts";
import { matchesRouter } from "./routes/matches.ts";

export function createApp(pool: Pool, options: { jwtSecret: string; corsOrigin?: string; publish?: BallPublisher }) {
  const auth = createAuth(pool, options.jwtSecret);
  const origins = (options.corsOrigin?.trim() || "http://localhost:3000").split(",").map((origin) => origin.trim()).filter(Boolean);
  const app = express();
  app.use(cors({ origin: origins }));

  app.get("/", (_req, res) => {
    res.json({ name: "Krikbuzz Live API, gonna solve this assignment greatly and learn too ✨" });
  });
  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok" });
  });
  app.use("/api/auth", authRouter(pool, auth.issueToken));
  app.use("/api/matches", matchesRouter(pool, auth.requireAuth, options.publish));

  const handleError: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (error?.status === 400) {
      res.status(400).json({ error: "Invalid request" });
      return;
    }
    console.error("Request failed", error);
    res.status(500).json({ error: "Internal server error" });
  };
  app.use(handleError);
  return app;
}
