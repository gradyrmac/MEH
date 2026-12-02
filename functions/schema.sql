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

-- Handy questions for the data (paste into the D1 console or ask Claude):
-- Top referrers: SELECT r.username, COUNT(*) AS referred FROM users u JOIN users r ON r.id = u.referred_by GROUP BY r.id ORDER BY referred DESC LIMIT 20;
-- Where visitors come from: SELECT src, COUNT(*) AS visits FROM events WHERE kind = 'visit' GROUP BY src ORDER BY visits DESC;
-- Scores by setting: SELECT json_extract(data, '$.hard') AS hard_settings, COUNT(*) AS runs, ROUND(AVG(json_extract(data, '$.score')), 1) AS avg_score FROM events WHERE kind = 'run' GROUP BY hard_settings;
-- Jumped and flagged runs: SELECT COUNT(*) FILTER (WHERE json_extract(data, '$.jumps') > 0) AS jumped, COUNT(*) FILTER (WHERE json_extract(data, '$.flagged') = 1) AS flagged FROM events WHERE kind = 'run';
