-- ADR-080: Hành trình ứng tuyển — dữ liệu cho 3 khối /dashboard:
-- Quyết định (todo) / Tiến độ (kanban) / Lịch (calendar).
--
-- board_columns: cột kanban do user tự định nghĩa (kiểu Trello). Seed 6 cột chuẩn
-- (Quan tâm → Đã lên lịch → Đã nộp → Phỏng vấn → Thư mời → Đã đóng) lazily ở
-- tầng service lần đầu user mở board — migration không seed vì không biết trước user.
--
-- job_applications: 1 row = 1 vị trí user đang theo dõi. UNIQUE(user_id, job_id);
-- dismissed_at IS NOT NULL = user đã "Bỏ qua" ở khối Quyết định (ẩn khỏi board +
-- todo, cho hoàn tác). Trạng thái nằm ở bảng riêng user-level, KHÔNG thêm cột vào
-- matches (matches là kết quả đối chiếu gắn profile, re-run ghi đè; quyết định
-- ứng tuyển là của user, độc lập profile).
--
-- application_events: sự kiện lịch (hạn nộp / phỏng vấn / follow-up / nhắc việc),
-- gắn application hoặc tự do (application_id NULL). starts_at là ISO local
-- "YYYY-MM-DDTHH:mm" từ input datetime-local — sort chuỗi ISO ra đúng thứ tự thời gian.

CREATE TABLE board_columns (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_board_columns_user ON board_columns(user_id, position);

CREATE TABLE job_applications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  column_id TEXT NOT NULL REFERENCES board_columns(id),
  position INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  dismissed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(user_id, job_id)
);

CREATE INDEX idx_job_applications_user ON job_applications(user_id, column_id, position);

CREATE TABLE application_events (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  application_id TEXT REFERENCES job_applications(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('deadline','interview','followup','reminder')),
  title TEXT NOT NULL,
  starts_at TEXT NOT NULL,
  notes TEXT,
  done INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_application_events_user_time ON application_events(user_id, starts_at);
