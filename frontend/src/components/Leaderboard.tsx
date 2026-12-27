import { useCallback } from "react";
import { getLeaderboard } from "@/lib/api";
import { useCycleData } from "@/lib/useCycleData";

export function Leaderboard({ matchId, cycle, revision }: { matchId: string; cycle: number; revision: number }) {
  const request = useCallback((signal: AbortSignal) => getLeaderboard(matchId, signal), [matchId]);
  const { data, error, reload } = useCycleData(request, cycle, revision);

  return (
    <section aria-labelledby="leaderboard-heading" className="rounded-2xl border border-stone-200 bg-white p-5">
      <h2 id="leaderboard-heading" className="text-lg font-semibold">Leaderboard</h2>
      <div className="mt-3 text-sm" aria-live="polite">
        {error && <p>{error}</p>}
        {!error && !data && <p>Loading leaderboard…</p>}
        {!error && data?.leaderboard.length === 0 && <p>No predictions have been scored this match.</p>}
        {!!data?.leaderboard.length && (
          <table className="w-full table-auto text-left">
            <thead>
              <tr className="border-b border-stone-200">
                <th scope="col" className="py-2 pr-3">Rank</th>
                <th scope="col" className="py-2">Fan</th>
                <th scope="col" className="py-2 pl-3 text-right">Points</th>
              </tr>
            </thead>
            <tbody>
              {data.leaderboard.map((entry, index) => (
                <tr key={entry.userId} className="border-b border-stone-200 last:border-0">
                  <td className="py-2 pr-3">{index + 1}</td>
                  <th scope="row" className="py-2 font-medium break-all">{entry.name}</th>
                  <td className="py-2 pl-3 text-right tabular-nums">{entry.points}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {error && <button type="button" onClick={reload}
        className="mt-2 rounded px-2 py-1 text-sm underline focus-visible:outline-2 focus-visible:outline-emerald-950">Retry leaderboard</button>}
    </section>
  );
}
