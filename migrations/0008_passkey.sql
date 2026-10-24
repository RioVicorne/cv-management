-- Passkey/WebAuthn (ADR-059): đăng nhập không mật khẩu + quản lý ở phần Bảo mật /wallet#bao-mat.
-- passkey_credentials: 1 dòng mỗi credential đã đăng ký (public key COSE base64url, counter
-- chống replay, transports/device_type/backed_up để hiển thị và debug).
-- passkey_challenges: challenge một lần, TTL 5 phút — 'register' gắn user_id của phiên
-- đang đăng nhập; 'auth' usernameless (user_id NULL) vì không biết ai bấm.
CREATE TABLE passkey_credentials (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  public_key TEXT NOT NULL,
  counter INTEGER NOT NULL DEFAULT 0,
  transports TEXT,
  device_type TEXT NOT NULL DEFAULT 'singleDevice',
  backed_up INTEGER NOT NULL DEFAULT 0,
  name TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_used_at TEXT
);
CREATE INDEX idx_passkey_credentials_user ON passkey_credentials(user_id);

CREATE TABLE passkey_challenges (
  challenge TEXT PRIMARY KEY,
  purpose TEXT NOT NULL,
  user_id TEXT,
  expires_at TEXT NOT NULL
);
