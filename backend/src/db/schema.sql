CREATE TABLE IF NOT EXISTS matches (
  id text PRIMARY KEY,
  home_team text NOT NULL,
  away_team text NOT NULL,
  last_seq integer NOT NULL DEFAULT 0 CHECK (last_seq >= 0),
  cycle integer NOT NULL DEFAULT 1 CHECK (cycle >= 1)
);

CREATE TABLE IF NOT EXISTS balls (
  match_id text NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  seq integer NOT NULL CHECK (seq > 0),
  cycle integer NOT NULL CHECK (cycle >= 1),
  innings integer NOT NULL CHECK (innings IN (1, 2)),
  over_number integer NOT NULL CHECK (over_number BETWEEN 0 AND 19),
  ball_number integer NOT NULL CHECK (ball_number BETWEEN 1 AND 6),
  bat_runs integer NOT NULL CHECK (bat_runs >= 0),
  extras integer NOT NULL CHECK (extras >= 0),
  extra_type text CHECK (extra_type IN ('wide', 'no_ball')),
  dismissal text CHECK (dismissal IN (
    'bowled', 'caught', 'lbw', 'stumped', 'hit_wicket', 'run_out',
    'obstructing_the_field', 'hit_the_ball_twice'
  )),
  commentary text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (match_id, seq),
  CHECK (extra_type IS NULL OR extras >= 1),
  CHECK (extra_type IS DISTINCT FROM 'wide' OR bat_runs = 0)
);

ALTER TABLE balls ADD COLUMN IF NOT EXISTS commentary text;

CREATE INDEX IF NOT EXISTS balls_match_cycle_seq ON balls (match_id, cycle, seq);

INSERT INTO matches (id, home_team, away_team)
VALUES ('demo', 'India', 'Australia')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY,
  email text NOT NULL UNIQUE CHECK (email = lower(btrim(email)) AND length(email) > 0),
  password_hash text NOT NULL,
  name text NOT NULL,
  role text NOT NULL DEFAULT 'fan' CHECK (role IN ('fan', 'admin')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS predictions (
  id uuid PRIMARY KEY,
  match_id text NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  cycle integer NOT NULL CHECK (cycle >= 1),
  innings integer NOT NULL CHECK (innings IN (1, 2)),
  over_number integer NOT NULL CHECK (over_number BETWEEN 0 AND 19),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  bucket text NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
  points integer NOT NULL DEFAULT 0 CHECK (points IN (0, 3, 10)),
  scored_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (match_id, cycle, innings, over_number, user_id)
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id uuid PRIMARY KEY,
  match_id text NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text text NOT NULL CHECK (char_length(text) BETWEEN 1 AND 280 AND text !~ '^[[:space:]]|[[:space:]]$'),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS chat_messages_match_recent ON chat_messages (match_id, created_at DESC, id DESC);
