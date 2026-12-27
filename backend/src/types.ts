export type Dismissal = "bowled" | "caught" | "lbw" | "stumped" | "hit_wicket" | "run_out" | "obstructing_the_field" | "hit_the_ball_twice";

export interface Delivery {
  batRuns: number;
  extras: number;
  extraType: "wide" | "no_ball" | null;
  dismissal: Dismissal | null;
}

export interface Ball extends Delivery {
  matchId: string;
  seq: number;
  cycle: number;
  innings: number;
  over: number;
  ball: number;
  commentary: string | null;
  createdAt: Date;
}

export interface Match {
  id: string;
  homeTeam: string;
  awayTeam: string;
  cycle: number;
  lastSeq: number;
}

export interface ChatMessage {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  text: string;
  createdAt: string;
}
