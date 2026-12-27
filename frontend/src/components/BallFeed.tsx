import { useState } from "react";
import { countWicket, totalRuns } from "@/lib/matchDisplay";
import type { Ball } from "@/lib/types";
import { OutcomeChip } from "./OutcomeChip";

const filters = ["All", "Boundaries", "Wickets"] as const;

function describeDelivery(ball: Ball) {
  const total = totalRuns(ball);
  const outcome = countWicket(ball) ? `Wicket · ${ball.dismissal?.replaceAll("_", " ")}` : null;
  const extra = ball.extraType === "wide" ? "Wide" : ball.extraType === "no_ball" ? "No-ball" : null;
  return [outcome, extra, total === 0 ? "No run" : `${total} ${total === 1 ? "run" : "runs"}`].filter(Boolean).join(" · ");
}

export function BallFeed({ balls }: { balls: Ball[] }) {
  const [filter, setFilter] = useState<typeof filters[number]>("All");
  const visible = balls.filter((ball) => filter === "All" ||
    (filter === "Boundaries" ? ball.batRuns === 4 || ball.batRuns === 6 : countWicket(ball)));

  return (
    <section id="commentary" aria-labelledby="feed-heading" className="card scroll-mt-36">
      <div className="card-pad flex flex-wrap items-start justify-between gap-3 border-b border-edge">
        <div className="min-w-0"><h2 id="feed-heading" className="card-title">Live commentary</h2><p className="text-xs text-muted">Recent deliveries</p></div>
        <div className="flex min-w-0 flex-wrap gap-1.5" role="group" aria-label="Filter recent deliveries">
          {filters.map((item) => (
            <button key={item} type="button" aria-pressed={filter === item} className="button rounded-full text-xs"
              onClick={() => setFilter(item)}>{item}</button>
          ))}
        </div>
      </div>
      {visible.length === 0 ? (
        <p className="card-pad text-sm text-muted" role="status">{balls.length ? "No matching deliveries in the recent feed." : "Waiting for the first delivery."}</p>
      ) : (
        <ol className="divide-y divide-edge">
          {visible.map((ball) => (
            <li key={ball.seq} className={`grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 px-4 py-3 sm:px-5 ${ball.seq === balls[0]?.seq ? "arrival" : ""}`}>
              <OutcomeChip ball={ball} />
              <div className="min-w-0">
                <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3">
                  <p className="wrap-anywhere text-sm font-semibold"><span className="mr-2 text-lime-live">{ball.over}.{ball.ball}</span>{describeDelivery(ball)}</p>
                  <p className="text-xs text-muted">Delivery #{ball.seq}</p>
                </div>
                {ball.commentary && <p className="mt-1 wrap-anywhere text-sm text-muted">{ball.commentary}</p>}
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
