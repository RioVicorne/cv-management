-- Migration 0022: Follow-up credit "việc" + vé theo từng việc (ADR-197, pricing.md P1 §2).
-- Mỗi account được FOLLOWUP_CREDITS_DEFAULT (= 3) việc miễn phí; user trừ 1 credit
-- khi LẦN ĐẦU bật "Tạo CV tối ưu" cho 1 việc → sinh 1 vé followup_tickets gắn
-- (user_id, job_id), hiệu lực 30 ngày, trọn bộ 5 hạng mục (tailor/roadmap/plan/
-- coach/rescore), mỗi hạng mục sinh mới tối đa 3 lần (1 gốc + 2 tạo lại).
-- Việc bị gỡ-đăng lại giữ nguyên jobs.id (ingest upsert ON CONFLICT(source,
-- external_id)) nên UNIQUE(user_id, job_id) tự đúng chính sách "việc y hệt
-- trong 30 ngày không xé vé mới".

ALTER TABLE users ADD COLUMN followup_credits INTEGER NOT NULL DEFAULT 3;

CREATE TABLE followup_tickets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  job_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL DEFAULT (datetime('now', '+30 days')),
  gen_tailor INTEGER NOT NULL DEFAULT 0,
  gen_roadmap INTEGER NOT NULL DEFAULT 0,
  gen_plan INTEGER NOT NULL DEFAULT 0,
  gen_coach INTEGER NOT NULL DEFAULT 0,
  gen_rescore INTEGER NOT NULL DEFAULT 0,
  UNIQUE(user_id, job_id)
);

CREATE INDEX idx_followup_tickets_user ON followup_tickets(user_id, expires_at);
