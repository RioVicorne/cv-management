import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { assertSameOrigin } from '@/lib/api';
import { allowAuthAttempt } from '@/lib/auth/rate-limit';
import { verifyEmailToken } from '@/lib/auth/email-flow';
import { createSession, SESSION_COOKIE, sessionCookieOptions } from '@/lib/auth/session';

const confirmationPage = (token: string, message = 'Xác minh địa chỉ email để hoàn tất tạo tài khoản.') => new Response(
  `<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Xác minh email · RESUFORGE</title><style>body{font:16px/1.6 system-ui,sans-serif;background:#f5f5f5;color:#111;display:grid;min-height:100vh;place-items:center;margin:0;padding:24px}.card{max-width:440px;background:white;border:1px solid #ddd;border-radius:16px;padding:32px}button{background:#111;color:white;border:0;border-radius:8px;padding:12px 18px;font-weight:700;cursor:pointer}</style><main class="card"><p><strong>RESUFORGE</strong></p><h1>Xác minh email</h1><p>${message}</p><form method="post" action="/api/auth/email/verify"><input type="hidden" name="token" value="${token}"><button type="submit">Xác minh và tiếp tục</button></form></main></html>`,
  { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
);

export const GET: APIRoute = async ({ url }) => {
  const token = url.searchParams.get('token') ?? '';
  if (!/^[a-f0-9]{64}$/.test(token)) return new Response('Liên kết xác minh không hợp lệ.', { status: 400 });
  return confirmationPage(token);
};

export const POST: APIRoute = async ({ request, url, locals, cookies, redirect }) => {
  if (!assertSameOrigin(request, url)) return new Response('Yêu cầu không hợp lệ.', { status: 403 });
  if (!(await allowAuthAttempt(getEnv(locals).DB, 'verify', request, 10))) {
    return new Response('Bạn thử quá nhiều lần. Hãy đợi 15 phút rồi thử lại.', { status: 429 });
  }
  let token = '';
  try {
    token = String((await request.formData()).get('token') ?? '');
  } catch {
    return new Response('Yêu cầu không hợp lệ.', { status: 400 });
  }
  if (!/^[a-f0-9]{64}$/.test(token)) return new Response('Liên kết xác minh không hợp lệ.', { status: 400 });

  const env = getEnv(locals);
  const userId = await verifyEmailToken(env.DB, token);
  if (!userId) return redirect('/login?error=verification_expired', 303);

  const row = await env.DB.prepare('SELECT onboarded FROM users WHERE id = ?').bind(userId).first<{ onboarded: number }>();
  const sessionId = await createSession(env.DB, userId);
  cookies.set(SESSION_COOKIE, sessionId, sessionCookieOptions(env));
  return redirect(row?.onboarded ? '/dashboard' : '/wallet', 303);
};
