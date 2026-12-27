import type { Ball, Match } from "../types.ts";
import { computeScoreboard, countsAsWicket } from "./computeScoreboard.ts";

const ballsPerOver = 6;
const maxOvers = 20;
const maxWickets = 10;
const maxBalls = ballsPerOver * maxOvers;

function deliveryLabel(ball: Ball) {
  return `${ball.over}.${ball.ball}`;
}

function summarizeInnings(innings: number, balls: Ball[]) {
  const score = computeScoreboard(balls);
  const totals = new Map<number, number>();
  for (const ball of balls) totals.set(ball.over, (totals.get(ball.over) ?? 0) + ball.batRuns + ball.extras);
  const runsByOver = [...totals].sort(([a], [b]) => a - b).map(([over, runs]) => ({ over, label: over + 1, runs }));
  const highestScoringOver = runsByOver.reduce<typeof runsByOver[number] | null>(
    (highest, current) => !highest || current.runs > highest.runs ? current : highest, null,
  );
  const last = balls.at(-1);
  return {
    innings,
    ...score,
    runRate: score.runRate.toFixed(2),
    fours: balls.filter((ball) => ball.batRuns === 4).length,
    sixes: balls.filter((ball) => ball.batRuns === 6).length,
    dotBalls: balls.filter((ball) => ball.extraType === null && ball.batRuns + ball.extras === 0).length,
    wides: balls.filter((ball) => ball.extraType === "wide").length,
    noBalls: balls.filter((ball) => ball.extraType === "no_ball").length,
    extras: balls.reduce((total, ball) => total + ball.extras, 0),
    wicketsList: balls.filter(countsAsWicket).map((ball) => ({ dismissal: ball.dismissal, overBall: deliveryLabel(ball) })),
    runsByOver,
    highestScoringOver,
    lastBall: last ? {
      overBall: deliveryLabel(last),
      batRuns: last.batRuns,
      extras: last.extras,
      extraType: last.extraType,
      dismissal: last.dismissal,
    } : null,
  };
}

export function computeMatchStats(match: Match, balls: readonly Ball[]) {
  const active = balls.filter((ball) => ball.matchId === match.id && ball.cycle === match.cycle)
    .sort((a, b) => a.seq - b.seq);
  const innings = [1, 2].map((number) => summarizeInnings(number, active.filter((ball) => ball.innings === number)))
    .filter((score) => score.lastBall !== null);
  const [first, second] = innings;
  const target = first && second ? first.runs + 1 : null;
  const runsNeeded = target !== null ? Math.max(0, target - second.runs) : 0;
  const ballsRemaining = second ? Math.max(0, maxBalls - second.legalBalls) : 0;
  const complete = second && (ballsRemaining === 0 || second.wickets >= maxWickets);
  const resultStatus = runsNeeded === 0 ? "won" : complete ? runsNeeded === 1 ? "tied" : "lost" : "chasing";
  const chase = target !== null ? {
    target, runsNeeded, ballsRemaining,
    requiredRunRate: resultStatus === "chasing" ? (runsNeeded * ballsPerOver / ballsRemaining).toFixed(2) : "0.00",
    resultStatus,
  } : null;
  return {
    ballsPerOver, maxOvers, maxWickets,
    matchId: match.id, homeTeam: match.homeTeam, awayTeam: match.awayTeam, cycle: match.cycle,
    currentInnings: active.at(-1)?.innings ?? 1, lastSeq: match.lastSeq,
    innings,
    chase,
    highestScoringOver: innings.at(-1)?.highestScoringOver ?? null,
    unavailableData: [
      "batter names", "bowler names", "player-level scores or wickets", "top scorer", "venue", "toss",
      "weather", "pitch report", "future predictions",
    ],
  };
}

export type MatchStats = ReturnType<typeof computeMatchStats>;
