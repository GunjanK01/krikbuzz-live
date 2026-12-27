import { useCallback, useState, type FormEvent } from "react";
import { getMyPredictions, savePrediction } from "@/lib/api";
import type { Ball, Match, PredictionTarget, RunsBucket } from "@/lib/types";
import { useCycleData } from "@/lib/useCycleData";

const runBuckets: RunsBucket[] = ["0-5", "6-10", "11+"];
const targets: PredictionTarget[] = ([1, 2] as const).flatMap((innings) =>
  Array.from({ length: 20 }, (_, over) => ({ innings, over })));
const control = "min-w-0 max-w-full rounded-lg border border-stone-400 bg-white px-3 py-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-950";

function inningsFinished(match: Match, innings: number) {
  const score = match.scoreboard.find((entry) => entry.innings === innings);
  const first = match.scoreboard.find((entry) => entry.innings === 1);
  return match.innings > innings || !!score && (
    score.legalBalls >= 120 || score.wickets >= 10 ||
    (innings === 2 && !!first && score.runs > first.runs)
  );
}

function isLocked(match: Match, recent: Ball[], target: PredictionTarget) {
  const score = match.scoreboard.find((entry) => entry.innings === target.innings);
  return inningsFinished(match, target.innings) || (score?.legalBalls ?? 0) > target.over * 6 ||
    recent.some((ball) => ball.innings === target.innings && ball.over === target.over);
}

function targetLabel({ innings, over }: PredictionTarget) {
  return `Innings ${innings} · Over ${over + 1}`;
}

export function Predictions({ match, recent, token, live, revision }: {
  match: Match; recent: Ball[]; token?: string; live: boolean; revision: number;
}) {
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [bucket, setBucket] = useState<RunsBucket>("0-5");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const request = useCallback((signal: AbortSignal) => getMyPredictions(match.id, token!, signal), [match.id, token]);
  const { data, error, reload } = useCycleData(token ? request : null, match.cycle, revision);

  const open = targets.map((target) => !isLocked(match, recent, target));
  const index = selectedIndex ?? Math.max(0, open.findIndex(Boolean));
  const target = targets[index];
  const alreadyPredicted = data?.predictions.some((p) => p.innings === target.innings && p.over === target.over);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || !live || !open[index] || alreadyPredicted || busy || !data) return;

    setSelectedIndex(index);
    setBusy(true);
    setMessage("");
    try {
      const result = await savePrediction(match.id, token, { ...target, bucket });
      setMessage(result.cycle === match.cycle ? "Prediction saved." : "Prediction saved for the new match cycle.");
      reload();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save prediction.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="predictions-heading" className="rounded-2xl border border-stone-200 bg-white p-5">
      <h2 id="predictions-heading" className="text-lg font-semibold">Over predictions</h2>
      {token ? (
        <>
          <form onSubmit={submit} aria-busy={busy} className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-sm">Target over
              <select className={control} value={index} disabled={busy} onChange={(event) => {
                setSelectedIndex(Number(event.target.value));
                setMessage("");
              }}>
                {targets.map((option, i) => (
                  <option key={i} value={i}>{targetLabel(option)} ({open[i] ? "Open" : "Locked"})</option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-sm">Runs in the over
              <select className={control} value={bucket} disabled={busy} onChange={(event) => setBucket(event.target.value as RunsBucket)}>
                {runBuckets.map((value) => <option key={value}>{value}</option>)}
              </select>
            </label>
            <p role="status" className="text-sm sm:col-span-2">
              {alreadyPredicted ? "Prediction submitted for this over." : open[index] ? "Predictions open." : "Predictions locked."}
              {!live && " Waiting for live updates."}
            </p>
            <button type="submit" disabled={busy || !live || !open[index] || alreadyPredicted || !data}
              className="justify-self-start rounded-lg bg-emerald-950 px-3 py-2 text-sm font-medium text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-950 disabled:opacity-60">
              {busy ? "Saving…" : "Submit prediction"}
            </button>
            <p aria-live="polite" className="text-sm empty:hidden sm:col-span-2">{message}</p>
          </form>
          <h3 className="mt-5 font-semibold">Your predictions</h3>
          <div aria-live="polite" className="mt-2 text-sm">
            {error && <p>{error}</p>}
            {!data && !error && <p>Loading predictions…</p>}
            {data?.predictions.length === 0 && <p>No predictions for this match yet.</p>}
            {!!data?.predictions.length && (
              <ul className="divide-y divide-stone-200">
                {data.predictions.map((prediction) => (
                  <li key={prediction.id} className="flex flex-wrap justify-between gap-x-3 py-2">
                    <span>{targetLabel(prediction)} · {prediction.bucket} runs</span>
                    <span>{prediction.scoredAt ? `${prediction.points} pts` :
                      inningsFinished(match, prediction.innings) ? "Unscored" : "Pending"}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {error && <button type="button" onClick={reload} className={`mt-2 text-sm ${control}`}>Retry predictions</button>}
        </>
      ) : <p className="mt-2 text-sm">Log in to predict an over and see your points.</p>}
    </section>
  );
}
