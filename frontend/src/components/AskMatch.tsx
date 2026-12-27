import { useId, useRef, useState, type FormEvent } from "react";
import { ApiError, askMatch } from "@/lib/api";

const examples = ["What is the current score and run rate?", "Who is the top scorer?"];
const maxLength = 300;

function askError(error: unknown) {
  if (!(error instanceof ApiError)) return "Couldn't reach Ask the match. Try again.";
  if (error.status === 429) {
    const seconds = error.retryAfter;
    return seconds ? `Too many questions. Try again in ${seconds} ${seconds === 1 ? "second" : "seconds"}.` :
      "Too many questions. Try again shortly.";
  }
  if (error.status === 503) return "Ask the match is temporarily unavailable. Try again later.";
  return error.message;
}

export function AskMatch({ matchId, token }: { matchId: string; token?: string }) {
  const id = useId();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !question.trim()) return;
    setBusy(true);
    setAnswer("");
    setError("");
    try {
      const result = await askMatch(matchId, question, token);
      setAnswer(result.answer);
    } catch (failure) {
      setError(askError(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section id="ask" aria-labelledby={`${id}-heading`} className="card card-pad scroll-mt-36">
      <h2 id={`${id}-heading`} className="card-title">Ask the match</h2>
      <div className="my-3 flex flex-wrap gap-2">
        {examples.map((example) => (
          <button type="button" key={example} disabled={busy} onClick={() => {
            setQuestion(example);
            inputRef.current?.focus();
          }} className="button max-w-full justify-start rounded-full text-left text-xs">
            {example}
          </button>
        ))}
      </div>
      <form className="space-y-2" onSubmit={submit} aria-busy={busy}>
        <label htmlFor={id} className="block text-sm font-medium">Question about this match</label>
        <textarea id={id} ref={inputRef} aria-describedby={`${id}-count`} value={question}
          onChange={(event) => setQuestion(event.target.value)} maxLength={maxLength} rows={2} readOnly={busy}
          className="field text-sm" />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p id={`${id}-count`} className="text-xs text-muted">{question.length}/{maxLength} characters</p>
          <button type="submit" disabled={busy || !question.trim()}
            className="button button-primary">
            {busy ? "Asking…" : "Ask"}
          </button>
        </div>
      </form>
      <div aria-live="polite" className="mt-3 wrap-anywhere text-sm text-muted empty:hidden">
        {busy && <p>Checking the recorded match data…</p>}
        {error && <p>{error}</p>}
        {answer && <div className="rounded-lg border border-edge border-l-lime-live bg-canvas p-3">
          <h3 className="eyebrow text-lime-live">Match data answer</h3><p className="mt-1 whitespace-pre-wrap text-ink">{answer}</p>
        </div>}
      </div>
    </section>
  );
}
