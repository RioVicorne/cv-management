// POST /api/admin/login/otp/request (ADR-300) — bước 1 form 2 bước không JS:
// nhận email → nếu khớp secret ADMIN_EMAIL thì gửi mã OTP (bảng admin_otp_tokens,
// tách khỏi users). LUÔN redirect về bước nhập mã kể cả email không khớp —
// không lộ email nào là email quản trị (anti-enumeration).

import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { assertSameOrigin, effectiveOrigin } from '@/lib/api';
import { normalizedAdminEmail, requestAdminOtp } from '@/lib/auth/admin-otp';

function loginRedirect(base: string, params: Record<string, string>): Response {
  const sp = new URLSearchParams(params);
  return Response.redirect(new URL(`/admin/login?${sp.toString()}`, base), 303);
}

export const POST: APIRoute = async ({ request, url, locals }) => {
  // base dựng redirect theo origin hiệu dụng (ADR-123) — sau tunnel url là http://
  const base = effectiveOrigin(request, url);
  if (!assertSameOrigin(request, url)) {
    return loginRedirect(base, { error: 'origin' });
  }

  const env = getEnv(locals);
  const form = await request.formData();
  const email = normalizedAdminEmail(form.get('email'));
  const nextRaw = String(form.get('next') ?? '/admin');
  // Chỉ chấp nhận đích trong khu /admin — chống open redirect
  const next = nextRaw.startsWith('/admin') && !nextRaw.startsWith('//') ? nextRaw : '/admin';

  if (!email) {
    // Sai hình dạng email — quay bước 1 (không tiết lộ gì về ADMIN_EMAIL)
    return loginRedirect(base, { error: 'invalid_email', next });
  }

  const result = await requestAdminOtp(env, request, email);
  switch (result) {
    case 'sent':
    case 'wrong_email':
      // Giống hệt nhau từ ngoài nhìn vào: sang bước nhập mã
      return loginRedirect(base, { step: 'otp', email, next });
    case 'rate_limited':
      return loginRedirect(base, { step: 'otp', email, next, error: 'rate' });
    case 'send_failed':
      return loginRedirect(base, { step: 'otp', email, next, error: 'send_failed' });
    case 'not_configured':
      return loginRedirect(base, { error: 'not_configured', next });
  }
};
