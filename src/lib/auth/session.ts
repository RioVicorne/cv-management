// Session quản lý trong D1 (ADR-006): cookie httpOnly chỉ chứa session id ngẫu nhiên,
// lookup sang bảng sessions JOIN users. Không dùng Astro session API (xem AGENTS.md).

const SESSION_TTL_DAYS = 30;

export const SESSION_COOKIE = 'cvm_session';

export interface SessionUser {
  id: string;
  email: string;
  name: string | null;
  avatarUrl: string | null;
  /** false = user chưa điền form onboarding (ADR-015) — middleware ép về /onboarding. */
  onboarded: boolean;
}

function toIso(d: Date): string {
  return d.toISOString().replace('T', ' ').replace(/\.\d+Z$/, 'Z');
}

export function newSessionId(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function createSession(db: D1Database, userId: string): Promise<string> {
  const id = newSessionId();
  const expires = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);
  await db
    .prepare('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)')
    .bind(id, userId, toIso(expires))
    .run();
  return id;
}

export async function getSessionUser(db: D1Database, sessionId: string | undefined): Promise<SessionUser | null> {
  if (!sessionId) return null;
  const row = await db
    .prepare(
      `SELECT u.id, u.email, u.name, u.avatar_url, u.onboarded
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.id = ? AND s.expires_at > datetime('now')`
    )
    .bind(sessionId)
    .first<{ id: string; email: string; name: string | null; avatar_url: string | null; onboarded: number }>();
  if (!row) return null;
  return { id: row.id, email: row.email, name: row.name, avatarUrl: row.avatar_url, onboarded: !!row.onboarded };
}

export async function deleteSession(db: D1Database, sessionId: string | undefined): Promise<void> {
  if (!sessionId) return;
  await db.prepare('DELETE FROM sessions WHERE id = ?').bind(sessionId).run();
}

export function sessionCookieOptions(env: CloudflareEnv) {
  return {
    path: '/',
    httpOnly: true,
    // localhost chạy http nên không bật secure; staging/production luôn https
    secure: (env.ENVIRONMENT ?? 'local') !== 'local',
    sameSite: 'lax' as const,
    maxAge: SESSION_TTL_DAYS * 24 * 60 * 60,
  };
}

/** Helper cho API routes: trả user hoặc null — route tự return 401 nếu null. */
export function requireUser(locals: App.Locals): SessionUser | null {
  return locals.user ?? null;
}
