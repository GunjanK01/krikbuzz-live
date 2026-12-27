"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Account } from "@/components/Account";
import { AskMatch } from "@/components/AskMatch";
import { BallFeed } from "@/components/BallFeed";
import { BrandLogo } from "@/components/BrandLogo";
import { Chat } from "@/components/Chat";
import { Leaderboard } from "@/components/Leaderboard";
import { Predictions } from "@/components/Predictions";
import { RecentOvers } from "@/components/RecentOvers";
import { Scoreboard } from "@/components/Scoreboard";
import { ApiError, simulateDemo } from "@/lib/api";
import { battingTeam, teamCode } from "@/lib/matchDisplay";
import type { Session } from "@/lib/types";
import { useDemoFeed } from "@/lib/useDemoFeed";

const SESSION_KEY = "krikbuzz.session";
const sessionListeners = new Set<() => void>();
let cachedRaw: string | null | undefined;
let cachedSession: Session | null = null;

function subscribeSession(listener: () => void) {
  sessionListeners.add(listener);
  return () => {
    sessionListeners.delete(listener);
  };
}

function getSessionSnapshot(): Session | null {
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    if (raw === cachedRaw) return cachedSession;
    cachedRaw = raw;
    if (!raw) {
      cachedSession = null;
      return null;
    }
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      const { token, user } = parsed as { token?: unknown; user?: Record<string, unknown> };
      if (
        typeof token === "string" && token.length > 0 &&
        user && typeof user === "object" &&
        typeof user.id === "string" && typeof user.email === "string" && typeof user.name === "string" &&
        (user.role === "fan" || user.role === "admin")
      ) {
        cachedSession = { token, user: { id: user.id, email: user.email, name: user.name, role: user.role } };
        return cachedSession;
      }
    }
    window.sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // Ignore storage access or malformed JSON errors.
  }
  cachedRaw = null;
  cachedSession = null;
  return null;
}

const getServerSessionSnapshot = () => null;

const stateCopy = {
  loading: "Loading live match…",
  connecting: "Connecting to live updates…",
  live: "",
  reconnecting: "Connection interrupted. Retrying…",
  empty: "No demo match is available yet.",
  error: "Live updates are unavailable.",
};

const statusLabels = {
  loading: "Loading",
  connecting: "Connecting",
  live: "Live",
  reconnecting: "Reconnecting",
  empty: "Offline",
  error: "Offline",
};

const jumpLinks = [
  ["#scoreboard", "Score"], ["#commentary", "Commentary"], ["#predictions", "Predict"],
  ["#chat", "Chat"], ["#ask", "Ask"],
];

export default function Home() {
  const [refresh, setRefresh] = useState(0);
  const session = useSyncExternalStore(subscribeSession, getSessionSnapshot, getServerSessionSnapshot);
  const [modalOpen, setModalOpen] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [simulationMessage, setSimulationMessage] = useState("");
  const dialogRef = useRef<HTMLDialogElement>(null);
  const accountTrigger = useRef<HTMLButtonElement>(null);
  const { view, status, error, leaderboardRevision, chatMessages, chatRevision, mergeChat } = useDemoFeed(refresh);
  const score = view?.match.scoreboard.find(({ innings }) => innings === view.match.innings);
  const isLive = status === "live";
  const retryable = status === "error" || status === "empty" || status === "reconnecting";

  const setSession = useCallback((next: Session | null) => {
    try {
      if (next) {
        const raw = JSON.stringify(next);
        window.sessionStorage.setItem(SESSION_KEY, raw);
        cachedRaw = raw;
        cachedSession = next;
      } else {
        window.sessionStorage.removeItem(SESSION_KEY);
        cachedRaw = null;
        cachedSession = null;
      }
    } catch {
      cachedRaw = undefined;
      cachedSession = next;
    }
    for (const listener of sessionListeners) listener();
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (modalOpen && dialog && !dialog.open) dialog.showModal();
  }, [modalOpen]);

  async function simulate() {
    if (session?.user.role !== "admin" || simulating) return;
    setSimulating(true);
    setSimulationMessage("");
    try {
      await simulateDemo(session.token);
      setSimulationMessage("Delivery simulated.");
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSession(null);
      }
      setSimulationMessage(error instanceof Error ? error.message : "Could not simulate a delivery");
    } finally {
      setSimulating(false);
    }
  }

  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 button button-primary">Skip to match centre</a>
      <header className="sticky top-0 z-20 border-b border-edge bg-canvas/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-2 gap-y-1 px-3 py-1.5 sm:gap-x-4 sm:px-6 lg:px-8">
          <BrandLogo />
          <div className="order-3 flex min-h-8 min-w-0 flex-[1_1_100%] flex-wrap items-center gap-x-3 gap-y-1 text-sm sm:order-none sm:flex-[1_1_auto] sm:justify-center">
            {view && score && (
              <p className="min-w-0 wrap-anywhere font-bold">
                <span className="sr-only">{battingTeam(view.match)} {score.runs} runs for {score.wickets} wickets, {score.overs} overs</span>
                <span aria-hidden="true"><span className="text-lime-live">{teamCode(battingTeam(view.match))}</span> {score.runs}/{score.wickets} <span className="font-medium text-muted">· {score.overs} ov</span></span>
              </p>
            )}
            {session?.user.role === "admin" && (
              <button type="button" disabled={simulating} onClick={() => void simulate()} className="button button-primary text-xs">
                {simulating ? "Simulating…" : "Simulate delivery"}
              </button>
            )}
          </div>
          <div className="flex min-w-0 items-center gap-2">
            <p className={`pill text-[0.66rem] sm:text-xs ${isLive ? "text-lime-live" : status === "error" || status === "empty" ? "text-rose-200" : "text-amber-200"}`} role="status">
              <span aria-hidden="true" className={`relative size-2 shrink-0 rounded-full bg-current ${isLive ? "live-dot" : ""}`} />
              {statusLabels[status]}
            </p>
            <button type="button" ref={accountTrigger} aria-haspopup="dialog" aria-expanded={modalOpen}
              className="button rounded-full px-2.5 text-xs sm:px-4 sm:text-sm" onClick={() => setModalOpen(true)}>{session ? "Account" : "Sign in"}</button>
          </div>
          {!!simulationMessage && session?.user.role === "admin" && (
            <p role="status" className="order-last basis-full wrap-anywhere text-xs text-muted">{simulationMessage}</p>
          )}
        </div>
      </header>
      <main id="main" tabIndex={-1} className="mx-auto max-w-7xl px-3 py-4 sm:px-6 sm:py-6 lg:px-8">
        {stateCopy[status] && (
          <div className="card mb-4 flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <p role="status" className="min-w-0 wrap-anywhere text-sm text-muted">
              {stateCopy[status]}{status === "error" && error ? ` ${error}` : ""}
            </p>
            {retryable && <button type="button" className="button" onClick={() => setRefresh((value) => value + 1)}>Retry now</button>}
          </div>
        )}
        {view && (
          <>
            <nav aria-label="Match sections" className="mb-4 flex min-w-0 flex-wrap gap-1.5 lg:hidden">
              {jumpLinks.map(([url, label]) => <a href={url} key={url} className="button rounded-full px-3 text-xs">{label}</a>)}
            </nav>
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1.68fr)_minmax(0,1fr)] lg:gap-5">
              <div className="min-w-0 space-y-4">
                <Scoreboard match={view.match} balls={view.balls} live={isLive} />
                <RecentOvers balls={view.balls.filter(({ cycle }) => cycle === view.match.cycle)} />
                <BallFeed balls={[...view.balls].reverse()} />
              </div>
              <aside aria-label="Fan features" className="min-w-0 space-y-4">
                <Predictions
                  key={`${view.match.id}:${view.match.cycle}:${session?.user.id ?? "guest"}`}
                  match={view.match} recent={view.balls} token={session?.token}
                  live={isLive} revision={leaderboardRevision}
                />
                <Leaderboard key={`leaderboard:${view.match.id}:${view.match.cycle}`}
                  matchId={view.match.id} cycle={view.match.cycle} revision={leaderboardRevision}
                />
                <Chat key={`chat:${view.match.id}`} matchId={view.match.id} session={session} messages={chatMessages}
                  revision={chatRevision} mergeChat={mergeChat} />
                <AskMatch key={`ask:${view.match.id}:${view.match.cycle}`} matchId={view.match.id} token={session?.token} />
              </aside>
            </div>
          </>
        )}
      </main>
      <dialog ref={dialogRef} aria-labelledby="account-heading"
        className="account-dialog card m-auto max-h-[calc(100dvh_-_2rem)] w-[calc(100%_-_2rem)] max-w-md overflow-y-auto text-ink"
        onClose={() => { setModalOpen(false); accountTrigger.current?.focus(); }}>
        {modalOpen && <Account session={session} setSession={setSession} close={() => dialogRef.current?.close()} />}
      </dialog>
    </>
  );
}
