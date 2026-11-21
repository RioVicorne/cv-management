-- Migration 0031: llm_jobs — ghi lại QUÁ TRÌNH SINH AI đang chạy (ADR-308).
-- Vấn đề: tiêu credit trước LLM (ADR-285) nhưng trạng thái "đang tạo" chỉ nằm
-- trong React state — client tải lại trang giữa chừng thì mất dấu lần sinh,
-- bấm lại trừ tiếp; exception ngoài LlmError rơi khỏi nhánh hoàn credit.
-- Giải pháp: mỗi lần sinh mới = 1 dòng running kèm tim đập (heartbeat_at,
-- server cập nhật 5s/lần trong lúc chờ LLM) — job mà tim ngưng >20s coi là
-- chết → chốt failed + hoàn credit đúng một lần (refunded_at đóng dấu).
-- Bảng theo task (coach trước; plan/tailor/roadmap/rescore chuyển sau cùng
-- cơ chế) nên khóa theo (application_id, task).

CREATE TABLE llm_jobs (
  id TEXT PRIMARY KEY,
  application_id TEXT NOT NULL REFERENCES job_applications(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  task TEXT NOT NULL CHECK (task IN ('coach')),
  status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running','done','failed')),
  input_hash TEXT,                        -- coachInputHash của lần sinh (đối chiếu interview_coach)
  credit_tx_id TEXT,                      -- id dòng debit credit_transactions — NULL khi chưa kịp/không đủ credit
  refunded_at TEXT,                       -- đã hoàn credit cho job thất bại (chống hoàn 2 lần, ADR-308)
  result_id TEXT,                         -- interview_coach.id của kết quả khi done
  error TEXT,                             -- mã lỗi khi failed: llm_failed / credits_exhausted / abandoned / internal_error / application_deleted
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  heartbeat_at TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at TEXT
);
CREATE INDEX idx_llm_jobs_app_task ON llm_jobs(application_id, task, started_at DESC);
