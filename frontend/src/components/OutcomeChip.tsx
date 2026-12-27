import { countWicket, totalRuns } from "@/lib/matchDisplay";
import type { Ball } from "@/lib/types";

export function OutcomeChip({ ball }: { ball: Ball }) {
  const runs = totalRuns(ball);
  const wicket = countWicket(ball);
  const extra = ball.extraType === "wide" ? "wd" : ball.extraType === "no_ball" ? "nb" : null;
  const label = wicket ? "W" : extra ?? runs;
  const style = wicket ? "border-rose-live bg-[#a82140] text-white" :
    extra ? "border-sky-live text-sky-live" :
    ball.batRuns === 4 ? "border-lime-live bg-lime-live text-canvas" :
    ball.batRuns === 6 ? "border-gold bg-gold text-canvas" :
    runs ? "border-line bg-[#1e293b] text-white" : "border-line bg-canvas text-muted";
  const spoken = [
    wicket ? "Wicket" : null,
    extra === "wd" ? "Wide" : extra === "nb" ? "No-ball" : null,
    `${runs} ${runs === 1 ? "run" : "runs"}`,
  ].filter(Boolean).join(", ");
  return (
    <span className={`inline-grid min-h-8 min-w-8 shrink-0 place-items-center rounded-full border px-1.5 text-xs font-bold ${style}`}>
      <span aria-hidden="true">{label}</span><span className="sr-only">{spoken}</span>
    </span>
  );
}
