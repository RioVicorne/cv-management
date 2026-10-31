import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { assertSameOrigin } from '@/lib/api';
import { deleteSession, SESSION_COOKIE } from '@/lib/auth/session';

export const POST: APIRoute = async ({ cookies, locals, redirect, request, url }) => {
  // Chặn CSRF force-logout: form POST cross-site không cùng origin thì từ chối
  // (assertSameOrigin hiểu x-forwarded-proto khi sau reverse proxy — ADR-123).
  if (!assertSameOrigin(request, url)) {
    return new Response('Yêu cầu không hợp lệ.', { status: 403 });
  }
  const env = getEnv(locals);
  await deleteSession(env.DB, cookies.get(SESSION_COOKIE)?.value);
  cookies.delete(SESSION_COOKIE, { path: '/' });
  return redirect('/', 302);
};
