import type { Pool } from "pg";
import type { Ball, Delivery } from "../types.ts";
import { ingestBall, type BallPublisher } from "./ingestBall.ts";

const INTERVAL_MS = 2500;
const runs = [0, 0, 1, 1, 1, 2, 2, 3, 4, 4, 6];

function isFreeHit(balls: readonly Ball[]): boolean {
  for (let i = balls.length - 1; i >= 0; i--) {
    if (balls[i].extraType === "no_ball") return true;
    if (balls[i].extraType === null) return false;
  }
  return false;
}

export function simulateDelivery(balls: readonly Ball[]): Delivery {
  const outcome = Math.random();
  if (outcome < 0.05) return { batRuns: 0, extras: 1, extraType: "wide", dismissal: null };
  if (outcome < 0.07) return { batRuns: 0, extras: 1, extraType: "no_ball", dismissal: null };
  if (outcome < 0.11 && !isFreeHit(balls)) return { batRuns: 0, extras: 0, extraType: null, dismissal: "bowled" };
  return { batRuns: runs[Math.floor(Math.random() * runs.length)], extras: 0, extraType: null, dismissal: null };
}

export function startSimulator(pool: Pool, publish: BallPublisher) {
  let pending: Promise<unknown> | undefined;
  function tick() {
    if (pending) return;
    pending = ingestBall(pool, "demo", simulateDelivery, publish)
      .catch((error: unknown) => console.error("Demo delivery failed", error))
      .finally(() => { pending = undefined; });
  }
  tick();
  const timer = setInterval(tick, INTERVAL_MS);
  return async () => {
    clearInterval(timer);
    await pending;
  };
}
