// OAuth 2.1 store cho Authorization Server đặt trên app origin (ADR-089) —
// DCR client (public, không client_secret), authorization code single-use
// TTL 60 giây kèm PKCE S256, refresh token TTL 30 ngày rotation bắt buộc.
// Toàn bộ secret chỉ lưu SHA-256 hash (pattern ADR-036/064); access token vẫn
// là PAT cvmpt_ trong bảng mcp_tokens — hạn 60 phút, client MCP tự refresh.

import { randomHex, sha256Hex, timingSafeEqualString, toBase64Url } from '@/lib/auth/codec';
import { parseStringArray } from '@/lib/json';
import { createMcpToken } from './tokens';

export const CODE_TTL_SECONDS = 60;
export const REFRESH_TTL_DAYS = 30;
export const ACCESS_TTL_MINUTES = 60;

export const OAUTH_CODE_PREFIX = 'cvmoc_';
export const REFRESH_TOKEN_PREFIX = 'cvmrt_';

const CODE_TTL_MS = CODE_TTL_SECONDS * 1000;
const REFRESH_TTL_MS = REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000;
const ACCESS_TTL_MS = ACCESS_TTL_MINUTES * 60 * 1000;

/** Cùng format với session.ts — so sánh được với datetime('now') của SQLite. */
function toIso(d: Date): string {
  return d.toISOString().replace('T', ' ').replace(/\.\d+Z$/, 'Z');
}

// ── Client (DCR RFC 7591) ───────────────────────────────────────────────────

export interface OAuthClientInfo {
  id: string;
  name: string;
  redirectUris: string[];
}

export async function createOAuthClient(db: D1Database, name: string, redirectUris: string[]): Promise<string> {
  const id = crypto.randomUUID();
  await db
    .prepare('INSERT INTO oauth_clients (id, name, redirect_uris_json) VALUES (?, ?, ?)')
    .bind(id, name, JSON.stringify(redirectUris))
    .run();
  return id;
}

export async function getOAuthClient(db: D1Database, id: string): Promise<OAuthClientInfo | null> {
  const row = await db
    .prepare('SELECT id, name, redirect_uris_json FROM oauth_clients WHERE id = ?')
    .bind(id)
    .first<{ id: string; name: string; redirect_uris_json: string }>();
  if (!row) return null;
  return { id: row.id, name: row.name, redirectUris: parseStringArray(row.redirect_uris_json) };
}

// ── Authorization code (single-use, TTL 60s) ────────────────────────────────

export async function createOAuthCode(
  db: D1Database,
  params: { clientId: string; userId: string; scopes: readonly string[]; redirectUri: string; codeChallenge: string }
): Promise<string> {
  const code = OAUTH_CODE_PREFIX + randomHex(32);
  await db
    .prepare(
      `INSERT INTO oauth_codes (id, code_hash, client_id, user_id, scopes_json, redirect_uri, code_challenge, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      crypto.randomUUID(),
      await sha256Hex(code),
      params.clientId,
      params.userId,
      JSON.stringify(params.scopes),
      params.redirectUri,
      params.codeChallenge,
      toIso(new Date(Date.now() + CODE_TTL_MS))
    )
    .run();
  return code;
}

export interface ConsumedOAuthCode {
  userId: string;
  scopes: string[];
  codeChallenge: string;
}

/**
 * Đổi code lấy quyền cấp token — tra hash, đối client + redirect_uri exact-match,
 * single-user bằng UPDATE có điều kiện (hai request đua nhau tiêu cùng code thì
 * chỉ một bên thắng).
 */
export async function consumeOAuthCode(
  db: D1Database,
  rawCode: string,
  clientId: string,
  redirectUri: string
): Promise<ConsumedOAuthCode | null> {
  const row = await db
    .prepare(
      `SELECT id, user_id, scopes_json, code_challenge FROM oauth_codes
       WHERE code_hash = ? AND client_id = ? AND redirect_uri = ? AND consumed_at IS NULL
         AND expires_at > datetime('now')`
    )
    .bind(await sha256Hex(rawCode), clientId, redirectUri)
    .first<{ id: string; user_id: string; scopes_json: string; code_challenge: string }>();
  if (!row) return null;
  const claim = await db
    .prepare(`UPDATE oauth_codes SET consumed_at = datetime('now') WHERE id = ? AND consumed_at IS NULL`)
    .bind(row.id)
    .run();
  if ((claim.meta.changes ?? 0) !== 1) return null;
  return { userId: row.user_id, scopes: parseStringArray(row.scopes_json), codeChallenge: row.code_challenge };
}

// ── PKCE (RFC 7636, method S256) ────────────────────────────────────────────

export async function pkceS256Challenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return toBase64Url(new Uint8Array(digest));
}

/** Verifier theo đúng bộ ký tự RFC 7636 (43–128 ký tự unreserved) rồi mới so challenge. */
export async function verifyPkce(verifier: string, challenge: string): Promise<boolean> {
  if (!/^[A-Za-z0-9\-._~]{43,128}$/.test(verifier)) return false;
  return timingSafeEqualString(await pkceS256Challenge(verifier), challenge);
}

// ── Cặp token: access (PAT 60 phút) + refresh (30 ngày) ─────────────────────

export interface IssuedOAuthTokens {
  accessToken: string;
  accessExpiresAt: string;
  refreshToken: string;
  refreshTokenId: string;
}

async function createRefreshTokenRow(
  db: D1Database,
  params: { clientId: string; userId: string; mcpTokenId: string }
): Promise<{ id: string; token: string }> {
  const id = crypto.randomUUID();
  const token = REFRESH_TOKEN_PREFIX + randomHex(32);
  await db
    .prepare(
      `INSERT INTO oauth_refresh_tokens (id, token_hash, client_id, user_id, mcp_token_id, expires_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .bind(id, await sha256Hex(token), params.clientId, params.userId, params.mcpTokenId, toIso(new Date(Date.now() + REFRESH_TTL_MS)))
    .run();
  return { id, token };
}

export async function issueOAuthTokens(
  db: D1Database,
  params: { clientId: string; userId: string; scopes: readonly string[]; clientName: string }
): Promise<IssuedOAuthTokens> {
  const accessExpiresAt = toIso(new Date(Date.now() + ACCESS_TTL_MS));
  const { id: mcpTokenId, token: accessToken } = await createMcpToken(db, params.userId, params.clientName, params.scopes, {
    expiresAt: accessExpiresAt,
    via: 'oauth',
    clientName: params.clientName,
  });
  const { id: refreshTokenId, token: refreshToken } = await createRefreshTokenRow(db, {
    clientId: params.clientId,
    userId: params.userId,
    mcpTokenId,
  });
  return { accessToken, accessExpiresAt, refreshToken, refreshTokenId };
}

/** Thu hồi toàn bộ refresh đang sống của cặp user+client — dùng khi dò replay. */
async function revokeRefreshChain(db: D1Database, userId: string, clientId: string): Promise<void> {
  await db
    .prepare(
      `UPDATE oauth_refresh_tokens SET revoked_at = datetime('now')
       WHERE user_id = ? AND client_id = ? AND revoked_at IS NULL`
    )
    .bind(userId, clientId)
    .run();
}

/**
 * Refresh grant — rotation bắt buộc (OAuth 2.1 public client): refresh cũ bị
 * thu hồi ngay khi đổi cặp mới. Dùng lại refresh đã rotate là dấu hiệu replay
 * → thu hồi TOÀN BỘ refresh đang sống của cặp user+client đó.
 */
export async function rotateRefreshToken(
  db: D1Database,
  rawRefreshToken: string,
  clientId: string
): Promise<IssuedOAuthTokens | null> {
  const tokenHash = await sha256Hex(rawRefreshToken);
  const row = await db
    .prepare(
      `SELECT rt.id, rt.user_id, rt.revoked_at, t.scopes_json, t.client_name
       FROM oauth_refresh_tokens rt JOIN mcp_tokens t ON t.id = rt.mcp_token_id
       WHERE rt.token_hash = ? AND rt.client_id = ?
         AND rt.expires_at > datetime('now')`
    )
    .bind(tokenHash, clientId)
    .first<{ id: string; user_id: string; revoked_at: string | null; scopes_json: string; client_name: string | null }>();
  if (!row) {
    // Không thấy row còn hạn — kiểm tra phải refresh đã bị revoke (replay) không,
    // đúng thì chết cả chuỗi thay vì chỉ im lặng.
    const replayed = await db
      .prepare('SELECT user_id FROM oauth_refresh_tokens WHERE token_hash = ? AND client_id = ? AND revoked_at IS NOT NULL')
      .bind(tokenHash, clientId)
      .first<{ user_id: string }>();
    if (replayed) await revokeRefreshChain(db, replayed.user_id, clientId);
    return null;
  }
  if (row.revoked_at) {
    // Row còn hạn nhưng đã bị revoke — đúng định nghĩa replay (đã rotate mà dùng lại).
    await revokeRefreshChain(db, row.user_id, clientId);
    return null;
  }
  const claim = await db
    .prepare(`UPDATE oauth_refresh_tokens SET revoked_at = datetime('now') WHERE id = ? AND revoked_at IS NULL`)
    .bind(row.id)
    .run();
  if ((claim.meta.changes ?? 0) !== 1) return null;

  const issued = await issueOAuthTokens(db, {
    clientId,
    userId: row.user_id,
    scopes: parseStringArray(row.scopes_json),
    clientName: row.client_name ?? 'MCP client',
  });
  await db.prepare('UPDATE oauth_refresh_tokens SET rotated_to_id = ? WHERE id = ?').bind(issued.refreshTokenId, row.id).run();
  return issued;
}
