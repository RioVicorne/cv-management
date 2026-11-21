-- ADR-306: passkey (WebAuthn) cho đăng nhập quản trị /admin — bảng RIÊNG của console,
-- mirror passkey_credentials của user (migration 0008) nhưng KHÔNG FK users: passkey
-- user không bao giờ xác thực được admin và ngược lại (cách ly ADR-047/300).
-- public_key = COSE key base64url; counter chống replay; name = nhãn thiết bị.
CREATE TABLE admin_passkeys (
  id TEXT PRIMARY KEY,
  public_key TEXT NOT NULL,
  counter INTEGER NOT NULL DEFAULT 0,
  transports TEXT,
  device_type TEXT NOT NULL DEFAULT 'singleDevice',
  backed_up INTEGER NOT NULL DEFAULT 0,
  name TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_used_at TEXT
);

-- Mở rộng CHECK action của admin_audit_logs (SQLite không sửa được CHECK): thêm
-- 'admin_passkey_enroll' / 'admin_passkey_remove' (ADR-306). Rebuild giữ nguyên
-- dữ liệu + chỉ mục cũ (pattern 0023/0025).
CREATE TABLE admin_audit_logs_new (
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('user_lock','user_unlock','user_revoke_sessions','admin_login','order_confirm','order_refund','job_repair','admin_passkey_enroll','admin_passkey_remove')),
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
