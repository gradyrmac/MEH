-- Run once in the D1 database (Cloudflare dashboard, D1, Console). Safe to run again.
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  display TEXT NOT NULL,
  email TEXT UNIQUE,
  pass_salt TEXT NOT NULL,
  pass_hash TEXT NOT NULL,
  created INTEGER NOT NULL,
  save_json TEXT,
  saved_at INTEGER
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
CREATE TABLE IF NOT EXISTS friendships (
  user_lo INTEGER NOT NULL,
  user_hi INTEGER NOT NULL,
  status TEXT NOT NULL,
  requested_by INTEGER NOT NULL,
  created INTEGER NOT NULL,
  PRIMARY KEY (user_lo, user_hi),
  CHECK (user_lo < user_hi)
);
CREATE INDEX IF NOT EXISTS friendships_hi ON friendships(user_hi);
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL,
  from_id INTEGER,
  created INTEGER NOT NULL,
  read INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS notifications_user ON notifications(user_id, read);

-- Round fifteen (run once in D1): presence, referrals and tester role.
-- ALTER TABLE users ADD COLUMN last_seen INTEGER DEFAULT 0;
-- ALTER TABLE users ADD COLUMN referred_by INTEGER;
-- ALTER TABLE users ADD COLUMN role TEXT;
-- ALTER TABLE users ADD COLUMN public_json TEXT;  -- picture, level and published card that friends can see (added 2026-12-02)

-- Round sixteen (run once in D1): anonymous statistics records, see privacy.html and functions/api/event.js.
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created INTEGER NOT NULL,
  kind TEXT NOT NULL,
  user_id INTEGER,
  visitor TEXT,
  src TEXT,
  data TEXT
);
CREATE INDEX IF NOT EXISTS events_kind ON events(kind, created);

-- Round seventeen (run once in D1): 1v1 challenges between friends. Safe to run again. See functions/api/challenge.js.
-- A challenge is pending for a minute, then active until both runs are in (or a run is forfeited), then finished or void.
CREATE TABLE IF NOT EXISTS challenges (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  challenger_id INTEGER NOT NULL REFERENCES users(id),
  challenged_id INTEGER NOT NULL REFERENCES users(id),
  game TEXT NOT NULL,
  mode TEXT NOT NULL,
  config TEXT NOT NULL,
  seed INTEGER NOT NULL,
  status TEXT NOT NULL,
  created INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  responded INTEGER,
  start_at INTEGER,
  turn_user INTEGER,
  turn_expires INTEGER,
  c_started INTEGER,
  c_score REAL,
  c_stats TEXT,
  c_log TEXT,
  d_started INTEGER,
  d_score REAL,
  d_stats TEXT,
  d_log TEXT,
  forfeit TEXT,
  winner_id INTEGER,
  finished INTEGER,
  CHECK (challenger_id <> challenged_id)
);
CREATE INDEX IF NOT EXISTS challenges_challenger ON challenges (challenger_id, status);
CREATE INDEX IF NOT EXISTS challenges_challenged ON challenges (challenged_id, status);
CREATE INDEX IF NOT EXISTS challenges_winner ON challenges (status, winner_id);

-- Round eighteen (run once in D1): failed sign-ins and new accounts, for the attempt limits in functions/api/_lib.js.
-- Safe to run again. Rows older than a day are cleared as new ones come in.
CREATE TABLE IF NOT EXISTS attempts (key TEXT NOT NULL, created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS attempts_key ON attempts (key, created);
-- Referral counts on each sign-in look up users by who referred them. Needs the referred_by column above (run once in D1):
-- CREATE INDEX IF NOT EXISTS users_referred ON users (referred_by);
-- When the @username last changed (once every 14 days, see functions/api/name.js). Run once in D1:
-- ALTER TABLE users ADD COLUMN name_changed INTEGER;
-- When the player said who referred them (the Prelude launch event counts referrals before a deadline). Run once in D1:
-- ALTER TABLE users ADD COLUMN referred_at INTEGER;

-- Handy questions for the data (paste into the D1 console or ask Claude):
-- Top referrers: SELECT r.username, COUNT(*) AS referred FROM users u JOIN users r ON r.id = u.referred_by GROUP BY r.id ORDER BY referred DESC LIMIT 20;
-- Where visitors come from: SELECT src, COUNT(*) AS visits FROM events WHERE kind = 'visit' GROUP BY src ORDER BY visits DESC;
-- Ranked scores by difficulty: SELECT ROUND(json_extract(data, '$.difficulty'), 2) AS difficulty, COUNT(*) AS runs, ROUND(AVG(json_extract(data, '$.score')), 1) AS avg_score FROM events WHERE kind = 'run' AND json_extract(data, '$.ranked') = 1 GROUP BY difficulty;
-- Jumped and flagged runs: SELECT COUNT(*) FILTER (WHERE json_extract(data, '$.jumps') > 0) AS jumped, COUNT(*) FILTER (WHERE json_extract(data, '$.flagged') = 1) AS flagged FROM events WHERE kind = 'run';

-- Discord linking: the Discord id and name of a linked account (one Discord per MEH account).
-- Run once in D1:
-- ALTER TABLE users ADD COLUMN discord_id TEXT;
-- ALTER TABLE users ADD COLUMN discord_name TEXT;
-- CREATE UNIQUE INDEX IF NOT EXISTS users_discord ON users (discord_id) WHERE discord_id IS NOT NULL;
-- ALTER TABLE users ADD COLUMN discord_bonus INTEGER;   -- when this account got the one-time Discord Brots
-- Every Discord account that ever paid the bonus, so it can never pay again on any MEH account.
CREATE TABLE IF NOT EXISTS discord_rewarded (discord_id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, at INTEGER NOT NULL);

-- Day streaks: one row per player per local day they were active. The streak is counted from these (functions/api/streak.js).
CREATE TABLE IF NOT EXISTS streak_days (user_id INTEGER NOT NULL, day TEXT NOT NULL, PRIMARY KEY (user_id, day));

-- The live streak (24-hour rule): count, the local day and time of the last activity, and the longest ever.
CREATE TABLE IF NOT EXISTS streak_state (user_id INTEGER PRIMARY KEY, count INTEGER NOT NULL, last_day TEXT NOT NULL, last_at INTEGER NOT NULL, longest INTEGER NOT NULL DEFAULT 0);

-- Round 31: age group and agreement to the Terms (see js/legal.js). Only the age group is kept, never a birth date.
-- Run once in D1:
-- ALTER TABLE users ADD COLUMN age_band TEXT;        -- '13-17' or '18+'
-- ALTER TABLE users ADD COLUMN terms_version TEXT;   -- the Terms version agreed to (js/legal.js TERMS_VERSION)
-- ALTER TABLE users ADD COLUMN terms_at INTEGER;     -- when

-- Round 32: today's summed-Sonuscore growth, for the daily limit in functions/api/_guard.js.
-- ALTER TABLE users ADD COLUMN econ_day TEXT;
-- ALTER TABLE users ADD COLUMN econ_gain REAL;
