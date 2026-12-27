import type { Match } from "@/lib/types";

export function Scoreboard({ match }: { match: Match }) {
  const teams = [match.homeTeam, match.awayTeam];
  return (
    <section aria-label="Scoreboard" className="rounded-2xl bg-emerald-950 p-5 text-white sm:p-8">
      <p className="text-sm font-medium text-emerald-200">T20 demo · Match {match.cycle}</p>
      <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-4xl">{teams.join(" vs ")}</h2>
      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        {match.scoreboard.map((score) => (
          <div key={score.innings} className="rounded-xl bg-emerald-900 p-4">
            <p className="text-sm font-medium text-emerald-100">
              {teams[score.innings - 1]} · Innings {score.innings}
            </p>
            {score.innings <= match.innings ? (
              <>
                <p className="my-2 text-3xl font-semibold tabular-nums">
                  <span className="sr-only">{score.runs} runs for {score.wickets} wickets</span>
                  <span aria-hidden="true">{score.runs}/{score.wickets}</span>
                </p>
                <p className="text-sm text-emerald-100">{score.overs} overs · Run rate {score.runRate.toFixed(2)}</p>
              </>
            ) : <p className="my-2 text-emerald-100">Yet to bat</p>}
          </div>
        ))}
      </div>
    </section>
  );
}
