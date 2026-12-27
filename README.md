# Krikbuzz Live

Krikbuzz Live runs a simulated India vs Australia T20 match. Neon PostgreSQL stores every delivery. Spectators start from a REST snapshot and receive new or missed deliveries over a public WebSocket.

## Local setup

Use Node 22 and npm. Run `npm ci` in both `backend/` and `frontend/` if dependencies are missing or the lockfiles changed.

Configure your local files using the environment templates:

- `backend/.env` uses the pooled `DATABASE_URL` and a direct `DIRECT_URL` (or `DATABASE_URL_UNPOOLED`) for the same Neon app branch. Set a strong, randomly generated `JWT_SECRET`. `CORS_ORIGIN` defaults to `http://localhost:3000` and accepts comma-separated frontend origins.
- `frontend/.env.local` uses `NEXT_PUBLIC_API_URL=http://localhost:4000` and `NEXT_PUBLIC_WS_URL=ws://localhost:4000/ws`. The WebSocket value is the full endpoint. For an HTTPS frontend, use a `wss://` endpoint. These public values are set at build time for production builds.

From `backend/`:

```sh
npm run db:setup
npm run dev
```

Setup creates the tables and seeds the `demo` match if missing. Re-running it preserves existing deliveries and users. Run one backend process for the demo. The simulator attempts a delivery every 2.5 seconds and skips overlapping ticks if the database is slow.

From `frontend/`:

```sh
npm run build
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). A refresh starts a new browser session and reconnects from the latest persisted score.

## Admin account

Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` locally, then run `npm run admin:seed` from `backend/`. This creates the account or promotes the matching email and resets its password. Public signup always creates a fan. Log in as the admin to use the **Simulate delivery** control.

## API

- `GET /api/health` returns `{"status":"ok"}`.
- `GET /api/matches` returns `{ "matches": [...] }` with match sequence, active cycle, innings, and scores.
- `GET /api/matches/demo/balls?since=0` returns `{ "balls": [...] }` in ascending sequence order. The cursor is exclusive and defaults to zero.
- `POST /api/auth/signup` accepts `email`, `password`, and `name`. `POST /api/auth/login` accepts `email` and `password`. Both return `{ token, user }`. Supply the token in the HTTP `Authorization: Bearer` header.
- `POST /api/matches/:id/simulate` requires an admin. Omit the body or send `{}` for a random delivery. To specify a ball, send `batRuns`, `extras`, and optionally `extraType` and `dismissal`. Success returns HTTP 201 with `{ ball }`.
- `/ws?matchId=demo&since=<seq>` is public. The server replays every later delivery as a `type: "ball"` message and sends `type: "ready"` with the cursor after the catch-up phase. Live delivery continues in sequence. A higher `cycle` on the next ball starts a new scoreboard while `seq` keeps increasing.

- `POST /api/matches/:id/predictions` requires a Bearer token and accepts `{ innings, over, bucket }`. The API uses zero-based over indices (0–19). A successful submission returns `{ cycle, prediction }` with HTTP 201. The first delivery, including a wide or no-ball, locks the over.
- `GET /api/matches/:id/predictions/me` requires a Bearer token and returns `{ matchId, cycle, predictions }`.
- `GET /api/matches/:id/leaderboard` is public and returns `{ matchId, cycle, leaderboard }`. It ranks scored predictions by total points, then name and user ID. A live `type: "leaderboard"` frame prompts a refresh and carries no ball cursor.
- `GET /api/matches/:id/chat?limit=50` is public and returns `{ messages }` from oldest to newest. The maximum limit is 100.
- `POST /api/matches/:id/chat` requires a Bearer token and accepts `{ text }`. Accepted messages are stored, sent to live spectators in the same match as `type: "chat"` frames, and returned as `{ message }` with HTTP 201. Chat history spans cycles.

## Chat moderation

Set `LLM_BASE_URL` to an OpenAI-compatible API base such as `https://api.groq.com/openai/v1`, set `LLM_API_KEY` to your provider key, and set `LLM_MODEL` to your provider's model ID. The client appends `/chat/completions`. Missing settings and provider failures keep the scoreboard and history available and make posting return HTTP 503.

Chat allows five attempts per user in a sliding ten-second window, including moderation rejections and provider failures. This limiter is in memory per backend instance. V7 moves the state to Redis. Excess attempts return HTTP 429 with `Retry-After` in seconds. Moderation rejection returns HTTP 422.

## Commentary and Ask the match

Ball commentary is generated after each committed delivery is published. Set `COMMENTARY_ENABLED=false` to use only deterministic commentary. Commentary also falls back if the provider is unavailable, already handling another commentary request, or recently returned HTTP 429. Saved lines appear in ball history. A separate `type: "commentary"` event carries the delivery's match, cycle, and sequence so the browser can update the correct row.

`POST /api/matches/:id/ask` is public. It accepts `{ question }` and returns `{ answer }` using the active cycle's recorded stats. The model selects verified match facts and the server validates its response. The app refuses unsupported questions, including player-level stats such as top scorer, because individual players aren't tracked.

Questions are limited to ten per minute in a sliding window per signed-in user or per IP when the caller has no valid session. Configure Express `trust proxy` for the actual trusted proxy topology in V6 before relying on the public IP limit behind a reverse proxy. The existing `LLM_*` settings apply to Ask. If the provider is unavailable, Ask returns HTTP 503 and the live match continues.

## Verification

From `backend/`:

```sh
npm exec -- tsc --noEmit
npm test
npm run build
npm run db:setup -- --test
npm run test:integration
```

Set `TEST_DATABASE_URL` to a dedicated Neon test branch before running test setup or integration. The suites initialize the schema idempotently and clean up their uniquely named test matches and users. They cover V1 scoring and persistence, V2 authentication and replay, V3 prediction locking, scoring, and cycle isolation, V4 chat with mocked moderation, and V5 commentary and Ask with mocked model calls.

With the local backend running, run the 50-client fan-out and reconnect check from `backend/`:

```sh
node scripts/load-test-ws.mjs
```

To target another instance, pass the full WS endpoint as the first argument and optionally its HTTP API base as the second. The script measures live delivery from the server publish timestamp, so use synchronized clocks for remote measurements.

From `frontend/`:

```sh
npm exec -- tsc --noEmit
npm run lint
npm run build
```

For a browser smoke test, watch the public score advance, take the browser offline for a few deliveries, then reconnect and confirm the feed catches up. Sign up as a fan, then log in separately as the seeded admin to check access to the simulation control.
