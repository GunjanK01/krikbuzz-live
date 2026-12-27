import type { Ball } from "../types.ts";

export const buckets = ["0-5", "6-10", "11+"] as const;
export type Bucket = typeof buckets[number];

export interface PredictionInput {
  innings: 1 | 2;
  over: number;
  bucket: Bucket;
}

export function parsePrediction(body: unknown): PredictionInput | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const { innings, over, bucket } = body as Record<string, unknown>;
  if (innings !== 1 && innings !== 2) return null;
  if (typeof over !== "number" || !Number.isInteger(over) || over < 0 || over > 19) return null;
  if (bucket !== "0-5" && bucket !== "6-10" && bucket !== "11+") return null;
  return { innings, over, bucket };
}

export function isOverLocked(
  target: Pick<PredictionInput, "innings" | "over">,
  cycle: number,
  next: { cycle: number; innings: number; legalBalls: number },
  balls: readonly Pick<Ball, "innings" | "over">[],
): boolean {
  return next.cycle !== cycle ||
    next.innings > target.innings ||
    (next.innings === target.innings && next.legalBalls > target.over * 6) ||
    balls.some((ball) => ball.innings === target.innings && ball.over === target.over);
}

export function runsBucket(runs: number): Bucket {
  if (runs <= 5) return "0-5";
  return runs <= 10 ? "6-10" : "11+";
}

export function predictionPoints(predicted: Bucket, actual: Bucket): number {
  const distance = Math.abs(buckets.indexOf(predicted) - buckets.indexOf(actual));
  return distance === 0 ? 10 : distance === 1 ? 3 : 0;
}
