# Krikbuzz Live

A mobile-first cricket match centre with a continuously simulated India vs Australia T20 match. Spectators can watch the score, leaderboard, and chat without an account. Fans can log in to predict over totals and post chat.

## Live Demo

- [Frontend on Vercel](https://krikbuzz-live-bay-sigma.vercel.app)
- [Backend on Render](https://krikbuzz-live-backend-d0u8.onrender.com)
- WebSocket endpoint `wss://krikbuzz-live-backend-d0u8.onrender.com/ws`
- [System Architecture & Trade-offs](./ARCHITECTURE.md)

## Verified Performance (Deployed 50-Client Load Test)

Recorded on **2026-12-27** from `backend/`:

```sh
node scripts/load-test-ws.mjs wss://krikbuzz-live-backend-d0u8.onrender.com/ws https://krikbuzz-live-backend-d0u8.onrender.com
```

> 50 clients, 10 reconnects, 420 live deliveries. Maximum latency 70 ms. No gaps or duplicates.

The run recorded **0 ordering errors** and met the **< 1000 ms** delivery target.

## Test Logins

- **Spectator (no login needed):** Scoreboard, ball feed, leaderboard, chat history, Ask the Match, and live WebSocket updates all work signed out.
- **Fan account:** Click **Sign in → Create an account** in the live UI (or `POST /api/auth/signup`) to create a fresh `fan` account immediately (password must be ≥ 8 characters).
- **Admin account:** No admin credentials are committed to this repository. Admin access is provisioned privately via `ADMIN_EMAIL` and `ADMIN_PASSWORD` using `npm run admin:seed` (locally) or `node dist/db/seedAdmin.js` (production). Public signup always forces `role: "fan"`.

## Feature Status

| Area | Status | Notes |
| :--- | :---: | :--- |
| **M1 · Auth and roles** | ✅ Complete | Signup/login with bcrypt (cost 12, 72-byte cap, 8-char signup min), `HS256` JWT, fresh Postgres role lookup, admin-only `/simulate`. |
| **M2 · Live feed & data model** | ✅ Complete | PostgreSQL `matches` + `balls`, `FOR UPDATE` transactional `seq`, monotonic `seq` across `cycle` rollovers, legal-ball overs/RR/wickets, 2.5s looping `demo` simulator. |
| **M3 · Realtime & replay** | ✅ Complete | Native `ws` fan-out, replay-before-live buffer, heartbeats, verified live (**50 clients, 10 reconnects, 70 ms max, 0 gaps/duplicates**). |
| **M4 · Predictions & leaderboard** | ✅ Complete | `FOR SHARE` lock, unique `(match, cycle, innings, over, user)`, locks on opening delivery (incl. wide/no-ball), 10/3/0 scoring on 6th legal ball, live WS refresh. |
| **M5 · Fan chat** | ✅ Complete | Persisted per-match history (spans cycles), synchronous 5/10s rate limit (`429` + `Retry-After`), fail-closed AI moderation (`422` / `503`). |
| **M6 · Grounded AI** | ✅ Complete* | Ask the Match uses active-cycle stats + `verifiedSentences` + numeric validation + fixed refusal. Commentary runs asynchronously post-broadcast with fallback (*production currently runs `COMMENTARY_ENABLED=false` to preserve Groq's 100 RPD free-tier quota for Chat moderation & Ask). |
| **M7 · Product quality** | ✅ Complete | Dark stadium mobile-first UI (360–390px + 2-column desktop), loading/empty/error states, keyboard focus, `sr-only` scores, `aria-live`, `sessionStorage` tab login, unit/integration/contract tests. |
| **G1 · Redis multi-instance WS** | ⏭ Not built | Documented in [ARCHITECTURE.md](./ARCHITECTURE.md#trade-offs--scale-limits) (single instance runs `demo`). |
| **G2 · AI innings summary** | ⏭ Not built | Optional good-to-have deferred. |
| **Bonus (Push / PWA / Voice)** | ⏭ Not built | Optional bonuses deferred. |

## AI Usage Log

This project was built incrementally across V1–V6 plus a UI polish pass with AI coding assistants (Codex for implementation drafts and Antigravity for read-only code reviews, debugging, and documentation):

- **Design & implementation:** Used Codex to implement versioned increments from `notes/roadmap.md` (`backend/` V1–V6 foundation, auth/WS, predictions, chat/moderation, grounded AI, contract tests, and `frontend/` dark-stadium UI redesign).
- **Review & debugging:** Performed read-only line-by-line code audits after every version covering SQL locking (`FOR UPDATE`/`FOR SHARE`), `seq` monotonicity, replay race conditions, CORS/proxy hardening, password/JWT security, and rate-limit behavior.
- **Real production issues caught & fixed manually:**
  1. Diagnosed **duplicate React keys** (`demo:29`) across sibling sidebar panels during UI polish and prefixed keys cleanly in `frontend/src/app/page.tsx`.
  2. Diagnosed **Groq 100 RPD `429` quota exhaustion** caused by 24/7 background commentary; switched `LLM_MODEL` to `openai/gpt-oss-120b` and set `COMMENTARY_ENABLED=false` on Render to protect Chat moderation and Ask.
  3. Diagnosed **live score freezes** caused by running a local backend and Render simultaneously against the same Neon `demo` row (alternating `seq` writes with no Redis pub/sub); stopped the duplicate local simulator.
  4. Added `sessionStorage` persistence via `useSyncExternalStore` so tab reloads preserve login without React hydration or lint errors.
- **Verification run:** 40 backend unit tests, compiled build, frontend `tsc --noEmit` + `eslint`, and the live deployed 50-client WebSocket load test (`70 ms` max latency, `0` gaps/duplicates).

## Architecture & Key Engineering Choices

- **Client and API.** Next.js on Vercel uses Express REST for snapshots and commands, and native WebSockets for public live updates. The backend runs as a persistent Node service.
- **Durable deliveries.** Neon PostgreSQL stores matches, balls, users, predictions, and chat. One transaction locks the match row, advances `seq`, writes the ball and any over scores, then commits before broadcasting. A new match cycle resets scores and keeps the sequence increasing.
- **Predictions and access.** Signup always creates a fan. JWT-protected requests check the current database role. Predictions take a shared match lock and close at the first delivery of the over. The sixth legal delivery awards 10, 3, or 0 points.
- **AI.** Chat is rate-limited before moderation and saved only on approval. Commentary runs after ball fan-out and falls back to a line derived from the delivery. Ask the Match works from precomputed active-cycle facts.

## Fresh Local Setup & Run Commands

1. Use Node 22.17+ in the Node 22 line, or Node 24. Run `npm ci` in both `backend/` and `frontend/`.
2. Copy the environment templates to local files and fill in values privately.

   ```sh
   cp -n backend/.env.example backend/.env
   cp -n frontend/.env.example frontend/.env.local
   ```

   Run these copy commands on a fresh checkout. Keep any existing local configuration and add only missing variables. In the backend, use the app branch's pooled `DATABASE_URL` and direct `DIRECT_URL` (or `DATABASE_URL_UNPOOLED`), with `sslmode=verify-full`. Set `TEST_DATABASE_URL` to a separate Neon branch. Set a strong random `JWT_SECRET`, the admin credentials, and the provider settings in the deployment table below. The browser uses the frontend at port 3000 and talks directly to the API at `http://localhost:4000` and WS at `ws://localhost:4000/ws`. Leave `TRUST_PROXY` empty locally.

3. From `backend/`, apply the schema, create or promote the demo admin, and run the backend.

   ```sh
   npm run db:setup
   npm run db:setup -- --test
   npm run admin:seed
   npm run dev
   ```

   Setup preserves existing data. Admin seeding updates the matching account's password and role. Keep the admin password private.

4. From `frontend/` in another terminal, run `npm run build` and `npm run dev`. Open `http://localhost:3000`. A browser refresh fetches the current score and keeps your login for the current tab via `sessionStorage` (cleared on logout or tab close).

## Deployment Guide

### Neon and the persistent backend

Use one always-on backend replica, with a separate Neon branch for integration tests. Render's free tier can spin down without inbound traffic, so choose an always-on plan for the submission. Railway users should keep the service running and expose its public domain. [Render service settings](https://render.com/docs/web-services) · [Render WebSockets](https://render.com/docs/websocket) · [Render idle limits](https://render.com/docs/free) · [Railway monorepo settings](https://docs.railway.com/deployments/monorepo)

| Setting | Render Node Web Service or Railway service |
| --- | --- |
| Repository root directory | `backend` |
| Node | `package.json` engines support Node 22 and 24. Use a current patch in either supported line. |
| Build command | `npm ci --include=dev && npm run build` |
| Pre-deploy command | `node dist/db/setup.js` |
| Start command | `node dist/index.js` |
| HTTP health check | `/api/health` |
| Public network | Publish one HTTPS host. The Node process binds to `0.0.0.0` on the host-provided `PORT`. |

The build copies `schema.sql` into `dist/db/`. The compiled migration, admin seed, and server use runtime dependencies, so `tsx` is only needed for the development commands. If your plan lacks a pre-deploy command, run `npm run build` followed by `node dist/db/setup.js` from a trusted machine configured for the app branch before deploying. [Render deploy commands](https://render.com/docs/deploys) · [Railway build and start commands](https://docs.railway.com/builds/build-and-start-commands) · [Railway pre-deploy commands](https://docs.railway.com/deployments/pre-deploy-command)

| Backend variable | Value or purpose |
| --- | --- |
| `DATABASE_URL` | Pooled Neon app-branch URL with `sslmode=verify-full`. |
| `DIRECT_URL` | Direct URL to the same branch for migrations. `DATABASE_URL_UNPOOLED` is also accepted. |
| `JWT_SECRET` | Strong random value. Keep it stable across deploys. |
| `CORS_ORIGIN` | Exact HTTPS frontend origin. Comma-separate additional allowed origins. |
| `TRUST_PROXY` | Optional. Set `1` only once you've verified one trusted forwarding hop and no shorter path to the service. |
| `LLM_BASE_URL` | OpenAI-compatible API base before `/chat/completions`, for example `https://api.groq.com/openai/v1`. |
| `LLM_API_KEY`, `LLM_MODEL` | Provider credentials and model. Required to demonstrate live moderation and Ask. |
| `COMMENTARY_ENABLED` | Optional. Set `false` for deterministic commentary only. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Needed only where you run the one-time seed. After migration, run `node dist/db/seedAdmin.js` from a runtime shell with those variables and the app `DATABASE_URL`. Local `npm run admin:seed` is equivalent. |

Keep `TEST_DATABASE_URL` in your test environment. When no valid Bearer token is supplied, Ask applies its in-memory limit by Express client IP. Verify the forwarding topology before enabling proxy trust. An overly broad setting or a shorter path can make the client IP spoofable. [Express proxy settings](https://expressjs.com/en/security/proxies/)

### Vercel frontend

Import the same repository. Set root directory to `frontend`, framework preset to **Next.js**, install command to `npm ci`, and build command to `npm run build`. Set the two public variables for Production before deploying. The URLs are embedded at build time, so redeploy after a change. Set the backend's `CORS_ORIGIN` to the deployed Vercel origin. [Vercel build configuration](https://vercel.com/docs/builds/configure-a-build) · [Vercel environment variables](https://vercel.com/docs/environment-variables)

```dotenv
NEXT_PUBLIC_API_URL=https://your-api.example.com
NEXT_PUBLIC_WS_URL=wss://your-api.example.com/ws
```

## API Summary

| Route | Behavior |
| --- | --- |
| `GET /api/health`, `GET /api/matches` | Public health and match snapshots. |
| `GET /api/matches/:id/balls?since=<seq>` | Public persisted history after the exclusive cursor. |
| `/ws?matchId=<id>&since=<seq>` | Public replay and live `ball` frames, plus `ready`, `leaderboard`, `chat`, and `commentary` events. Only ball frames advance the replay cursor. |
| `POST /api/auth/signup`, `POST /api/auth/login` | Return `{ token, user }`. Use a Bearer token for protected routes. |
| `POST /api/matches/:id/predictions`, `GET /api/matches/:id/predictions/me` | Authenticated predictions. The API uses zero-based over indices (0–19). |
| `GET /api/matches/:id/leaderboard` | Public active-cycle rankings by points, then name and user ID. |
| `GET /api/matches/:id/chat`, `POST /api/matches/:id/chat` | Public history and authenticated posting. Chat spans cycles. Rejection is `422`, limit is `429` with `Retry-After`, and moderation outages return `503`. |
| `POST /api/matches/:id/ask` | Public `{ question }` → `{ answer }`. Ten requests per minute per authenticated user or IP. Provider failure returns `503`. |
| `POST /api/matches/:id/simulate` | Admin only. Send `{}` for random delivery or supply `batRuns`, `extras`, and optional `extraType` and `dismissal`. |

## Demo Walkthrough Script

1. Open the deployed frontend in two tabs. In a signed-out tab, show the scoreboard, public chat history, and the WebSocket ball sequence. Take that tab offline for several balls and reconnect. Verify that missed deliveries appear in order.
2. Sign in as a fan and predict an open over. Show that its first delivery locks it, including a wide or no-ball. Let six legal balls complete the over and check personal points and the public leaderboard in both tabs.
3. Post ordinary chat and confirm each tab displays it once. Try a direct insult and confirm `422` with the draft retained. Submit six attempts within ten seconds under the same account, using multiple tabs if needed, and confirm `429` with a retry delay. Rejected attempts count toward the limit.
4. Sign in as the seeded admin and use **Simulate delivery**. Show the immediate ball, then its commentary. Confirm a fan account has no simulate control and its direct request gets `403`.
5. Ask for the current score and run rate, then ask for the top scorer. Compare the first answer to its match snapshot and show the refusal for the second. At 360–390 px, inspect overflow, tab focus, screen-reader scores, and loading, empty, and error states.

## Walkthrough Answers

**How does a reconnecting fan receive missed balls?** The client sends its last applied sequence as `since`. The hub subscribes that socket in replay mode before reading the database. It sends committed rows in order, drains newer buffered deliveries, deduplicates by sequence, and then marks the socket live. The browser resumes from its newest applied ball, including after a cycle change.

**How do you stop AI from inventing stats?** Ask reads all active-cycle deliveries in one database snapshot and computes stats in code. The model can choose verified statements from those stats. The server checks both the numeric tokens and the matched statements. Unsupported facts, such as player names and personal scores that the simulator does not record, get a fixed refusal.

**What breaks first at 100,000 fans?** Expect one Node process to hit socket, serialization, or network egress limits first. A reconnect surge also drives concurrent history queries and replay buffers. The per-match database lock serializes writes, but the simulator writes far less often than the server fans out. Measure connection counts, memory, send-buffer size, egress, event-loop lag, and database latency before changing that design.

## Verification and Submission

From `backend/`, run:

```sh
npx tsc --noEmit
npm test
npm run build
npm run db:setup -- --test
npm run test:integration
```

The test branch must be separate. The integration suite includes mocked AI, isolated test fixtures, and cleanup. From `frontend/`, run `npx tsc --noEmit`, `npm run lint`, and `npm run build`.

With the local backend running, use `node scripts/load-test-ws.mjs` from `backend/`. Re-run against the deployed service:

```sh
node scripts/load-test-ws.mjs wss://your-api.example.com/ws https://your-api.example.com
```

Use synchronized clocks to compare the client receive time to the server publish timestamp. Record the result in the roadmap after checking the deployed URL. The script opens 50 clients, reconnects 10, and requires under 1 second of live delivery latency with no gaps, duplicates, or ordering errors.

- [ ] Backend health, persisted history, and full public frontend URL work from a fresh browser.
- [ ] All integration suites pass on the dedicated test branch.
- [ ] Walk through M1–M7, including an admin simulation, mobile accessibility, real provider verdicts, and a reconnect.
- [x] Record the deployed 50-client result from 2026-12-27 in the roadmap.
- [ ] Submit the repository and deployed frontend URLs by the assignment deadline.
