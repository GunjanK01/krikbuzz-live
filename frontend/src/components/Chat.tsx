import { useEffect, useRef, useState, type FormEvent } from "react";
import { ApiError, getChat, sendChat } from "@/lib/api";
import type { ChatMessage, Session } from "@/lib/types";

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
    <section id="chat" aria-labelledby="chat-heading" className="card card-pad scroll-mt-36">
      <h2 id="chat-heading" className="card-title">Fan chat</h2>
      {!loaded && !error && <p role="status" className="mt-2 text-sm text-muted">Loading chat history…</p>}
      {error && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
          <p role="status">{error}</p>
          <button type="button" onClick={() => setRetry((value) => value + 1)} className="button">Retry history</button>
        </div>
      )}
      {loaded && !error && !history.length && <p className="mt-2 text-sm text-muted">No messages yet.</p>}
      <div ref={logRef} role="log" aria-labelledby="chat-heading" aria-live="polite" aria-relevant="additions text"
        tabIndex={0} className="mt-2 max-h-64 overflow-y-auto rounded-lg"
        onScroll={(event) => {
          const log = event.currentTarget;
          followLatest.current = log.scrollHeight - log.scrollTop - log.clientHeight <= 24;
        }}>
        {history.length > 0 && (
          <ol className="divide-y divide-edge">
            {history.map((message) => (
              <li key={message.id} className="flex min-w-0 gap-2.5 py-2 text-sm">
                <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full border border-line bg-raised font-bold text-lime-live">
                  {Array.from(message.userName.trim())[0]?.toUpperCase()}
                </span>
                <div className="min-w-0">
                  <p className="wrap-anywhere font-semibold">{message.userName}</p>
                  <p className="wrap-anywhere whitespace-pre-wrap text-muted">{message.text}</p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
      {session ? (
        <Composer key={session.user.id} matchId={matchId} token={session.token} mergeChat={mergeChat} />
      ) : <p className="mt-3 border-t border-edge pt-3 text-sm text-muted">Log in to join the chat.</p>}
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
    <form className="mt-4 space-y-2 border-t border-edge pt-3" aria-busy={submitting} onSubmit={submit}>
      <label className="block text-sm font-medium" htmlFor="chat-message">Chat message</label>
      <textarea
        id="chat-message" value={draft} rows={2} maxLength={maxLength} aria-describedby="chat-count"
        onChange={(event) => setDraft(event.target.value)} readOnly={submitting}
        className="field text-sm"
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p id="chat-count" className="text-xs text-muted">{draft.length}/{maxLength} characters</p>
        <button type="submit" disabled={submitting || !draft.trim()} className="button button-primary">
          <svg aria-hidden="true" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
            <path d="m22 2-7 20-4-9-9-4 20-7ZM11 13 22 2" />
          </svg>
          {submitting ? "Sending…" : "Send"}
        </button>
      </div>
      <p role="status" className="wrap-anywhere text-sm text-muted empty:hidden">{feedback}</p>
    </form>
  );
}
