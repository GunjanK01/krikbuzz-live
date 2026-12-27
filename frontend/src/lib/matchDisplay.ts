import type { Ball, LiveBall, Match } from "./types";

export function teamCode(team: string) {
  if (team === "India") return "IND";
  if (team === "Australia") return "AUS";
  return team.slice(0, 3).toUpperCase();
}

export function battingTeam(match: Match) {
  return match.innings === 1 ? match.homeTeam : match.awayTeam;
}

export function countWicket(ball: Ball) {
  if ("wicket" in ball) return (ball as LiveBall).wicket;
  if (!ball.dismissal) return false;
  if (ball.extraType === null || ball.dismissal === "run_out" || ball.dismissal === "obstructing_the_field") return true;
  return ball.extraType === "wide" ? ["stumped", "hit_wicket"].includes(ball.dismissal) : ball.dismissal === "hit_the_ball_twice";
}

export function totalRuns(ball: Ball) {
  return ball.batRuns + ball.extras;
}

export function chaseContext(match: Match) {
  const first = match.scoreboard.find(({ innings }) => innings === 1);
  const second = match.scoreboard.find(({ innings }) => innings === 2);
  if (match.innings !== 2 || !first || !second) return null;
  const target = first.runs + 1;
  const needed = Math.max(0, target - second.runs);
  const remaining = Math.max(0, 120 - second.legalBalls);
  if (needed === 0) return { target, text: `${match.awayTeam} won by ${10 - second.wickets} wickets` };
  if (!remaining || second.wickets >= 10) {
    const margin = first.runs - second.runs;
    return { target, text: margin === 0 ? "Match tied" : `${match.homeTeam} won by ${margin} ${margin === 1 ? "run" : "runs"}` };
  }
  return { target, text: `${match.awayTeam} need ${needed} from ${remaining} balls · RRR ${(needed * 6 / remaining).toFixed(2)}` };
}
