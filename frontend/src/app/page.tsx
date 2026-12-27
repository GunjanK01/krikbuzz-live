"use client";

import { useState } from "react";
import { Account } from "@/components/Account";
import { BallFeed } from "@/components/BallFeed";
import { Scoreboard } from "@/components/Scoreboard";
import { useDemoFeed } from "@/lib/useDemoFeed";

const statusLabels = {
  loading: "Loading live match…",
  connecting: "Connecting to live updates…",
  live: "Live",
  reconnecting: "Connection interrupted. Retrying…",
  empty: "No demo match is available yet.",
  error: "Live updates are unavailable.",
};

export default function Home() {
  const [refresh, setRefresh] = useState(0);
  const { view, status, error } = useDemoFeed(refresh);

  return (
    <main className="mx-auto w-full max-w-3xl space-y-4 px-4 py-5 sm:px-6 sm:py-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-lg font-semibold tracking-tight text-emerald-950">Krikbuzz Live</h1>
        <p role="status" className="text-sm text-stone-700">{statusLabels[status]}</p>
      </div>
      {(status === "error" || status === "empty" || status === "reconnecting") && (
        <div className="flex flex-wrap items-center gap-3">
          {status === "error" && <p className="text-sm">{error}</p>}
          <button type="button" onClick={() => setRefresh((value) => value + 1)}
            className="rounded-lg bg-emerald-950 px-3 py-2 text-sm font-medium text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-950">Retry now</button>
        </div>
      )}
      {view && <Scoreboard match={view.match} />}
      <Account />
      {view && <BallFeed balls={[...view.balls].reverse()} />}
    </main>
  );
}
