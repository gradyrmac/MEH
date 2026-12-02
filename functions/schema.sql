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
