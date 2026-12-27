import type { Ball } from "@/lib/types";

function describeDelivery(ball: Ball) {
  const total = ball.batRuns + ball.extras;
  const outcome = ball.dismissal ? `Wicket · ${ball.dismissal.replaceAll("_", " ")}` : null;
  const extra = ball.extraType === "wide" ? "Wide" : ball.extraType === "no_ball" ? "No-ball" : null;
  return [outcome, extra, total === 0 ? "No run" : `${total} ${total === 1 ? "run" : "runs"}`]
    .filter(Boolean).join(" · ");
}

export function BallFeed({ balls }: { balls: Ball[] }) {
  return (
    <section aria-labelledby="feed-heading" className="overflow-hidden rounded-2xl border border-stone-200 bg-white">
      <h2 id="feed-heading" className="px-5 py-4 text-lg font-semibold">Recent deliveries</h2>
      {balls.length === 0 ? (
        <p className="px-5 pb-5 text-stone-600">Waiting for the first delivery.</p>
      ) : (
        <ol className="divide-y divide-stone-200 border-t border-stone-200">
          {balls.map((ball) => (
            <li key={ball.seq} className="flex items-center gap-4 px-5 py-3">
              <span className="shrink-0 rounded-md bg-stone-100 px-2 py-1 text-sm font-semibold tabular-nums">{ball.over}.{ball.ball}</span>
              <div className="min-w-0">
                <p className="text-sm font-medium">{describeDelivery(ball)}</p>
                {ball.commentary && <p className="my-1 wrap-anywhere text-sm text-stone-700">{ball.commentary}</p>}
                <p className="text-xs text-stone-600">Innings {ball.innings} · Delivery {ball.seq}</p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
