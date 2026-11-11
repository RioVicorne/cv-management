// Token truy cập MCP (ADR-064) — PAT kiểu GitHub: token raw chỉ hiển thị ĐÚNG 1 lần
// khi tạo, D1 chỉ lưu SHA-256 hash (cùng pattern ADR-036 của session id). Scope tách
// bậc: mặc định chỉ đọc (jobs/matches/profile), scope ghi opt-in từng cái một
// (match:run ADR-064, wallet:write ADR-099).
// ADR-089: thêm expires_at/created_via/client_name — token cấp qua OAuth hết hạn
// 60 phút (client tự refresh); token thủ công giữ vô hạn như cũ.

import { randomHex, sha256Hex } from '@/lib/auth/codec';
import { parseStringArray } from '@/lib/json';

export const MCP_TOKEN_PREFIX = 'cvmpt_'; // nhận diện nhanh, không cho nhầm với session id
export const READ_SCOPES = ['jobs:read', 'matches:read', 'profile:read'] as const;
export const RUN_MATCH_SCOPE = 'match:run';
export const WALLET_WRITE_SCOPE = 'wallet:write';
export const ALL_SCOPES: readonly string[] = [...READ_SCOPES, WALLET_WRITE_SCOPE, RUN_MATCH_SCOPE];

export interface McpTokenInfo {
  id: string;
  name: string;
  scopes: string[];
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  /** manual = tạo tay ở /mcp (ADR-064); oauth = cấp qua consent (ADR-089). */
  via: 'manual' | 'oauth';
  clientName: string | null;
  expiresAt: string | null;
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

export interface CreateMcpTokenOptions {
  /** ISO — token OAuth TTL 60 phút (ADR-089); bỏ trống = vô hạn (PAT thủ công). */
  expiresAt?: string;
  via?: 'manual' | 'oauth';
  clientName?: string;
}

export async function createMcpToken(
  db: D1Database,
  userId: string,
  name: string,
  scopes: readonly string[] = READ_SCOPES,
  options: CreateMcpTokenOptions = {}
): Promise<{ id: string; token: string }> {
  const id = crypto.randomUUID();
  const token = newMcpToken();
  await db
    .prepare(
      'INSERT INTO mcp_tokens (id, user_id, name, token_hash, scopes_json, expires_at, created_via, client_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    )
    .bind(
      id,
      userId,
      name,
      await sha256Hex(token),
      JSON.stringify(scopes),
      options.expiresAt ?? null,
      options.via ?? 'manual',
      options.clientName ?? null
    )
    .run();
  return { id, token };
}

export async function listMcpTokens(db: D1Database, userId: string): Promise<McpTokenInfo[]> {
  const { results } = await db
    .prepare(
      `SELECT id, name, scopes_json, created_at, last_used_at, revoked_at, created_via, client_name, expires_at
       FROM mcp_tokens WHERE user_id = ? ORDER BY created_at DESC`
    )
    .bind(userId)
    .all<{
      id: string;
      name: string;
      scopes_json: string;
      created_at: string;
      last_used_at: string | null;
      revoked_at: string | null;
      created_via: 'manual' | 'oauth';
      client_name: string | null;
      expires_at: string | null;
    }>();
  return results.map((row) => ({
    id: row.id,
    name: row.name,
    scopes: parseStringArray(row.scopes_json),
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
    revokedAt: row.revoked_at,
    via: row.created_via,
    clientName: row.client_name,
    expiresAt: row.expires_at,
  }));
}

export async function countActiveMcpTokens(db: D1Database, userId: string): Promise<number> {
  // ADR-089: token OAuth hết hạn không còn chiếm chỗ — nếu không, mỗi lần refresh
  // (mỗi giờ/client) lại đẻ row mới và lấp đầy cap 10token.
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS n FROM mcp_tokens
       WHERE user_id = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > datetime('now'))`
    )
    .bind(userId)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

/**
 * Thu hồi (soft) — token chết ngay ở request kế tiếp, row giữ lại cho lịch sử.
 * ADR-089: batch nguyên tố với việc thu hồi toàn bộ refresh token của token OAuth.
 */
export async function revokeMcpToken(db: D1Database, userId: string, tokenId: string): Promise<boolean> {
  const results = await db.batch([
    db
      .prepare(`UPDATE mcp_tokens SET revoked_at = datetime('now') WHERE id = ? AND user_id = ? AND revoked_at IS NULL`)
      .bind(tokenId, userId),
    db
      .prepare(`UPDATE oauth_refresh_tokens SET revoked_at = datetime('now') WHERE mcp_token_id = ? AND revoked_at IS NULL`)
      .bind(tokenId),
  ]);
  return ((results[0] as { meta: { changes?: number } }).meta.changes ?? 0) > 0;
}

/**
 * Xóa hẳn (hard delete) MỘT token ĐÃ CHẾT — chỉ nhận token hết hạn hoặc đã thu
 * hồi; token còn hiệu lực phải thu hồi trước (ADR-219). Refresh token của token
 * OAuth tự mất theo FK ON DELETE CASCADE (ADR-089).
 */
export async function deleteMcpToken(db: D1Database, userId: string, tokenId: string): Promise<boolean> {
  const res = await db
    .prepare(
      `DELETE FROM mcp_tokens
       WHERE id = ? AND user_id = ?
         AND (revoked_at IS NOT NULL OR (expires_at IS NOT NULL AND expires_at <= datetime('now')))`
    )
    .bind(tokenId, userId)
    .run();
  return (res.meta.changes ?? 0) > 0;
}

/**
 * Dọn hàng loạt mọi token ĐÃ HẾT HẠN của user (ADR-219) — không đụng token đã
 * thu hồi còn ghi lịch sử (xóa vĩnh viễn loại đó phải chọn tay từng hàng).
 */
export async function deleteExpiredMcpTokens(db: D1Database, userId: string): Promise<number> {
  const res = await db
    .prepare(
      `DELETE FROM mcp_tokens
       WHERE user_id = ? AND expires_at IS NOT NULL AND expires_at <= datetime('now')`
    )
    .bind(userId)
    .run();
  return res.meta.changes ?? 0;
}

/**
 * Xác thực token raw từ header Authorization — tra theo hash (duy nhất), trả null
 * nếu sai định dạng/sai giá trị/đã thu hồi. Ghi last_used_at best-effort để user
 * thấy token nào đang thực sự được agent dùng. ADR-153: token của user bị khóa
 * (users.status = 'locked') cũng bị chặn — khóa tài khoản cắt cả đường PAT.
 */
export async function authenticateMcpToken(
  db: D1Database,
  rawToken: string | null
): Promise<AuthenticatedMcpToken | null> {
  if (!rawToken || !rawToken.startsWith(MCP_TOKEN_PREFIX)) return null;
  const row = await db
    .prepare(
      `SELECT t.id, t.user_id, t.scopes_json FROM mcp_tokens t
       JOIN users u ON u.id = t.user_id AND u.status = 'active'
       WHERE t.token_hash = ? AND t.revoked_at IS NULL AND (t.expires_at IS NULL OR t.expires_at > datetime('now'))`
    )
    .bind(await sha256Hex(rawToken))
    .first<{ id: string; user_id: string; scopes_json: string }>();
  if (!row) return null;
  await db.prepare("UPDATE mcp_tokens SET last_used_at = datetime('now') WHERE id = ?").bind(row.id).run();
  return { tokenId: row.id, userId: row.user_id, scopes: new Set(parseStringArray(row.scopes_json)) };
}
