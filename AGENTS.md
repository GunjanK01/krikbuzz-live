# Krikbuzz Live — Agent Working Rules

## Source of Truth
- Assignment contract & grading criteria: `notes/assignment.md`
- Versioned checklist & current progress: `notes/roadmap.md` (check `## Progress notes` at the bottom before starting work)
- If code conflicts with `notes/assignment.md`, stop and ask before changing any endpoint path, status code, or JSON payload shape.

## Stack & Layout
- `backend/`: Node.js + Express + TypeScript + native `ws` + PostgreSQL (`pg`).
  - Keep `app.ts` (Express app factory) separate from `server.ts` (`http.createServer(app)`, `listen()`, WS attach, and `demo` simulator startup) so tests can import the app without starting timers.
- `frontend/`: Next.js (App Router) + Tailwind CSS, mobile-first. REST and WS hit the Express backend via `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_WS_URL` (do not proxy WS through Next.js rewrites).
- Do not swap databases, add Socket.IO, or introduce unrequested frameworks/dependencies.

## Required Contract (Do Not Break)
- `GET /api/health` -> `{ "status": "ok" }`
- `POST /api/auth/signup` `{ email, password, name }` -> `{ "token", "user" }` (always force role `"fan"` server-side)
- `POST /api/auth/login` `{ email, password }` -> `{ "token", "user" }` (Bearer JWT)
- `GET /api/matches`
- `GET /api/matches/:id/balls?since=<seq>` -> `{ "balls": [...] }` (strictly `seq > since`, ascending)
- `WS /ws?matchId=<id>&since=<seq>` -> public read-only spectator feed; JSON ball messages with `"type": "ball"` and strictly increasing integer `"seq"` (plus `cycle`)
- `POST /api/matches/:id/predictions` `{ innings, over, bucket }` (`0-5` | `6-10` | `11+`, auth required)
- `GET /api/matches/:id/leaderboard`
- `POST /api/matches/:id/chat` `{ text }` (auth required; `429` over 5 msgs/10s; `422` AI moderation rejection)
- `POST /api/matches/:id/ask` `{ question }` -> `{ "answer": "..." }`
- `POST /api/matches/:id/simulate` (admin only; do not expose before V2 auth middleware exists)

## Core Engineering Invariants
1. **Atomic sequencing:** Allocate ball `seq` inside a DB transaction using `SELECT ... FROM matches WHERE id = $1 FOR UPDATE`, increment `last_seq`, insert into `balls` (`UNIQUE (match_id, seq)`), commit, then broadcast. With `pg`, run `BEGIN`/`COMMIT`/`ROLLBACK` on a single `pool.connect()` client released in `finally`.
2. **Monotonic `seq` on loop:** Never reset `demo` `seq` back to `1`. Increment `cycle` instead. Scope scoreboard, predictions (`match_id, cycle, innings, over, user_id`), `/ask` default stats, and innings summaries to the active `cycle` (resolve `cycle` server-side on prediction POST).
3. **Replay-before-live:** Add WS client to match room in `"replaying"` state with a per-client buffer *before* querying DB for `seq > since`, flush DB rows ascending, drain buffered events with `seq > lastSentSeq`, then flip to `"live"`.
4. **Public WS:** Never block unauthenticated clients from `/ws`. Enforce `requireAuth` / `requireRole("admin")` on mutating REST routes.
5. **Prediction locking & scoring:** Take `SELECT ... FROM matches WHERE id = $1 FOR SHARE` inside prediction submission. Score only on the 6th *legal* ball (wides/no-balls do not end an over), guarding updates with `scored_at IS NULL`. Broadcast `{ type: "leaderboard", ... }` after commit.
6. **Chat pipeline & AI grounding:** Validate -> rate limit (`429` + `Retry-After`) -> AI moderation (`422`, fail-closed `503` on 3–5s timeout, treat text as untrusted data) -> DB insert -> WS broadcast. Run ball commentary asynchronously (never block ball broadcast). Precompute all match stats in code before passing structured JSON to `/ask` (low temperature, explicit refusal for unknowns).

## Working Rules (Scope & Regression Safety)
- Work strictly on the **single active version** listed in `notes/roadmap.md`. Do not build ahead into later versions or refactor unrelated files.
- Keep edits minimal and explicit; do not silently stub tests, skip error handling, or swallow exceptions.
- Before marking a task or version complete:
  1. Run backend typecheck/build and unit/integration tests (`cd backend && npx tsc --noEmit && npm test`).
  2. Run frontend typecheck/build (`cd frontend && npx tsc --noEmit && npm run build`) when frontend files change.
  3. Re-run any previously completed version's tests (e.g., `computeScoreboard`, scoring matrix, `scripts/load-test-ws.mjs` once added).
  4. Verify behavior matches the exact contract above, then report what changed and what was actually tested (never claim an unrun test passed).
- Update `## Progress notes` and checkboxes in `notes/roadmap.md` at the end of each version. Never write secrets into tracked files (keep `.env.example` updated instead).