// POST /api/admin/login (ADR-046) — form submit từ /admin/login (không JS):
// đối chiếu ADMIN_USERNAME/ADMIN_PASSWORD_HASH → đặt cookie phiên quản trị
// cvm_admin (HMAC AUTH_SECRET, TTL 8h) → 303 về trang quản trị.
// Giới hạn 5 lần sai / 15 phút / IP qua auth_rate_limits (như login user).

import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { assertSameOrigin, effectiveOrigin } from '@/lib/api';
import { allowAuthAttempt } from '@/lib/auth/rate-limit';
import {
  ADMIN_SESSION_COOKIE,
  ADMIN_SESSION_TTL_MS,
  createAdminSession,
  verifyAdminCredentials,
} from '@/lib/auth/admin-session';
import { writeAdminAudit } from '@/lib/admin/audit';

const LOGIN_RATE_LIMIT = 5;

function loginRedirect(base: string, params: Record<string, string>): Response {
  const sp = new URLSearchParams(params);
  return Response.redirect(new URL(`/admin/login?${sp.toString()}`, base), 303);
}

export const POST: APIRoute = async ({ request, url, cookies, locals }) => {
  // base dựng redirect theo origin hiệu dụng (ADR-123) — sau tunnel url là http://
  const base = effectiveOrigin(request, url);
  // CSRF: form luôn submit cùng origin; chặn cross-site login CSRF
  if (!assertSameOrigin(request, url)) {
    return loginRedirect(base, { error: 'origin' });
  }

  const env = getEnv(locals);
  const form = await request.formData();
  const username = String(form.get('username') ?? '').trim();
  const password = String(form.get('password') ?? '');
  const nextRaw = String(form.get('next') ?? '/admin');
  // Chỉ chấp nhận đích trong khu /admin — chống open redirect
  const next = nextRaw.startsWith('/admin') && !nextRaw.startsWith('//') ? nextRaw : '/admin';

  const allowed = await allowAuthAttempt(env.DB, 'admin-login', request, LOGIN_RATE_LIMIT);
  if (!allowed) {
    return loginRedirect(base, { error: 'rate', next });
  }

  const ok = username && password ? await verifyAdminCredentials(env, username, password) : false;
  if (!ok || !env.AUTH_SECRET) {
    return loginRedirect(base, { error: 'invalid', next });
  }

  const token = await createAdminSession(env.AUTH_SECRET);
  cookies.set(ADMIN_SESSION_COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: true, // localhost được trình duyệt coi là trustworthy nên dev vẫn chạy
    maxAge: Math.floor(ADMIN_SESSION_TTL_MS / 1000),
  });
  // ADR-153: audit đăng nhập quản trị thành công — best-effort, không chặn login
  await writeAdminAudit(env.DB, { actor: username, action: 'admin_login', result: 'ok' }).catch(() => {});
  return Response.redirect(new URL(next, base), 303);
};
