import type { Ball, Match, Session } from "./types";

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

async function post<T>(path: string, body: object, token?: string): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(baseUrl + path, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    const message = typeof result?.error === "string" ? result.error.trim() : "";
    throw new Error(message || `Request failed (${response.status})`);
  }
  return response.json();
}

export function authenticate(mode: "login" | "signup", credentials: { email: string; password: string; name?: string }) {
  return post<Session>(`/api/auth/${mode}`, credentials);
}

export function simulateDemo(token: string) {
  return post<{ ball: Ball }>("/api/matches/demo/simulate", {}, token);
}

export function demoSocketUrl(seq: number) {
  const endpoint = new URL(process.env.NEXT_PUBLIC_WS_URL || "ws://localhost:4000/ws");
  if (!["ws:", "wss:"].includes(endpoint.protocol) || endpoint.pathname !== "/ws" ||
      endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    throw new Error("NEXT_PUBLIC_WS_URL must be a full ws:// or wss:// endpoint ending in /ws.");
  }
  endpoint.searchParams.set("matchId", "demo");
  endpoint.searchParams.set("since", String(seq));
  return endpoint.toString();
}
