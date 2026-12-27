"use client";

import { useId, useState, type FormEvent } from "react";
import { authenticate, simulateDemo } from "@/lib/api";
import type { Session } from "@/lib/types";

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-950";
const button = `rounded-lg bg-emerald-950 px-3 py-2 text-sm font-medium text-white disabled:opacity-60 ${focus}`;
const input = `w-full min-w-0 rounded-lg border border-stone-400 bg-white px-3 py-2 ${focus}`;

export function Account({ session, setSession }: {
  session: Session | null;
  setSession: (session: Session | null) => void;
}) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const passwordId = useId();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setShowPassword(false);
    const data = new FormData(event.currentTarget);
    setMessage("");
    setBusy(true);
    try {
      setSession(await authenticate(mode, {
        email: String(data.get("email")),
        password: String(data.get("password")),
        ...(mode === "signup" ? { name: String(data.get("name")) } : {}),
      }));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not sign in");
    } finally {
      setBusy(false);
    }
  }

  async function simulate() {
    if (!session) return;
    setBusy(true);
    setMessage("");
    try {
      await simulateDemo(session.token);
      setMessage("Delivery simulated.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not simulate a delivery");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="account-heading" className="rounded-2xl border border-stone-200 bg-white p-5">
      <h2 id="account-heading" className="text-lg font-semibold">{session ? "Account" : mode === "login" ? "Log in" : "Sign up"}</h2>
      {session ? (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <p className="min-w-0 wrap-anywhere">{session.user.name}</p>
          <button type="button" className={button} disabled={busy} onClick={() => { setSession(null); setMessage(""); }}>Log out</button>
          {session.user.role === "admin" && (
            <button type="button" className={button} disabled={busy} onClick={() => void simulate()}>
              {busy ? "Simulating…" : "Simulate delivery"}
            </button>
          )}
        </div>
      ) : (
        <form onSubmit={submit} className="mt-3 grid gap-3 sm:grid-cols-2" aria-busy={busy}>
          {mode === "signup" && (
            <label className="grid gap-1 text-sm">Name
              <input className={input} name="name" autoComplete="name" required maxLength={100} />
            </label>
          )}
          <label className="grid gap-1 text-sm">Email
            <input className={input} name="email" type="email" autoComplete="email" required maxLength={254} />
          </label>
          <div className="grid gap-1 text-sm">
            <label htmlFor={passwordId}>Password</label>
            <div className="relative">
              <input
                id={passwordId}
                className={`${input} pr-12`}
                key={mode}
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                required
              />
              <button
                type="button"
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                onClick={() => setShowPassword((visible) => !visible)}
                className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-r-lg text-stone-700 focus-visible:outline-2 focus-visible:outline-emerald-950 focus-visible:-outline-offset-2"
              >
                <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  {showPassword ? (
                    <>
                      <path d="m3 3 18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.2A10.1 10.1 0 0 1 12 5c6 0 10 7 10 7a15 15 0 0 1-2.2 2.8M6.2 6.2C3.6 8.3 2 12 2 12s4 7 10 7c1.5 0 2.9-.4 4.1-1" />
                    </>
                  ) : (
                    <>
                      <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z" />
                      <circle cx="12" cy="12" r="3" />
                    </>
                  )}
                </svg>
              </button>
            </div>
          </div>
          <div className="flex flex-wrap gap-3 sm:col-span-2">
            <button type="submit" className={button} disabled={busy}>{busy ? "Please wait…" : mode === "login" ? "Log in" : "Sign up"}</button>
            <button type="button" className={`rounded-lg px-2 text-sm font-medium underline ${focus}`} disabled={busy} onClick={() => {
              setShowPassword(false);
              setMode(mode === "login" ? "signup" : "login");
              setMessage("");
            }}>{mode === "login" ? "Create an account" : "Use an existing account"}</button>
          </div>
        </form>
      )}
      <p role="status" className="text-sm text-stone-700 empty:hidden mt-3">{message}</p>
    </section>
  );
}
