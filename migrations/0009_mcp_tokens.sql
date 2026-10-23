-- ADR-061: token truy cập MCP cho worker resuforge-mcp (Phase 2, ADR-053 mục 4).
-- PAT kiểu GitHub: token raw chỉ hiển thị ĐÚNG 1 lần khi tạo, D1 chỉ lưu SHA-256
-- hash (pattern ADR-036 của session). Scope tách bậc, mặc định chỉ đọc;
-- match:run là scope ghi duy nhất (chạy LLM matching qua đúng service layer app).
CREATE TABLE mcp_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,     -- sha256 hex của token raw, không bao giờ lưu raw
  scopes_json TEXT NOT NULL DEFAULT '["jobs:read","matches:read","profile:read"]',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_used_at TEXT,
  revoked_at TEXT                      -- soft revoke: set là token chết ngay lập tức
);
CREATE INDEX idx_mcp_tokens_user ON mcp_tokens(user_id) WHERE revoked_at IS NULL;
