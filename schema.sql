CREATE TABLE IF NOT EXISTS wipes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  starts_at INTEGER,
  player_count INTEGER NOT NULL DEFAULT 10 CHECK (player_count BETWEEN 1 AND 50),
  created_at INTEGER NOT NULL,
  t3_plots INTEGER NOT NULL DEFAULT 3
);
CREATE TABLE IF NOT EXISTS people (
  discord_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  is_member INTEGER NOT NULL DEFAULT 0,
  is_leader INTEGER NOT NULL DEFAULT 0,
  is_playing INTEGER NOT NULL DEFAULT 0,
  checked_at INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  discord_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
-- One-time codes that swap a finished Discord login for a token in the mobile app.
CREATE TABLE IF NOT EXISTS app_codes (
  code_hash TEXT PRIMARY KEY,
  challenge TEXT NOT NULL,
  discord_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
-- Changes the mobile app already sent, so a retry after a lost connection isn't counted twice.
CREATE TABLE IF NOT EXISTS app_requests (key TEXT PRIMARY KEY, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS assignments (
  wipe_id INTEGER NOT NULL,
  role TEXT NOT NULL,
  discord_id TEXT NOT NULL,
  PRIMARY KEY (wipe_id, role)
);
CREATE TABLE IF NOT EXISTS payments (
  wipe_id INTEGER NOT NULL,
  discord_id TEXT NOT NULL,
  goal INTEGER NOT NULL,
  role TEXT NOT NULL,
  amount INTEGER NOT NULL,
  marked_by TEXT NOT NULL,
  paid_at INTEGER NOT NULL,
  PRIMARY KEY (wipe_id, discord_id, goal, role)
);
CREATE TABLE IF NOT EXISTS goods (
  wipe_id INTEGER NOT NULL,
  discord_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  qty INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  quota_at INTEGER,
  PRIMARY KEY (wipe_id, discord_id, kind)
);
CREATE TABLE IF NOT EXISTS research (
  wipe_id INTEGER NOT NULL,
  item TEXT NOT NULL,
  done_by TEXT NOT NULL,
  done_at INTEGER NOT NULL,
  PRIMARY KEY (wipe_id, item)
);
CREATE TABLE IF NOT EXISTS activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  wipe_id INTEGER,
  actor TEXT NOT NULL,
  text TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS uids (
  message_id TEXT PRIMARY KEY,
  discord_id TEXT,
  uid TEXT,
  rob_name TEXT,
  status TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
