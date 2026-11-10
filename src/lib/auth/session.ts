// Session quản lý trong D1 (ADR-006): cookie httpOnly chỉ chứa session id ngẫu nhiên,
// lookup sang bảng sessions JOIN users. Không dùng Astro session API (xem AGENTS.md).
// Từ ADR-036, D1 chỉ lưu SHA-256 hash của session id — giá trị raw trong cookie không
// bao giờ nằm ở DB, D1 bị lộ cũng không dùng được session nào. Mọi chỗ so session id
// với cột sessions.id phải đi qua hashSessionId.

import { randomHex, sha256Hex } from './codec';
import { FOLLOWUP_CREDITS_DEFAULT, MATCH_CREDITS_DEFAULT } from '@/lib/credits';

const SESSION_TTL_DAYS = 30;

export const SESSION_COOKIE = 'cvm_session';

export interface SessionUser {
  id: string;
  email: string;
  /** Tên hiển thị: users.name (OAuth/onboarding) — nếu trống, getSessionUser
   *  lấy fullName từ hồ sơ active của user (user Google cũ có thể chưa có name). */
  name: string | null;
  avatarUrl: string | null;
  /** false = user chưa điền form onboarding (ADR-015) — middleware ép về /onboarding. */
  onboarded: boolean;
  /** Số lượt AI tìm việc còn lại (ADR-189, migration 0021) — hiển thị trên UI. */
  matchCredits: number;
  /** Số việc (follow-up credit) còn lại (ADR-197, migration 0022) — hiển thị trên UI. */
  followupCredits: number;
}

function toIso(d: Date): string {
  return d.toISOString().replace('T', ' ').replace(/\.\d+Z$/, 'Z');
}

export function newSessionId(): string {
  return randomHex(32);
}

export async function createSession(db: D1Database, userId: string): Promise<string | null> {
  // ADR-153: từ chối tạo phiên cho tài khoản bị khóa — mọi call site xử lý null
  // bằng thông báo "tài khoản đã bị khóa" (đăng nhập bằng mọi cách đều bị chặn).
  const user = await db
    .prepare("SELECT status FROM users WHERE id = ? AND status = 'active'")
    .bind(userId)
    .first<{ status: string }>();
  if (!user) return null;
  const id = newSessionId();
  const expires = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);
  await db
    .prepare('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)')
    .bind(await sha256Hex(id), userId, toIso(expires))
    .run();
  return id;
}

export async function getSessionUser(db: D1Database, sessionId: string | undefined): Promise<SessionUser | null> {
  if (!sessionId) return null;
  // ADR-153: user bị khóa coi như không có phiên hợp lệ — mọi phiên hiện có
  // chết ngay tại request kế tiếp, phủ toàn bộ trang + API xác thực session.
  const row = await db
    .prepare(
      `SELECT u.id, u.email, u.name, u.avatar_url, u.onboarded, u.match_credits, u.followup_credits,
              json_extract(p.structured_json, '$.fullName') AS profile_name
       FROM sessions s
       JOIN users u ON u.id = s.user_id AND u.status = 'active'
       LEFT JOIN profiles p ON p.id = u.active_profile_id
       WHERE s.id = ? AND s.expires_at > datetime('now')`
    )
    .bind(await sha256Hex(sessionId))
    .first<{ id: string; email: string; name: string | null; avatar_url: string | null; onboarded: number; match_credits: number | null; followup_credits: number | null; profile_name: string | null }>();
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    name: row.name?.trim() || row.profile_name?.trim() || null,
    avatarUrl: row.avatar_url,
    onboarded: !!row.onboarded,
    matchCredits: row.match_credits ?? MATCH_CREDITS_DEFAULT,
    followupCredits: row.followup_credits ?? FOLLOWUP_CREDITS_DEFAULT,
  };
}

export async function deleteSession(db: D1Database, sessionId: string | undefined): Promise<void> {
  if (!sessionId) return;
  await db.prepare('DELETE FROM sessions WHERE id = ?').bind(await sha256Hex(sessionId)).run();
}

/** Statement xóa mọi session khác của user, GIỮ session raw id truyền vào (ADR-034:
 *  đổi mật khẩu giữ phiên hiện tại). Dùng trong db.batch để atom với thay đổi khác. */
export async function deleteOtherSessionsStmt(
  db: D1Database,
  userId: string,
  keepRawSessionId: string | undefined
): Promise<D1PreparedStatement> {
  return db
    .prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?')
    .bind(userId, await sha256Hex(keepRawSessionId ?? ''));
}

/**
 * Statements thu hồi toàn bộ credential lập trình (MCP PAT + OAuth refresh chain)
 * của user — F04 (audit run-2): đổi/reset mật khẩu và admin revoke-sessions phải
 *_invalid được cả lớp token này, không chỉ sessions (PAT thủ công không bao giờ
 * hết hạn; refresh chain tự gia hạn 30 ngày mỗi lần dùng). Trả mảng để spread
 * vào db.batch của sự kiện gọi.
 */
export function revokeProgrammaticTokensStmts(db: D1Database, userId: string): D1PreparedStatement[] {
  return [
    db.prepare("UPDATE mcp_tokens SET revoked_at = datetime('now') WHERE user_id = ? AND revoked_at IS NULL").bind(userId),
    db.prepare("UPDATE oauth_refresh_tokens SET revoked_at = datetime('now') WHERE user_id = ? AND revoked_at IS NULL").bind(userId),
  ];
}

export function sessionCookieOptions(env: CloudflareEnv) {
  return {
    path: '/',
    httpOnly: true,
    // secure chỉ khi build thật + môi trường https. Không thể dựa ENVIRONMENT
    // một mình: npm run dev chạy platformProxy env staging → ENVIRONMENT='staging'
    // làm cookie Secure trong khi dev là http thường (localhost lẫn tunnel
    // cloudflared ADR-123) — browser TỪ CHỐI cookie Secure trên http ngoài
    // localhost → đăng nhập xong mất phiên, vòng lặp redirect /login.
    secure: !import.meta.env.DEV && (env.ENVIRONMENT ?? 'local') !== 'local',
    sameSite: 'lax' as const,
    maxAge: SESSION_TTL_DAYS * 24 * 60 * 60,
  };
}

/** Helper cho API routes: trả user hoặc null — route tự return 401 nếu null. */
export function requireUser(locals: App.Locals): SessionUser | null {
  return locals.user ?? null;
}
