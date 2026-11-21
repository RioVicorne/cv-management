// POST /api/admin/login/otp/request (ADR-300, sửa bởi ADR-304) — bước 1 form 2 bước
// không JS: chỉ email khớp secret ADMIN_EMAIL mới được gửi mã OTP (bảng
// admin_otp_tokens, tách khỏi users) và sang bước nhập mã; email khác bị chặn NGAY
// bước 1 với lỗi not_admin (owner chọn lộ rõ thay vì anti-enumeration của ADR-300).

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
      return loginRedirect(base, { step: 'otp', email, next });
    case 'wrong_email':
      // ADR-304: chặn tại bước 1 — chỉ email quản trị mới thấy màn nhập mã
      return loginRedirect(base, { error: 'not_admin', next });
    case 'rate_limited':
      return loginRedirect(base, { step: 'otp', email, next, error: 'rate' });
    case 'send_failed':
      return loginRedirect(base, { step: 'otp', email, next, error: 'send_failed' });
    case 'not_configured':
      return loginRedirect(base, { error: 'not_configured', next });
  }
};
