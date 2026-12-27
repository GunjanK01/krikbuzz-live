import { totalRuns } from "@/lib/matchDisplay";
import type { Ball } from "@/lib/types";

export function RecentOvers({ balls }: { balls: Ball[] }) {
  const groups = new Map<string, { innings: number; over: number; runs: number }>();
  for (const ball of balls) {
    const key = `${ball.innings}:${ball.over}`;
    const group = groups.get(key) ?? { innings: ball.innings, over: ball.over, runs: 0 };
    group.runs += totalRuns(ball);
    groups.set(key, group);
  }
  const recent = [...groups.values()].slice(-8);
  const highest = Math.max(1, ...recent.map(({ runs }) => runs));
  const spansInnings = recent.some(({ innings }) => innings !== recent[0]?.innings);

  return (
    <section aria-labelledby="overs-heading" className="card card-pad">
      <h2 id="overs-heading" className="card-title">Runs per over <span className="text-sm font-medium text-muted">(recent)</span></h2>
      {recent.length ? (
        <>
          <p className="mt-1 text-xs text-muted">From loaded deliveries. The first or latest over may be partial.</p>
          <ol className="mt-4 flex items-end gap-1.5 sm:gap-3">
            {recent.map(({ innings, over, runs }, i) => (
              <li key={`${innings}:${over}`} className="min-w-0 flex-1 text-center text-xs">
                <span className="sr-only">Innings {innings}, over {over + 1}, {runs} runs</span>
                <div aria-hidden="true" className="flex h-20 flex-col justify-end gap-1">
                  <span className="font-bold">{runs}</span>
                  <span className={`min-h-0.5 rounded-t ${i === recent.length - 1 ? "bg-lime-live" : "bg-[#56796c]"}`}
                    style={{ height: `${runs / highest * 75}%` }} />
                </div>
                <span aria-hidden="true" className="mt-1 block border-t border-line pt-1.5 text-muted">
                  {spansInnings ? `I${innings} · ` : "Ov "}{over + 1}
                </span>
              </li>
            ))}
          </ol>
        </>
      ) : <p className="mt-2 text-sm text-muted">Waiting for the first delivery.</p>}
    </section>
  );
}
