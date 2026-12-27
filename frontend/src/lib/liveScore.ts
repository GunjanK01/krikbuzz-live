import type { InningsScore, LiveBall, Match } from "./types";

function emptyScore(innings: number): InningsScore {
  return { innings, runs: 0, wickets: 0, legalBalls: 0, overs: "0.0", runRate: 0 };
}

export function applyDelivery(match: Match, ball: LiveBall): Match {
  const scores = ball.cycle === match.cycle ? match.scoreboard : [emptyScore(1), emptyScore(2)];
  return {
    ...match,
    cycle: ball.cycle,
    innings: ball.innings,
    lastSeq: ball.seq,
    scoreboard: scores.map((score) => {
      if (score.innings !== ball.innings) return score;
      const runs = score.runs + ball.batRuns + ball.extras;
      const legalBalls = score.legalBalls + Number(ball.extraType === null);
      return {
        ...score,
        runs,
        legalBalls,
        wickets: score.wickets + Number(ball.wicket),
        overs: `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`,
        runRate: legalBalls ? Number((runs * 6 / legalBalls).toFixed(2)) : 0,
      };
    }),
  };
}
