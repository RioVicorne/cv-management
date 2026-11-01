-- Migration 0019: Chiến lược phỏng vấn theo từng vòng (ADR-163).
-- Bảng interview_coach: cache playbook (pattern roadmaps — append-only,
-- latest-wins; TTL 7 ngày + so khớp input_hash nằm ở service src/lib/coach.ts
-- để JD/đối chiếu/profile đổi thì sinh lại). Mở CHECK llm_usage.task thêm
-- 'coach' — SQLite không ALTER CHECK được → rebuild tạo mới + copy + drop +
-- rename, tạo lại index (DROP TABLE tự drop index cũ).

CREATE TABLE interview_coach (
  id TEXT PRIMARY KEY,
  application_id TEXT NOT NULL REFERENCES job_applications(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  input_hash TEXT NOT NULL,
  content_json TEXT NOT NULL,
  llm_provider TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_interview_coach_app ON interview_coach(application_id, created_at DESC);

CREATE TABLE llm_usage_rebuilt (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  task TEXT NOT NULL CHECK (task IN ('match','extract','roadmap','plan','tailor','coach')),
  provider TEXT NOT NULL,
  model TEXT,
  tokens_in INTEGER,
  tokens_out INTEGER,
  estimated INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('ok','http_error','schema_error','fabrication','timeout','no_content')),
  cache_hit INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT INTO llm_usage_rebuilt (id, user_id, task, provider, model, tokens_in, tokens_out, estimated, status, cache_hit, duration_ms, created_at)
  SELECT id, user_id, task, provider, model, tokens_in, tokens_out, estimated, status, cache_hit, duration_ms, created_at FROM llm_usage;
DROP TABLE llm_usage;
ALTER TABLE llm_usage_rebuilt RENAME TO llm_usage;
CREATE INDEX idx_llm_usage_user_time ON llm_usage(user_id, created_at);
CREATE INDEX idx_llm_usage_task_time ON llm_usage(task, created_at);
CREATE INDEX idx_llm_usage_time ON llm_usage(created_at);
