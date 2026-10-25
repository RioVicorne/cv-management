-- Lộ trình ứng tuyển: các bước hành trình ứng tuyển của một vị trí trên board
-- (AI sinh lần đầu theo JD + kết quả đối chiếu — user tick/thêm/sửa/xóa sau đó,
-- nên KHÔNG có TTL: một khi đã seed, steps là dữ liệu của user).
-- outcome chỉ set ở bước kết quả: 'offer' (đậu) / 'reject' (rớt) — kèm auto-move
-- thẻ sang cột "Thư mời"/"Đã đóng".
CREATE TABLE application_steps (
  id TEXT PRIMARY KEY,
  application_id TEXT NOT NULL REFERENCES job_applications(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  position INTEGER NOT NULL,
  focus TEXT,
  prep_json TEXT NOT NULL DEFAULT '[]',
  timeline_hint TEXT,
  state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'done', 'skipped')),
  done_at TEXT,
  outcome TEXT CHECK (outcome IN ('offer', 'reject')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_application_steps_app ON application_steps(application_id, position);
