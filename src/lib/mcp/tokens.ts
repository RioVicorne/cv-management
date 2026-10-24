// Token truy cập MCP (ADR-064) — PAT kiểu GitHub: token raw chỉ hiển thị ĐÚNG 1 lần
// khi tạo, D1 chỉ lưu SHA-256 hash (cùng pattern ADR-036 của session id). Scope tách
// bậc: mặc định chỉ đọc (jobs/matches/profile), match:run là scope ghi duy nhất.

import { randomHex, sha256Hex } from '@/lib/auth/codec';
import { parseStringArray } from '@/lib/json';

export const MCP_TOKEN_PREFIX = 'cvmpt_'; // nhận diện nhanh, không cho nhầm với session id
export const READ_SCOPES = ['jobs:read', 'matches:read', 'profile:read'] as const;
export const RUN_MATCH_SCOPE = 'match:run';
export const ALL_SCOPES: readonly string[] = [...READ_SCOPES, RUN_MATCH_SCOPE];

export interface McpTokenInfo {
  id: string;
  name: string;
  scopes: string[];
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

export interface AuthenticatedMcpToken {
  tokenId: string;
  userId: string;
  scopes: Set<string>;
}

/** Sinh token raw — 64 hex ký tự ngẫu nhiên sau prefix, đủ entropy chống brute-force. */
export function newMcpToken(): string {
  return MCP_TOKEN_PREFIX + randomHex(32);
}

export async function createMcpToken(
  db: D1Database,
  userId: string,
  name: string,
  scopes: readonly string[] = READ_SCOPES
): Promise<{ id: string; token: string }> {
  const id = crypto.randomUUID();
  const token = newMcpToken();
  await db
    .prepare('INSERT INTO mcp_tokens (id, user_id, name, token_hash, scopes_json) VALUES (?, ?, ?, ?, ?)')
    .bind(id, userId, name, await sha256Hex(token), JSON.stringify(scopes))
    .run();
  return { id, token };
}

export async function listMcpTokens(db: D1Database, userId: string): Promise<McpTokenInfo[]> {
  const { results } = await db
    .prepare(
      `SELECT id, name, scopes_json, created_at, last_used_at, revoked_at
       FROM mcp_tokens WHERE user_id = ? ORDER BY created_at DESC`
    )
    .bind(userId)
    .all<{ id: string; name: string; scopes_json: string; created_at: string; last_used_at: string | null; revoked_at: string | null }>();
  return results.map((row) => ({
    id: row.id,
    name: row.name,
    scopes: parseStringArray(row.scopes_json),
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
    revokedAt: row.revoked_at,
  }));
}

export async function countActiveMcpTokens(db: D1Database, userId: string): Promise<number> {
  const row = await db
    .prepare('SELECT COUNT(*) AS n FROM mcp_tokens WHERE user_id = ? AND revoked_at IS NULL')
    .bind(userId)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

/** Thu hồi (soft) — token chết ngay ở request kế tiếp, row giữ lại cho lịch sử. */
export async function revokeMcpToken(db: D1Database, userId: string, tokenId: string): Promise<boolean> {
  const result = await db
    .prepare(
      `UPDATE mcp_tokens SET revoked_at = datetime('now')
       WHERE id = ? AND user_id = ? AND revoked_at IS NULL`
    )
    .bind(tokenId, userId)
    .run();
  return (result.meta.changes ?? 0) > 0;
}

/**
 * Xác thực token raw từ header Authorization — tra theo hash (duy nhất), trả null
 * nếu sai định dạng/sai giá trị/đã thu hồi. Ghi last_used_at best-effort để user
 * thấy token nào đang thực sự được agent dùng.
 */
export async function authenticateMcpToken(
  db: D1Database,
  rawToken: string | null
): Promise<AuthenticatedMcpToken | null> {
  if (!rawToken || !rawToken.startsWith(MCP_TOKEN_PREFIX)) return null;
  const row = await db
    .prepare('SELECT id, user_id, scopes_json FROM mcp_tokens WHERE token_hash = ? AND revoked_at IS NULL')
    .bind(await sha256Hex(rawToken))
    .first<{ id: string; user_id: string; scopes_json: string }>();
  if (!row) return null;
  await db.prepare("UPDATE mcp_tokens SET last_used_at = datetime('now') WHERE id = ?").bind(row.id).run();
  return { tokenId: row.id, userId: row.user_id, scopes: new Set(parseStringArray(row.scopes_json)) };
}
