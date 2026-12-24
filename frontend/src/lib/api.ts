import type { Ball, Match } from "./types";

const baseUrl = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000").replace(/\/$/, "");

async function get<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(baseUrl + path, {
    cache: "no-store",
    signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
  });
  if (!response.ok) throw new Error(`API returned ${response.status}`);
  return response.json();
}

export async function getDemoMatch(signal: AbortSignal) {
  const { matches } = await get<{ matches: Match[] }>("/api/matches", signal);
  return matches.find((match) => match.id === "demo") ?? null;
}

export async function getDemoBalls(since: number, signal: AbortSignal) {
  const { balls } = await get<{ balls: Ball[] }>(`/api/matches/demo/balls?since=${since}`, signal);
  return balls;
}
