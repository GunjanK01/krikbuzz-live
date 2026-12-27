import { useEffect, useRef, useState, type FormEvent } from "react";
import { ApiError, getChat, sendChat } from "@/lib/api";
import type { ChatMessage, Session } from "@/lib/types";

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-950";
const button = `rounded-lg bg-emerald-950 px-3 py-2 text-sm font-medium text-white disabled:opacity-60 ${focus}`;
const maxLength = 280;

interface ChatProps {
  matchId: string;
  session: Session | null;
  messages: ChatMessage[];
  revision: number;
  mergeChat: (messages: readonly ChatMessage[]) => void;
}

export function Chat({ matchId, session, messages, revision, mergeChat }: ChatProps) {
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const logRef = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);

  useEffect(() => {
    const controller = new AbortController();
    void getChat(matchId, controller.signal).then((history) => {
      if (controller.signal.aborted) return;
      mergeChat(history);
      setLoaded(true);
      setError("");
    }, () => {
      if (!controller.signal.aborted) setError("Chat history couldn't load. Try again.");
    });
    return () => controller.abort();
  }, [matchId, revision, retry, mergeChat]);

  useEffect(() => {
    const log = logRef.current;
    if (log && followLatest.current) log.scrollTop = log.scrollHeight;
  }, [messages]);

  const history = messages.filter((message) => message.matchId === matchId);

  return (
    <section aria-labelledby="chat-heading" className="rounded-2xl border border-stone-200 bg-white p-5">
      <h2 id="chat-heading" className="text-lg font-semibold">Fan chat</h2>
      {!loaded && !error && <p role="status" className="mt-2 text-sm">Loading chat history…</p>}
      {error && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
          <p role="status">{error}</p>
          <button type="button" onClick={() => setRetry((value) => value + 1)} className={button}>Retry history</button>
        </div>
      )}
      {loaded && !error && !history.length && <p className="mt-2 text-sm">No messages yet.</p>}
      <div ref={logRef} role="log" aria-labelledby="chat-heading" aria-live="polite" aria-relevant="additions text"
        tabIndex={0} className={`mt-2 max-h-72 overflow-y-auto rounded ${focus}`}
        onScroll={(event) => {
          const log = event.currentTarget;
          followLatest.current = log.scrollHeight - log.scrollTop - log.clientHeight <= 24;
        }}>
        {history.length > 0 && (
          <ol className="divide-y divide-stone-200">
            {history.map((message) => (
              <li key={message.id} className="py-2 text-sm">
                <p className="break-words font-semibold">{message.userName}</p>
                <p className="whitespace-pre-wrap break-words">{message.text}</p>
              </li>
            ))}
          </ol>
        )}
      </div>
      {session ? (
        <Composer key={session.user.id} matchId={matchId} token={session.token} mergeChat={mergeChat} />
      ) : <p className="mt-3 text-sm">Log in to join the chat.</p>}
    </section>
  );
}

function chatError(error: unknown): string {
  if (!(error instanceof ApiError)) return "Couldn't send your message. Try again.";
  switch (error.status) {
    case 429:
      return error.retryAfter
        ? `You're sending messages too quickly. Try again in ${error.retryAfter} ${error.retryAfter === 1 ? "second" : "seconds"}.`
        : "You're sending messages too quickly. Try again shortly.";
    case 422:
      return "This message didn't pass moderation. Edit your draft and try again.";
    case 503:
      return "Chat moderation is temporarily unavailable. Your draft is still here.";
    default:
      return error.message;
  }
}

function Composer({ matchId, token, mergeChat }: {
  matchId: string; token: string; mergeChat: ChatProps["mergeChat"];
}) {
  const [draft, setDraft] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || !draft.trim()) return;
    setSubmitting(true);
    setFeedback("");
    try {
      const message = await sendChat(matchId, token, draft);
      mergeChat([message]);
      setDraft("");
      setFeedback("Message sent.");
    } catch (error) {
      setFeedback(chatError(error));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className="mt-4 space-y-2" aria-busy={submitting} onSubmit={submit}>
      <label className="block text-sm font-medium" htmlFor="chat-message">Chat message</label>
      <textarea
        id="chat-message" value={draft} rows={2} maxLength={maxLength} aria-describedby="chat-count"
        onChange={(event) => setDraft(event.target.value)} readOnly={submitting}
        className={`w-full rounded-lg border border-stone-400 px-3 py-2 text-sm ${focus}`}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p id="chat-count" className="text-sm text-stone-600">{draft.length}/{maxLength} characters</p>
        <button type="submit" disabled={submitting || !draft.trim()} className={button}>{submitting ? "Sending…" : "Send"}</button>
      </div>
      <p role="status" className="text-sm empty:hidden">{feedback}</p>
    </form>
  );
}
