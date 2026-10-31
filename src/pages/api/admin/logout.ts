// POST /api/admin/logout (ADR-046) — xóa cookie phiên quản trị cvm_admin → 303 /admin/login.

import type { APIRoute } from 'astro';
import { assertSameOrigin, effectiveOrigin } from '@/lib/api';
import { ADMIN_SESSION_COOKIE } from '@/lib/auth/admin-session';

export const POST: APIRoute = async ({ request, url, cookies }) => {
  const base = effectiveOrigin(request, url);
  if (!assertSameOrigin(request, url)) {
    return Response.redirect(new URL('/admin/login', base), 303);
  }
  cookies.delete(ADMIN_SESSION_COOKIE, { path: '/' });
  return Response.redirect(new URL('/admin/login', base), 303);
};
