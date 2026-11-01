-- Migration 0018: Admin console v2 (ADR-153).
-- users.status: khóa/mở khóa tài khoản — 'active' mặc định, 'locked' = mọi phiên
-- chết ngay (getSessionUser) + không đăng nhập lại được + PAT MCP chặn.
-- admin_audit_logs: audit log thao tác quản trị, ghi ở BACKEND trong API admin;
-- actor là username quản trị (ADR-046/047 — admin không phải user row, không FK);
-- target_user_id không FK để audit sống sót khi user bị xóa. KHÔNG ghi
-- secret/token/nội dung ví — chỉ action + result + reason (≤280 ký tự).

ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','locked'));
ALTER TABLE users ADD COLUMN locked_at TEXT;

CREATE TABLE admin_audit_logs (
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('user_lock','user_unlock','user_revoke_sessions','admin_login')),
  target_user_id TEXT,
  result TEXT NOT NULL CHECK (result IN ('ok','error')),
  reason TEXT,
  meta_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_admin_audit_time ON admin_audit_logs(created_at);
CREATE INDEX idx_admin_audit_target ON admin_audit_logs(target_user_id, created_at);
