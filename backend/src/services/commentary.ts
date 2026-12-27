import type { Pool } from "pg";
import type { Ball } from "../types.ts";
import { countsAsWicket } from "./computeScoreboard.ts";
import { LlmError, parseLlmJson, type createLlmClient } from "./llmClient.ts";
import type { BallPublisher } from "./ingestBall.ts";

const COOLDOWN_MS = 30_000;
const MAX_LENGTH = 180;
export type GenerateCommentary = (ball: Ball) => Promise<string>;
export type CommentaryUpdate = Pick<Ball, "matchId" | "seq" | "cycle"> & { commentary: string };

export function commentaryEnabled(value?: string) {
  return value?.trim().toLowerCase() !== "false";
}

export function fallbackCommentary(ball: Ball): string {
  const runs = ball.batRuns + ball.extras;
  const outcome = [
    ball.extraType === "wide" ? "wide" : ball.extraType === "no_ball" ? "no-ball" : "",
    countsAsWicket(ball) ? `wicket (${ball.dismissal!.replaceAll("_", " ")})` : "",
    runs === 0 ? "no run" : `${runs} ${runs === 1 ? "run" : "runs"}`,
  ].filter(Boolean).join(", ");
  return `Innings ${ball.innings}, ${ball.over}.${ball.ball} — ${outcome}.`;
}

function validLine(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= MAX_LENGTH &&
    !/[\r\n\u2028\u2029\0]/.test(value.trim()) &&
    !/^(sure\b|here(?:'s| is)\b|of course\b)/i.test(value.trim());
}

export function createLlmCommentary(client: ReturnType<typeof createLlmClient>): GenerateCommentary {
  return async (ball) => {
    const { innings, over, ball: delivery, batRuns, extras, extraType, dismissal } = ball;
    const content = await client.complete([
      {
        role: "system",
        content: 'Write one concise single-line cricket commentary using only the provided JSON delivery facts. Do not invent player names, stadium, match situation or numbers. Return only {"commentary":"..."} with no preamble.',
      },
      { role: "user", content: JSON.stringify({ innings, over, ball: delivery, batRuns, extras, extraType, dismissal }) },
    ], 0.2);
    return parseLlmJson(content, (value): value is { commentary: string } =>
      !!value && typeof value === "object" && Object.keys(value).length === 1 &&
      "commentary" in value && validLine(value.commentary),
    ).commentary.trim();
  };
}

export function createCommentaryGenerator(
  generate: GenerateCommentary,
  { enabled = true, now = Date.now, maxConcurrent = 1 } = {},
): GenerateCommentary {
  let active = 0;
  let cooldownUntil = 0;
  return async (ball) => {
    if (!enabled || active >= maxConcurrent || now() < cooldownUntil) return fallbackCommentary(ball);
    active++;
    try {
      const line = await generate(ball);
      return validLine(line) ? line.trim() : fallbackCommentary(ball);
    } catch (error) {
      if (error instanceof LlmError && error.status === 429) cooldownUntil = now() + COOLDOWN_MS;
      return fallbackCommentary(ball);
    } finally {
      active--;
    }
  };
}

export function createCommentaryJobs(pool: Pool, generate: GenerateCommentary, publish: (update: CommentaryUpdate) => void) {
  const pending = new Set<Promise<void>>();
  let closing = false;

  function afterBallBroadcast(publishBall: BallPublisher): BallPublisher {
    return (ball, leaderboard) => {
      publishBall(ball, leaderboard);
      if (closing || ball.commentary !== null) return;
      const job = new Promise<void>((resolve) => setImmediate(resolve))
        .then(() => generate(ball))
        .then(async (commentary) => {
          const { matchId, seq, cycle } = ball;
          const { rowCount } = await pool.query(
            "UPDATE balls SET commentary = $3 WHERE match_id = $1 AND seq = $2 AND cycle = $4 AND commentary IS NULL",
            [matchId, seq, commentary, cycle],
          );
          if (rowCount) publish({ matchId, seq, cycle, commentary });
        })
        .catch((error: unknown) => console.error("Failed to store or deliver ball commentary", error))
        .finally(() => { pending.delete(job); });
      pending.add(job);
    };
  }

  return {
    afterBallBroadcast,
    async drain() {
      closing = true;
      await Promise.all(pending);
    },
  };
}
