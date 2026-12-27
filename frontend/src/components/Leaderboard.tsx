import { useCallback } from "react";
import { getLeaderboard } from "@/lib/api";
import { useCycleData } from "@/lib/useCycleData";

export function Leaderboard({ matchId, cycle, revision }: { matchId: string; cycle: number; revision: number }) {
  const request = useCallback((signal: AbortSignal) => getLeaderboard(matchId, signal), [matchId]);
  const { data, error, reload } = useCycleData(request, cycle, revision);

  return (
    <section aria-labelledby="leaderboard-heading" className="card card-pad">
      <h2 id="leaderboard-heading" className="card-title">Leaderboard</h2>
      <div className="mt-3 wrap-anywhere text-sm text-muted" aria-live="polite">
        {error && <p>{error}</p>}
        {!error && !data && <p>Loading leaderboard…</p>}
        {!error && data?.leaderboard.length === 0 && <p>No predictions have been scored this match.</p>}
        {!!data?.leaderboard.length && (
          <table className="w-full table-fixed text-left">
            <thead>
              <tr className="border-b border-edge">
                <th scope="col" className="w-14 py-2">Rank</th>
                <th scope="col" className="py-2">Fan</th>
                <th scope="col" className="w-16 py-2 text-right">Points</th>
              </tr>
            </thead>
            <tbody>
              {data.leaderboard.map((entry, index) => (
                <tr key={entry.userId} className="border-b border-edge last:border-0">
                  <td className="py-2 pr-2">
                    <span className={`pill justify-center ${["border-lime-live/35 text-lime-live", "border-sky-live/35 text-sky-live",
                      "border-gold/35 text-amber-200"][index] ?? "text-muted"}`}>{index + 1}</span>
                  </td>
                  <th scope="row" className="py-2 pr-2 font-medium wrap-anywhere text-ink">{entry.name}</th>
                  <td className="py-2 text-right font-bold text-ink">{entry.points}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {error && <button type="button" onClick={reload}
        className="button mt-2">Retry leaderboard</button>}
    </section>
  );
}
