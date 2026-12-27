export interface InningsScore {
  innings: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
}

export interface Match {
  id: string;
  homeTeam: string;
  awayTeam: string;
  cycle: number;
  lastSeq: number;
  innings: number;
  scoreboard: InningsScore[];
}

export interface Ball {
  seq: number;
  cycle: number;
  innings: number;
  over: number;
  ball: number;
  batRuns: number;
  extras: number;
  extraType: "wide" | "no_ball" | null;
  dismissal: string | null;
  commentary?: string | null;
}

export interface LiveBall extends Ball {
  type: "ball";
  wicket: boolean;
}

export interface User {
  id: string;
  email: string;
  name: string;
  role: "fan" | "admin";
}

export interface Session {
  token: string;
  user: User;
}

export type RunsBucket = "0-5" | "6-10" | "11+";

export interface PredictionTarget {
  innings: 1 | 2;
  over: number;
}

export interface PredictionInput extends PredictionTarget {
  bucket: RunsBucket;
}

export interface Prediction extends PredictionInput {
  id: string;
  points: number;
  scoredAt: string | null;
}

export interface LeaderboardEntry {
  userId: string;
  name: string;
  points: number;
}

export interface LeaderboardUpdate {
  type: "leaderboard";
  matchId: string;
  cycle: number;
}

export interface ChatMessage {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  text: string;
  createdAt: string;
}

export interface ChatUpdate {
  type: "chat";
  matchId: string;
  message: ChatMessage;
}

export interface CommentaryUpdate {
  type: "commentary";
  matchId: string;
  seq: number;
  cycle: number;
  commentary: string;
}
