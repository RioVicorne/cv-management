// POST /api/admin/logout (ADR-046) — xóa cookie phiên quản trị cvm_admin → 303 /admin/login.

import type { APIRoute } from 'astro';
import { ADMIN_SESSION_COOKIE } from '@/lib/auth/admin-session';

export const POST: APIRoute = async ({ request, url, cookies }) => {
  if (request.headers.get('origin') !== url.origin) {
    return Response.redirect(new URL('/admin/login', url.origin), 303);
  }
  cookies.delete(ADMIN_SESSION_COOKIE, { path: '/' });
  return Response.redirect(new URL('/admin/login', url.origin), 303);
};
