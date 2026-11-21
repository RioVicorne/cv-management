// POST /api/admin/login/otp/verify (ADR-300) — bước 2: đối chiếu mã OTP quản trị.
// Đúng → cookie phiên quản trị cvm_admin (HMAC tách miền ADR-204, TTL 8h) + audit
// admin_login → 303 về /admin. Sai/hết hạn/replay → error=otp_invalid.

import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { assertSameOrigin, effectiveOrigin } from '@/lib/api';
import { normalizedAdminEmail, verifyAdminOtp } from '@/lib/auth/admin-otp';
import {
  ADMIN_SESSION_COOKIE,
  ADMIN_SESSION_TTL_MS,
  createAdminSession,
} from '@/lib/auth/admin-session';
import { writeAdminAudit } from '@/lib/admin/audit';

function loginRedirect(base: string, params: Record<string, string>): Response {
  const sp = new URLSearchParams(params);
  return Response.redirect(new URL(`/admin/login?${sp.toString()}`, base), 303);
}

export const POST: APIRoute = async ({ request, url, cookies, locals }) => {
  const base = effectiveOrigin(request, url);
  if (!assertSameOrigin(request, url)) {
    return loginRedirect(base, { error: 'origin' });
  }

  const env = getEnv(locals);
  const form = await request.formData();
  const email = normalizedAdminEmail(form.get('email'));
  const code = String(form.get('code') ?? '').trim();
  const nextRaw = String(form.get('next') ?? '/admin');
  const next = nextRaw.startsWith('/admin') && !nextRaw.startsWith('//') ? nextRaw : '/admin';

  const result = await verifyAdminOtp(env, request, email, code);
  if (result !== 'ok' || !env.AUTH_SECRET) {
    const error = result === 'rate_limited' ? 'rate' : 'otp_invalid';
    const params: Record<string, string> = { next, error };
    if (email) {
      params.step = 'otp';
      params.email = email;
    }
    return loginRedirect(base, params);
  }

  const token = await createAdminSession(env.AUTH_SECRET);
  if (!token) return loginRedirect(base, { next, error: 'otp_invalid' });
  cookies.set(ADMIN_SESSION_COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: true, // localhost được trình duyệt coi là trustworthy nên dev vẫn chạy
    maxAge: Math.floor(ADMIN_SESSION_TTL_MS / 1000),
  });
  // ADR-153/300: audit đăng nhập quản trị thành công — best-effort, không chặn login
  await writeAdminAudit(env.DB, {
    actor: email ?? 'admin',
    action: 'admin_login',
    result: 'ok',
    meta: { method: 'otp' },
  }).catch(() => {});
  return Response.redirect(new URL(next, base), 303);
};
