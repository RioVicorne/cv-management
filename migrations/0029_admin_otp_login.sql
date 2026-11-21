-- ADR-300: đăng nhập quản trị bằng email OTP (bỏ mật khẩu ADMIN_USERNAME/ADMIN_PASSWORD_HASH).
-- Bảng mã OTP RIÊNG của console /admin — tách hẳn auth_tokens của user (không FK users):
-- flow admin không bao giờ đụng bảng users, và user flow không bao giờ ghi vào đây.
-- Chỉ lưu hash keyed HMAC(AUTH_SECRET, 'admin-otp.v1:<email>:<code>') — mã thô chỉ
-- nằm trong email gửi tới ADMIN_EMAIL (secret allowlist 1 địa chỉ duy nhất).
CREATE TABLE admin_otp_tokens (
  token_hash TEXT PRIMARY KEY,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_admin_otp_tokens_expiry ON admin_otp_tokens(expires_at);
