-- ADR-089: OAuth 2.1 cho MCP — Authorization Server đặt trên app origin, worker
-- cv-match-mcp giữ vai trò resource server thuần (RFC 9728). Toàn bộ secret chỉ
-- lưu SHA-256 hash (pattern ADR-036/064) — không có JWT, access token vẫn là PAT
-- cvmpt_ trong bảng mcp_tokens (thêm hạn 60 phút cho token cấp qua OAuth).

-- Client đăng ký tự động (DCR RFC 7591) — public client, KHÔNG có client_secret
-- (client MCP (ChatGPT/Claude/Gemini CLI) không giữ được secret; bảo mật dựa trên
-- PKCE S256 + redirect_uri exact-match).
CREATE TABLE oauth_clients (
  id TEXT PRIMARY KEY,                -- client_id (UUID) cấp khi /api/oauth/register
  name TEXT NOT NULL,                 -- client_name hiển thị trang consent
  redirect_uris_json TEXT NOT NULL,   -- danh sách URI exact-match (https; http localhost/127.0.0.1 cho client dev)
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Authorization code: single-use TTL 60 giây, chỉ lưu hash (đổi token tại
-- /api/oauth/token kèm PKCE verifier; code dùng lại phải chết ngay).
CREATE TABLE oauth_codes (
  id TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL UNIQUE,
  client_id TEXT NOT NULL REFERENCES oauth_clients(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scopes_json TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,         -- URI đã validate exact-match lúc /authorize
  code_challenge TEXT NOT NULL,       -- PKCE S256 (base64url của sha256(verifier))
  expires_at TEXT NOT NULL,
  consumed_at TEXT
);
CREATE INDEX idx_oauth_codes_expiry ON oauth_codes(expires_at);

-- Refresh token: TTL 30 ngày, rotation bắt buộc mỗi lần đổi (OAuth 2.1 public
-- client); reuse refresh đã rotate → thu hồi cả chuỗi user+client (dò replay).
CREATE TABLE oauth_refresh_tokens (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  client_id TEXT NOT NULL REFERENCES oauth_clients(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mcp_token_id TEXT NOT NULL REFERENCES mcp_tokens(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  rotated_to_id TEXT,                 -- refresh kế tiếp trong chuỗi rotation
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_oauth_refresh_active ON oauth_refresh_tokens(user_id, client_id) WHERE revoked_at IS NULL;

-- Token MCP biết hạn + nguồn gốc: token OAuth hết hạn 60 phút (client tự refresh),
-- token thủ công ADR-064 giữ vô hạn (NULL) — hành vi cũ không đổi.
ALTER TABLE mcp_tokens ADD COLUMN expires_at TEXT;
ALTER TABLE mcp_tokens ADD COLUMN created_via TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE mcp_tokens ADD COLUMN client_name TEXT;
