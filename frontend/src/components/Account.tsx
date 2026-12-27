"use client";

import { useState, type FormEvent } from "react";
import { authenticate, simulateDemo } from "@/lib/api";
import type { Session } from "@/lib/types";

const button = "rounded-lg bg-emerald-950 px-3 py-2 text-sm font-medium text-white disabled:opacity-60";
const input = "rounded-lg border border-stone-400 bg-white px-3 py-2";

export function Account() {
  const [session, setSession] = useState<Session | null>(null);
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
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
          <p>{session.user.name}</p>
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
          <label className="grid gap-1 text-sm">Password
            <input className={input} key={mode} name="password" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} required />
          </label>
          <div className="flex flex-wrap gap-3 sm:col-span-2">
            <button type="submit" className={button} disabled={busy}>{busy ? "Please wait…" : mode === "login" ? "Log in" : "Sign up"}</button>
            <button type="button" className="rounded-lg px-2 text-sm font-medium underline" disabled={busy} onClick={() => {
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
