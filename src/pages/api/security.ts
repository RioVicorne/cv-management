import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiUnauthorized } from '@/lib/api';
import { requireUser, SESSION_COOKIE } from '@/lib/auth/session';
import { sha256Hex } from '@/lib/auth/codec';
import { listPasskeys } from '@/lib/auth/passkey';
import type { SecurityOverview } from '@/components/security/types';

// GET /api/security (ADR-115): dữ liệu cho panel Bảo mật bên trong modal Cài đặt
// (Passkey/Mật khẩu/Phiên). Chỉ đọc, xác thực session — cùng query với frontmatter
// /security, không đụng logic auth. GET không cần assertSameOrigin (ADR-037).
export const GET: APIRoute = async ({ locals, cookies }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  const env = getEnv(locals);

  const passkeys = await listPasskeys(env.DB, user.id);

  // ADR-034: chỉ tài khoản email có mật khẩu; Google/GitHub do nhà cung cấp quản lý.
  const passwordRow = await env.DB
    .prepare('SELECT password_hash IS NOT NULL AS has_password FROM users WHERE id = ?')
    .bind(user.id)
    .first<{ has_password: number }>();

  const identityRows = await env.DB
    .prepare('SELECT provider FROM auth_identities WHERE user_id = ? ORDER BY provider')
    .bind(user.id)
    .all<{ provider: string }>();

  // sessions chỉ lưu SHA-256 hash (ADR-036) — đánh dấu phiên hiện tại bằng cách
  // băm cookie rồi so với id dòng, như /security vẫn làm.
  const sessionRows = await env.DB
    .prepare(
      "SELECT id, created_at, expires_at FROM sessions WHERE user_id = ? AND expires_at > datetime('now') ORDER BY created_at DESC"
    )
    .bind(user.id)
    .all<{ id: string; created_at: string; expires_at: string }>();
  const cookieValue = cookies.get(SESSION_COOKIE)?.value;
  const currentSessionId = cookieValue ? await sha256Hex(cookieValue) : '';

  const body: SecurityOverview = {
    passkeys,
    hasPassword: !!passwordRow?.has_password,
    oauthProviders: identityRows.results.map((r) => r.provider),
    sessions: sessionRows.results.map((s) => ({
      id: s.id,
      createdAt: s.created_at,
      expiresAt: s.expires_at,
      current: s.id === currentSessionId,
    })),
  };
  return Response.json(body);
};
