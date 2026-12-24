# Krikbuzz Live

Version 1 runs a simulated India vs Australia T20 match. The browser polls Express for the score and recent deliveries; Neon PostgreSQL stores every ball.

## Local setup

Use Node 22 and npm. Install dependencies with `npm ci` in both `backend/` and `frontend/` if needed.

In `backend/.env`, keep the existing pooled Neon `DATABASE_URL`. Set `DIRECT_URL` to the direct connection string for the same branch and database. An existing `DATABASE_URL_UNPOOLED` also works for setup. Use the Neon connection string with `sslmode=verify-full` to explicitly verify the server certificate and hostname. Keep credentials local. See the environment templates for variable names.

From the project root, initialize the database and start the backend:

```sh
cd backend
npm run db:setup
npm run dev
```

Setup creates the tables and seeds `demo` if it is missing. Re-running setup preserves existing deliveries. Use one backend process for the demo cadence. The simulator attempts a delivery every 2.5 seconds and skips overlapping ticks if the database is slow.

Open a second terminal in the project root and start the frontend:

```sh
cd frontend
npm run dev
```

Visit [http://localhost:3000](http://localhost:3000). The frontend defaults to the API at `http://localhost:4000`. Override it with `NEXT_PUBLIC_API_URL` in `frontend/.env.local` if needed.

## Version 1 API

- `GET /api/health` returns `{"status":"ok"}`.
- `GET /api/matches` returns `{ "matches": [...] }` with each match's sequence, active cycle, innings, and scores.
- `GET /api/matches/demo/balls?since=0` returns `{ "balls": [...] }` in ascending sequence order. The cursor is exclusive and defaults to zero.

A cycle starts over after both innings end, including a completed chase. The score resets to the new cycle and the delivery sequence continues from its previous value. A backend restart resumes from the stored match state. The UI displays the latest 30 deliveries in the active cycle.

## Verification

From `backend/`, run:

```sh
npm exec -- tsc --noEmit
npm test
npm run build
npm run test:integration
```

The integration suite requires `TEST_DATABASE_URL` for a separate Neon branch. It initializes the schema, writes a uniquely named test match, and removes that match afterward. It checks transaction rollback, concurrent sequence allocation, ordered REST history, and cycle rollover.

From `frontend/`, run:

```sh
npm exec -- tsc --noEmit
npm run lint
npm run build
```

For a manual smoke check, open the UI and watch it advance. Stop the backend and confirm the UI retains the last score and shows a retry control. Restart the backend and confirm the feed resumes with a higher sequence.
