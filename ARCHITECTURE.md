# Architecture — Krikbuzz Live

A concise overview of how Krikbuzz Live stays fast, consistent, grounded, and recoverable in production. For setup, endpoints, and demo instructions, see [README.md](./README.md).

## System Diagram

```mermaid
flowchart LR
  Browser["Next.js Client (Vercel)"]
  API["Express API + WS Hub (Render)"]
  Sim["2.5s Demo Simulator"]
  DB["Neon PostgreSQL"]
  LLM["Groq OpenAI-Compatible API"]

  Browser -->|"REST (JSON + Bearer JWT)"| API
  Browser <-->|"WebSocket /ws?matchId=demo&since=seq"| API
  Sim -->|"ingestBall() every 2.5s"| API
  API -->|"Transactions (FOR UPDATE / FOR SHARE)"| DB
  API -->|"Moderation, Ask, Commentary"| LLM
```

### Module Boundaries (Backend)

| Layer | Files | Responsibility |
| :--- | :--- | :--- |
| Process bootstrap | `src/index.ts`, `src/server.ts` | Loads `.env`, creates `pg.Pool`, wraps Express in `http.createServer`, attaches `ws` hub, starts simulator, handles `SIGINT`/`SIGTERM` drain & shutdown. |
| Express app factory | `src/app.ts` | Configures CORS (normalized origins + `Retry-After` exposure), bounded `TRUST_PROXY`, mounts routers, centralized error handler. No port/timers so tests stay isolated. |
| Pure domain logic | `src/services/computeScoreboard.ts`, `predictionRules.ts`, `matchStats.ts`, `chatInput.ts`, `deliveryInput.ts` | Zero I/O — deterministic cricket scoring, dismissal rules, over lock boundaries, stats calculation, and input validation. |
| Transactional writes | `src/config/db.ts`, `src/services/ingestBall.ts`, `predictions.ts`, `scorePredictions.ts` | Single-client `BEGIN`/`COMMIT`/`ROLLBACK` (discards poisoned clients on rollback failure), row locks, cycle rollover, over scoring. |
| Realtime hub | `src/realtime/hub.ts`, `deliveryStream.ts` | Room-based fan-out, replay-before-live buffer, out-of-order commit buffering, ping/pong heartbeats, backlog protection. |
| AI & rate limiting | `src/services/llmClient.ts`, `moderation.ts`, `commentary.ts`, `askMatch.ts`, `chatRateLimit.ts` | Shared native-`fetch` OpenAI-compatible client with `AbortController` timeouts, strict JSON parsing, fail-closed moderation, verified-sentence Q&A guardrail, sliding-window limiters. |

---

## Data Model (PostgreSQL)

Schema lives in [`backend/src/db/schema.sql`](backend/src/db/schema.sql) and is packaged into `dist/db/schema.sql` for compiled production migrations (`node dist/db/setup.js`). All statements are idempotent.

| Table | Primary / Unique Keys | Key Columns & Constraints |
| :--- | :--- | :--- |
| `matches` | `PK (id)` | `home_team`, `away_team`, `last_seq >= 0`, `cycle >= 1` |
| `balls` | `UNIQUE (match_id, seq)` | FK `match_id → matches(id) ON DELETE CASCADE`, `cycle >= 1`, `innings IN (1, 2)`, `over_number 0..19`, `ball_number 1..6`, `bat_runs >= 0`, `extras >= 0`, `extra_type IN ('wide','no_ball')`, `dismissal`, nullable `commentary`, `created_at`. Index: `(match_id, cycle, seq)`. Checks: extras ≥ 1 on wide/no-ball; `bat_runs = 0` on wide. |
| `users` | `PK (id)`, `UNIQUE (email)` | `email` checked `lower(btrim(email))`, `password_hash` (bcrypt cost 12), `name`, `role IN ('fan','admin')`, timestamps. |
| `predictions` | `PK (id)`, `UNIQUE (match_id, cycle, innings, over_number, user_id)` | FK `match_id`, FK `user_id`, `bucket IN ('0-5','6-10','11+')`, `points IN (0,3,10)`, nullable `scored_at`, timestamps. |
| `chat_messages` | `PK (id)` | FK `match_id`, FK `user_id`, `text` checked trimmed length `1..280`, `created_at`. Index: `(match_id, created_at DESC, id DESC)`. |

### Key Invariants
1. **Atomic monotonic sequencing:** `ingestBall()` runs `SELECT ... FROM matches WHERE id = $1 FOR UPDATE`, computes next innings/cycle/over/ball from active-cycle rows, increments `last_seq`, inserts the ball, scores any completed over, commits, **then** broadcasts. `seq` never resets to `1` — match loops increment `cycle` instead.
2. **Deadlock-free prediction locking:** `submitPrediction()` acquires `SELECT cycle FROM matches WHERE id = $1 FOR SHARE` first (same lock order as `ingestBall()`), allowing concurrent fans in parallel while serializing against deliveries. Any delivery (including a wide or no-ball) locks the over. Scoring runs only on the 6th **legal** ball with `AND scored_at IS NULL`.
3. **Public read, strict server-side auth:** `/api/health`, `/api/matches`, `/api/matches/:id/balls`, `/api/matches/:id/leaderboard`, `/api/matches/:id/chat` (`GET`), `/api/matches/:id/ask`, and `/ws` are public. Mutations require `Authorization: Bearer <JWT>` (`HS256`, no role claim inside token — fresh role read from Postgres on every request). Public signup always forces `role = 'fan'`.

---

## Reconnect Replay Sequence

```mermaid
sequenceDiagram
  participant C as Client
  participant H as WS Hub (DeliveryStream)
  participant DB as Neon Postgres

  C->>H: Connect /ws?matchId=demo&since=N
  Note over H: Join room in "replaying" state<br/>buffer live balls before querying DB
  H->>DB: SELECT balls WHERE match_id=$1 AND seq > N ORDER BY seq ASC
  DB-->>H: Committed rows [N+1..M]
  Note over H: Synchronously flush rows,<br/>drain buffered balls with seq > cursor,<br/>flip to "live"
  H-->>C: { type: "ball", seq: N+1..M }
  H-->>C: { type: "ready", seq: M }
  Note over C: Refetch chat/leaderboard on "ready"<br/>and patch missing commentary
```

- Non-ball events (`leaderboard`, `chat`, `commentary`) bypass `DeliveryStream`'s sequential `seq` buffer and never advance `lastSeq`. They are sent only to open, live sockets subscribed to that `matchId`.
- If a client receives a ball out of sequence, it closes with code `4000` and reconnects from its latest applied `seq` with exponential backoff + jitter.

---

## AI Pipeline & Grounding

- **Chat moderation (`POST /api/matches/:id/chat`):** `401` auth → `400` validate/trim/cap (280 chars) → `404` match exists → synchronous 5-in-10s rate limit (`429` + `Retry-After`, consumes slots even on `422`/`503`) → LLM moderation (4s timeout, JSON-encoded untrusted input, ignore-instructions prompt) → `422` user-safe static message or `503` fail closed → single-statement `INSERT` → WS broadcast → `201`.
- **Ask the Match (`POST /api/matches/:id/ask`):** One consistent DB snapshot fetches `matches` + all active-cycle `balls`. `computeMatchStats()` computes exact totals, pre-formatted 2-decimal rates, over breakdowns, chase context, and an explicit `unavailableData` list (no player names, toss, weather, or venue exist in the schema). The LLM may only choose/combine verbatim entries from `verifiedSentences(stats)`. Post-validation checks both parsed numeric tokens and exact sentence matches; any mismatch, refusal, or unsupported question returns a fixed server refusal string (`200 { answer }`). Provider failures return `503`.
- **Ball commentary:** Scheduled asynchronously (`setImmediate`) after both commit and `ball` WS broadcast, guarded by `maxConcurrent = 1`, a 30s upstream-`429` cooldown, `AND cycle = $4 AND commentary IS NULL`, and graceful drain before `pool.end()`. Deterministic fallback text is used whenever `COMMENTARY_ENABLED=false` or the provider fails.

---

## Trade-offs & Scale Limits

| Decision | Benefit | Trade-off / Next Step |
| :--- | :--- | :--- |
| **Single backend instance + in-memory rate limiters & WS rooms** | Simple, low latency (verified **70 ms max across 50 clients, 0 gaps** on Render), zero extra infra. | Horizontal scaling requires **Redis pub/sub** for cross-instance fan-out, **Redis rate-limit counters**, and a **single-simulator leader lock**. *(Confirmed in practice when running local + Render against the same Neon DB caused alternating `seq` gaps because each server only broadcast its own writes.)* |
| **`COMMENTARY_ENABLED=false` on deployed Render** | Protects Groq's free **100 requests/day per model** limit so Chat moderation and Ask stay available for evaluation. | Deployed ball feed uses deterministic data-derived commentary instead of live LLM commentary until a higher-quota provider key is configured. |
| **Fixed verified-sentence grounding for `/ask`** | Eliminates hallucinated stats, swapped numbers, and invented player names. | Less conversational phrasing than free-form LLM answers. |
| **JWT in `sessionStorage` (tab-scoped)** | Survives page refresh while clearing on logout or tab close; reduces persistence compared to `localStorage`. | Still exposed to same-origin XSS compared to `HttpOnly` cookies (mitigated by React plain-text rendering and no `dangerouslySetInnerHTML`). |
| **`GET /api/matches` aggregates active-cycle balls** | Single source of truth reusing `computeScoreboard()` on both server and simulator. | Fine for T20 (~250 balls/cycle); at high read QPS, cache the latest snapshot in memory/Redis or store a materialized scoreboard row. |
| **What breaks first at 100,000 fans** | — | One Node process hits socket/memory/JSON-serialization/egress limits first, and reconnect storms hammer Neon history queries. Next steps: horizontally scaled WS nodes + Redis pub/sub, read replicas / CDN-cached snapshots, jittered reconnect backoff, and a dedicated simulator worker. |
