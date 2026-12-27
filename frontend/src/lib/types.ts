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
