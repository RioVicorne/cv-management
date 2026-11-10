-- ADR-216 (audit run-2 F15): marker idempotent cho repair job remoteok + action
-- audit 'job_repair'. Trước đây repair SELECT toàn bộ không LIMIT, không đánh dấu
-- row đã sửa (chạy lại bóc thêm một lớp entity trên row double-escaped), và là
-- mutation admin duy nhất không ghi audit.

-- Marker trên từng row: repair chỉ xét row chưa đánh dấu; chạy lại bỏ qua hết
ALTER TABLE jobs ADD COLUMN text_repaired_at TEXT;

-- Mở rộng CHECK action của admin_audit_logs (SQLite không sửa được CHECK):
-- thêm 'job_repair'. Rebuild giữ nguyên dữ liệu + chỉ mục cũ (pattern 0023).
CREATE TABLE admin_audit_logs_new (
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('user_lock','user_unlock','user_revoke_sessions','admin_login','order_confirm','job_repair')),
  target_user_id TEXT,
  result TEXT NOT NULL CHECK (result IN ('ok','error')),
  reason TEXT,
  meta_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT INTO admin_audit_logs_new SELECT id, actor, action, target_user_id, result, reason, meta_json, created_at FROM admin_audit_logs;
DROP TABLE admin_audit_logs;
ALTER TABLE admin_audit_logs_new RENAME TO admin_audit_logs;
CREATE INDEX idx_admin_audit_time ON admin_audit_logs(created_at);
CREATE INDEX idx_admin_audit_target ON admin_audit_logs(target_user_id, created_at);
