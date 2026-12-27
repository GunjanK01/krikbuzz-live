import type { Delivery, Dismissal } from "../types.ts";
import { countsAsWicket } from "./computeScoreboard.ts";

const dismissals = new Set<Dismissal>([
  "bowled", "caught", "lbw", "stumped", "hit_wicket", "run_out", "obstructing_the_field", "hit_the_ball_twice",
]);

// Undefined requests a random ball, null signals a malformed delivery.
export function parseDelivery(body: unknown): Delivery | undefined | null {
  if (body === undefined) return undefined;
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  if (!Object.keys(body).length) return undefined;
  const { batRuns, extras, extraType = null, dismissal = null } = body as Record<string, unknown>;
  if (Object.keys(body).some((key) => !["batRuns", "extras", "extraType", "dismissal"].includes(key))) return null;
  if (!isRunCount(batRuns) || !isRunCount(extras)) return null;
  if (extraType !== null && extraType !== "wide" && extraType !== "no_ball") return null;
  if ((extraType !== null && extras < 1) || (extraType === "wide" && batRuns !== 0)) return null;
  if (dismissal !== null && !dismissals.has(dismissal as Dismissal)) return null;
  const delivery: Delivery = { batRuns, extras, extraType, dismissal: dismissal as Dismissal | null };
  return dismissal !== null && !countsAsWicket(delivery) ? null : delivery;
}

function isRunCount(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 2_147_483_647;
}
