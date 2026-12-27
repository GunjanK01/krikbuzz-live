import { battingTeam, chaseContext, teamCode, totalRuns } from "@/lib/matchDisplay";
import type { Ball, Match } from "@/lib/types";
import { OutcomeChip } from "./OutcomeChip";

function TeamMark({ team, active }: { team: string; active: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 58 44" className={`h-10 w-[3.3rem] shrink-0 ${active ? "text-lime-live" : "text-muted"}`}>
      <path d="M4 2h42l8 8v32H12l-8-8Z" fill="#131e22" stroke="currentColor" strokeWidth="1" />
      <text x="29" y="28" textAnchor="middle" fill="currentColor" fontSize="14" fontWeight="800" letterSpacing="1">{teamCode(team)}</text>
    </svg>
  );
}

export function Scoreboard({ match, balls, live }: { match: Match; balls: Ball[]; live: boolean }) {
  const active = match.scoreboard.find(({ innings }) => innings === match.innings);
  const chase = chaseContext(match);
  const deliveries = balls.filter((ball) => ball.cycle === match.cycle && ball.innings === match.innings);
  const latest = deliveries.at(-1);
  const overBalls = deliveries.filter(({ over }) => over === latest?.over);
  const displayOver = latest?.over ?? 0;
  const legal = overBalls.filter(({ extraType }) => extraType === null).length;
  const unbowled = Math.max(0, 6 - Math.max(legal, (active?.legalBalls ?? 0) - displayOver * 6));
  const overRuns = overBalls.reduce((sum, ball) => sum + totalRuns(ball), 0);
  const partial = !!latest && balls[0]?.seq > 1 && overBalls[0] === balls[0];

  return (
    <section id="scoreboard" aria-labelledby="match-heading" className="card score-hero scroll-mt-36">
      <div className="p-4 sm:p-6 lg:p-7">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="eyebrow">T20 demo · Match {match.cycle}</p>
          {live && <span className="pill border-lime-live/30 bg-lime-live/10 text-lime-live">LIVE</span>}
        </div>
        <h2 id="match-heading" className="mt-3 text-xl font-bold tracking-tight sm:text-2xl">{match.homeTeam} vs {match.awayTeam}</h2>
        {active && (
          <div className="mt-4 flex min-w-0 flex-wrap items-end justify-between gap-x-4 gap-y-2 border-b border-edge pb-4">
            <div className="min-w-0">
              <p className="eyebrow text-lime-live">{battingTeam(match)} batting</p>
              <p className="mt-1 wrap-anywhere text-[clamp(2.75rem,10.5vw,5.5rem)] leading-none font-black tracking-[-0.06em]">
                <span className="sr-only">{active.runs} runs for {active.wickets} wickets</span>
                <span className="score-flash inline-block max-w-full" aria-hidden="true" key={`${match.cycle}:${match.innings}:${active.runs}:${active.wickets}`}>
                  {active.runs}<span className="font-light text-muted">/</span>{active.wickets}
                </span>
              </p>
            </div>
            <dl className="flex shrink-0 gap-4 pb-1 text-sm">
              <div><dt className="eyebrow">Overs</dt><dd className="mt-0.5 font-bold">{active.overs} ov</dd></div>
              <div><dt className="eyebrow"><abbr title="Current run rate" className="no-underline">CRR</abbr></dt><dd className="mt-0.5 font-bold">{active.runRate.toFixed(2)}</dd></div>
            </dl>
          </div>
        )}
        <div className="mt-4 grid grid-cols-2 gap-2">
          {[match.homeTeam, match.awayTeam].map((team, index) => {
            const innings = index + 1;
            const score = match.scoreboard.find((entry) => entry.innings === innings);
            return (
              <div key={innings} className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-edge bg-canvas/60 p-2 sm:p-3">
                <TeamMark team={team} active={match.innings === innings} />
                <div className="min-w-0">
                  <h3 className="wrap-anywhere text-sm font-bold">{team}</h3>
                  <p className="text-xs text-muted">{score && innings <= match.innings ? `${score.runs}/${score.wickets} · ${score.overs} ov` : "Yet to bat"}</p>
                </div>
              </div>
            );
          })}
        </div>
        {chase && (
          <p className="mt-3 rounded-lg border border-lime-live/25 bg-lime-live/8 px-3 py-2 text-sm text-ink">
            <strong className="text-lime-live">Target {chase.target}</strong><span className="text-muted"> · {chase.text}</span>
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-b-xl border-t border-edge bg-canvas/50 px-4 py-3 sm:px-6 lg:px-7">
        <div className="shrink-0">
          <p className="eyebrow">This over <span className="text-ink">· {displayOver + 1}</span></p>
          <p className="mt-0.5 text-xs text-muted">{overBalls.length ? `${overRuns} ${overRuns === 1 ? "run" : "runs"}${partial ? " shown" : ""}` : "Waiting for a delivery"}</p>
        </div>
        <ol aria-label="Deliveries and legal balls remaining in this over" className="flex min-w-0 flex-wrap items-center gap-1.5">
          {overBalls.map((ball) => <li key={ball.seq}><OutcomeChip ball={ball} /></li>)}
          {Array.from({ length: unbowled }, (_, index) => (
            <li key={`remaining-${index}`} className="grid size-8 place-items-center rounded-full border border-dashed border-line text-muted">
              <span aria-hidden="true">·</span><span className="sr-only">Legal ball unbowled</span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
