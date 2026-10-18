-- Migration 0004: Google/GitHub/email identities, verified emails and auth tokens (ADR-016).
-- Keep users and its foreign-key children intact; rebuilding it would cascade-delete profiles/sessions.
CREATE TABLE auth_identities (
  provider TEXT NOT NULL,
  subject TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (provider, subject)
);
CREATE INDEX idx_auth_identities_user ON auth_identities(user_id);

INSERT INTO auth_identities (provider, subject, user_id)
SELECT 'google', google_sub, id FROM users;

ALTER TABLE users RENAME COLUMN google_sub TO primary_auth_key;
UPDATE users SET primary_auth_key = 'google:' || primary_auth_key;
ALTER TABLE users ADD COLUMN password_hash TEXT;

CREATE TABLE user_emails (
  email TEXT PRIMARY KEY COLLATE NOCASE,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  verified_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Backfill only unambiguous legacy emails. Existing Google users can verify/link theirs on next login.
INSERT INTO user_emails (email, user_id)
SELECT lower(u.email), u.id
FROM users u
WHERE (SELECT COUNT(*) FROM users other WHERE lower(other.email) = lower(u.email)) = 1;

CREATE TABLE auth_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL CHECK (purpose IN ('verify_email', 'reset_password')),
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_auth_tokens_user ON auth_tokens(user_id, purpose);

CREATE TABLE auth_rate_limits (
  bucket TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL,
  reset_at TEXT NOT NULL
);
