import type { Ball, ChatMessage, LeaderboardEntry, Match, Prediction, PredictionInput, Session } from "./types";

const baseUrl = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000").replace(/\/$/, "");

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly retryAfter?: number) {
    super(message);
    this.name = "ApiError";
  }
}

async function responseError(response: Response) {
  const result = await response.json().catch(() => null);
  const message = typeof result?.error === "string" ? result.error.trim() : "";
  const delay = response.headers.get("Retry-After")?.trim() ?? "";
  const seconds = Number(delay);
  const retryAfter = /^\d+$/.test(delay) && Number.isSafeInteger(seconds) && seconds > 0 ? seconds : undefined;
  return new ApiError(message || `Request failed (${response.status})`, response.status, retryAfter);
}

async function get<T>(path: string, signal: AbortSignal, token?: string): Promise<T> {
  const response = await fetch(baseUrl + path, {
    cache: "no-store",
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
  });
  if (!response.ok) throw await responseError(response);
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
  if (!response.ok) throw await responseError(response);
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

export function getLeaderboard(matchId: string, signal: AbortSignal) {
  return get<{ cycle: number; leaderboard: LeaderboardEntry[] }>(
    `/api/matches/${encodeURIComponent(matchId)}/leaderboard`, signal,
  );
}

export function getMyPredictions(matchId: string, token: string, signal: AbortSignal) {
  return get<{ cycle: number; predictions: Prediction[] }>(
    `/api/matches/${encodeURIComponent(matchId)}/predictions/me`, signal, token,
  );
}

export function savePrediction(matchId: string, token: string, input: PredictionInput) {
  return post<{ cycle: number; prediction: Prediction }>(
    `/api/matches/${encodeURIComponent(matchId)}/predictions`, input, token,
  );
}

export async function getChat(matchId: string, signal: AbortSignal) {
  const { messages } = await get<{ messages: ChatMessage[] }>(
    `/api/matches/${encodeURIComponent(matchId)}/chat`, signal,
  );
  return messages;
}

export async function sendChat(matchId: string, token: string, text: string) {
  const { message } = await post<{ message: ChatMessage }>(
    `/api/matches/${encodeURIComponent(matchId)}/chat`, { text }, token,
  );
  return message;
}

export function askMatch(matchId: string, question: string, token?: string) {
  return post<{ answer: string }>(`/api/matches/${encodeURIComponent(matchId)}/ask`, { question }, token);
}
