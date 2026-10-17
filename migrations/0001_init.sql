-- Migration 0001: schema khởi tạo — users, sessions (ADR-006), profiles (F1),
-- jobs (F2), matches (F3), roadmaps (F4), tailored_cvs (F5), sync_runs (F2 ops).
-- ID: TEXT (crypto.randomUUID() sinh từ code).

-- 6.5 Google Auth & session
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  google_sub TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  name TEXT,
  avatar_url TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_sessions_user ON sessions(user_id);
CREATE INDEX idx_sessions_expires ON sessions(expires_at);

-- F1 CV Ingestion
CREATE TABLE profiles (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  file_key TEXT,             -- key R2 của file gốc (null nếu dán text)
  file_name TEXT,
  raw_text TEXT NOT NULL,
  structured_json TEXT NOT NULL, -- CVProfile theo zod schema
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_profiles_user ON profiles(user_id, created_at DESC);

-- F2 Job Ingestion — job chuẩn hóa từ mọi nguồn
CREATE TABLE jobs (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,          -- freelancer | vlance | remoteok | remotive | manual
  external_id TEXT NOT NULL,
  title TEXT NOT NULL,
  company TEXT,
  url TEXT NOT NULL,
  description TEXT NOT NULL,     -- rút gọn (giới hạn D1 ~1MB/row)
  skills_json TEXT NOT NULL DEFAULT '[]',
  budget_min REAL,
  budget_max REAL,
  currency TEXT,
  location TEXT,
  remote INTEGER NOT NULL DEFAULT 0,
  posted_at TEXT,
  fetched_at TEXT NOT NULL DEFAULT (datetime('now')),
  expired_at TEXT,
  UNIQUE(source, external_id)
);
CREATE INDEX idx_jobs_fetched ON jobs(fetched_at DESC);
CREATE INDEX idx_jobs_active ON jobs(expired_at, fetched_at DESC);

-- F3 Matching
CREATE TABLE matches (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  score INTEGER NOT NULL,        -- 0–100 do LLM chấm
  matched_skills_json TEXT NOT NULL DEFAULT '[]',
  missing_skills_json TEXT NOT NULL DEFAULT '[]',
  reasons TEXT NOT NULL DEFAULT '',
  llm_provider TEXT,             -- provider/tier nào phục vụ (ADR-007)
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(profile_id, job_id)
);
CREATE INDEX idx_matches_profile ON matches(profile_id, score DESC);

-- F4 Gap Analysis & Roadmap
CREATE TABLE roadmaps (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  plan_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_roadmaps_match ON roadmaps(match_id, created_at DESC);

-- F5 CV Tailoring & Export
CREATE TABLE tailored_cvs (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  content_json TEXT NOT NULL,
  template TEXT NOT NULL DEFAULT 'classic',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_tailored_profile ON tailored_cvs(profile_id, job_id, created_at DESC);

-- F2 ops: log mỗi lần sync một nguồn
CREATE TABLE sync_runs (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  status TEXT NOT NULL,          -- ok | error
  jobs_fetched INTEGER NOT NULL DEFAULT 0,
  jobs_new INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at TEXT
);
CREATE INDEX idx_sync_runs_started ON sync_runs(started_at DESC);
