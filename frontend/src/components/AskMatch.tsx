import { useId, useRef, useState, type FormEvent } from "react";
import { ApiError, askMatch } from "@/lib/api";

const examples = ["What is the current score and run rate?", "Who is the top scorer?"];
const maxLength = 300;
const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-950";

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
    <section aria-labelledby={`${id}-heading`} className="rounded-2xl border border-stone-200 bg-white p-5">
      <h2 id={`${id}-heading`} className="text-lg font-semibold">Ask the match</h2>
      <div className="my-3 flex flex-wrap gap-2">
        {examples.map((example) => (
          <button type="button" key={example} disabled={busy} onClick={() => {
            setQuestion(example);
            inputRef.current?.focus();
          }} className={`rounded-lg border border-stone-400 px-3 py-1.5 text-left text-sm disabled:opacity-60 ${focus}`}>
            {example}
          </button>
        ))}
      </div>
      <form className="space-y-2" onSubmit={submit} aria-busy={busy}>
        <label htmlFor={id} className="block text-sm font-medium">Question about this match</label>
        <textarea id={id} ref={inputRef} aria-describedby={`${id}-count`} value={question}
          onChange={(event) => setQuestion(event.target.value)} maxLength={maxLength} rows={2} readOnly={busy}
          className={`w-full rounded-lg border border-stone-400 px-3 py-2 text-sm ${focus}`} />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p id={`${id}-count`} className="text-sm text-stone-600">{question.length}/{maxLength} characters</p>
          <button type="submit" disabled={busy || !question.trim()}
            className={`rounded-lg bg-emerald-950 px-3 py-2 text-sm font-medium text-white disabled:opacity-60 ${focus}`}>
            {busy ? "Asking…" : "Ask"}
          </button>
        </div>
      </form>
      <div aria-live="polite" className="mt-3 wrap-anywhere text-sm empty:hidden">
        {busy && <p>Checking the recorded match data…</p>}
        {error && <p>{error}</p>}
        {answer && <div><h3 className="font-semibold">Answer</h3><p className="mt-1 whitespace-pre-wrap">{answer}</p></div>}
      </div>
    </section>
  );
}
