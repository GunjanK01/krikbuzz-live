import { useCallback, useState, type FormEvent } from "react";
import { getMyPredictions, savePrediction } from "@/lib/api";
import type { Ball, Match, PredictionTarget, RunsBucket } from "@/lib/types";
import { useCycleData } from "@/lib/useCycleData";

const runBuckets: RunsBucket[] = ["0-5", "6-10", "11+"];
const targets: PredictionTarget[] = ([1, 2] as const).flatMap((innings) =>
  Array.from({ length: 20 }, (_, over) => ({ innings, over })));
const control = "field max-w-full text-sm";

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
    <section id="predictions" aria-labelledby="predictions-heading" className="card card-pad scroll-mt-36">
      <h2 id="predictions-heading" className="card-title">Over predictions</h2>
      {token ? (
        <>
          <form onSubmit={submit} aria-busy={busy} className="mt-3 grid min-w-0 gap-3">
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
            <fieldset className="min-w-0">
              <legend className="mb-2 text-sm font-medium">Runs in the over</legend>
              <div className="grid grid-cols-3 gap-2">
                {runBuckets.map((value) => (
                  <button type="button" className="button" key={value} aria-pressed={bucket === value} disabled={busy}
                    onClick={() => setBucket(value)}>{value}</button>
                ))}
              </div>
            </fieldset>
            <div role="status" className="flex flex-wrap items-center gap-2 text-sm text-muted">
              <span className={`pill ${open[index] && !alreadyPredicted ? "text-lime-live" : "text-amber-200"}`}>
                {alreadyPredicted ? "Submitted" : open[index] ? "Open" : "Locked"}
              </span>
              {!live && <span>Waiting for live updates.</span>}
            </div>
            <button type="submit" disabled={busy || !live || !open[index] || alreadyPredicted || !data}
              className="button button-primary w-full">
              {busy ? "Saving…" : "Lock my prediction"}
            </button>
            <p aria-live="polite" className="wrap-anywhere text-sm text-muted empty:hidden">{message}</p>
          </form>
          <h3 className="mt-5 border-t border-edge pt-4 text-sm font-bold">Your predictions</h3>
          <div aria-live="polite" className="mt-2 wrap-anywhere text-sm text-muted">
            {error && <p>{error}</p>}
            {!data && !error && <p>Loading predictions…</p>}
            {data?.predictions.length === 0 && <p>No predictions for this match yet.</p>}
            {!!data?.predictions.length && (
              <ul className="divide-y divide-edge">
                {data.predictions.map((prediction) => (
                  <li key={prediction.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2">
                    <span>{targetLabel(prediction)} · {prediction.bucket} runs</span>
                    <span className={`pill ${prediction.scoredAt && prediction.points === 10 ? "text-lime-live" :
                      prediction.scoredAt && prediction.points === 3 ? "text-amber-200" : "text-muted"}`}>
                      {prediction.scoredAt ? `${prediction.points > 0 ? "+" : ""}${prediction.points} pts` :
                        inningsFinished(match, prediction.innings) ? "Unscored" : "Pending"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {error && <button type="button" onClick={reload} className="button mt-2">Retry predictions</button>}
        </>
      ) : <p className="mt-2 wrap-anywhere text-sm text-muted">Log in to predict an over and see your points.</p>}
    </section>
  );
}
