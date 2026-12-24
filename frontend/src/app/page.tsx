"use client";

import { useEffect, useState } from "react";
import { BallFeed } from "@/components/BallFeed";
import { Scoreboard } from "@/components/Scoreboard";
import { getDemoBalls, getDemoMatch } from "@/lib/api";
import type { Ball, Match } from "@/lib/types";

const FEED_SIZE = 30;

export default function Home() {
  const [match, setMatch] = useState<Match | null | undefined>(undefined);
  const [balls, setBalls] = useState<Ball[]>([]);
  const [error, setError] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let recent: Ball[] = [];
    let lastSeq: number | undefined;
    let lastCycle: number | undefined;

    async function poll() {
      try {
        const next = await getDemoMatch(controller.signal);
        if (next) {
          // A snapshot can be older than the history response if a delivery commits between requests.
          const since = Math.max(0, next.lastSeq - FEED_SIZE, lastSeq ?? 0);
          const incoming = since < next.lastSeq ? await getDemoBalls(since, controller.signal) : [];
          if (controller.signal.aborted) return;
          if (lastCycle !== next.cycle) recent = [];
          recent = [...recent, ...incoming.filter((ball) => ball.seq <= next.lastSeq && ball.cycle === next.cycle)]
            .slice(-FEED_SIZE);
          lastSeq = next.lastSeq;
          lastCycle = next.cycle;
        } else {
          recent = [];
          lastSeq = undefined;
          lastCycle = undefined;
        }
        if (controller.signal.aborted) return;
        setMatch(next);
        setBalls(recent);
        setError(false);
      } catch {
        if (!controller.signal.aborted) setError(true);
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(poll, 1000);
      }
    }

    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [refresh]);

  return (
    <main className="mx-auto w-full max-w-3xl space-y-4 px-4 py-5 sm:px-6 sm:py-8">
      <p className="text-lg font-semibold tracking-tight text-emerald-950">Krikbuzz Live</p>
      {error && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950">
          <p role="status">{match ? "Updates interrupted. Showing the last available score." : "Could not load the demo match."}</p>
          <button type="button" onClick={() => setRefresh((value) => value + 1)}
            className="rounded-lg bg-amber-950 px-4 py-2 font-medium text-white focus-visible:outline-2 focus-visible:outline-offset-2">
            Retry
          </button>
        </div>
      )}
      {!error && match === undefined && <p role="status">Loading live match…</p>}
      {!error && match === null && <p role="status">No demo match available yet.</p>}
      {match && (
        <>
          <Scoreboard match={match} />
          <BallFeed balls={[...balls].reverse()} />
        </>
      )}
    </main>
  );
}
