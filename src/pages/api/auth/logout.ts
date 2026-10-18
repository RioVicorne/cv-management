import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { deleteSession, SESSION_COOKIE } from '@/lib/auth/session';

export const POST: APIRoute = async ({ cookies, locals, redirect, request, url }) => {
  // Chặn CSRF force-logout: form POST cross-site không cùng origin thì từ chối
  // (cùng pattern Origin check với /api/auth/email/[action] và /email/verify).
  if (request.headers.get('origin') !== url.origin) {
    return new Response('Yêu cầu không hợp lệ.', { status: 403 });
  }
  const env = getEnv(locals);
  await deleteSession(env.DB, cookies.get(SESSION_COOKIE)?.value);
  cookies.delete(SESSION_COOKIE, { path: '/' });
  return redirect('/', 302);
};
