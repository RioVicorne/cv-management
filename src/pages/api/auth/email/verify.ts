import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { assertSameOrigin } from '@/lib/api';
import { allowAuthAttempt } from '@/lib/auth/rate-limit';
import { verifyEmailToken } from '@/lib/auth/email-flow';
import { createSession, SESSION_COOKIE, sessionCookieOptions } from '@/lib/auth/session';

// Trang xác minh (ADR-154): cùng ngôn ngữ auth — nền gradient indigo đậm, halo
// pastel, card trắng bo tròn, nút đen bo tròn (đồng bộ login ADR-154). Inline
// CSS thuần vì trang không tải stylesheet app.
const confirmationPage = (token: string, message = 'Xác minh địa chỉ email để hoàn tất tạo tài khoản.') => new Response(
  `<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Xác minh email · VIECNHANHAI</title><style>
body{font:15px/1.65 'Be Vietnam Pro',system-ui,-apple-system,sans-serif;margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;color:#0f172a;
background:linear-gradient(135deg,#1e1b4b 0%,#020617 55%,#1e1b4b 100%)}
body::before{content:'';position:fixed;inset:auto -20% -45% -15%;width:560px;height:560px;border-radius:50%;pointer-events:none;
background:radial-gradient(closest-side,rgba(129,140,248,.28),rgba(45,212,191,.14) 55%,transparent 78%);filter:blur(10px)}
.card{position:relative;max-width:440px;width:100%;background:#fff;border:1px solid #e2e8f0;border-radius:24px;padding:36px;box-shadow:0 24px 60px -12px rgba(2,6,23,.45)}
.brand{display:flex;align-items:center;gap:8px;font-weight:600;font-size:17px;letter-spacing:-.02em;margin-bottom:26px}
.dot{width:28px;height:28px;border-radius:9px;background:linear-gradient(135deg,#4f46e5,#7c3aed)}
h1{font-size:24px;font-weight:700;letter-spacing:-.025em;margin:0 0 8px}
p.lead{margin:0 0 24px;color:#64748b}
form{margin:0}
button{width:100%;height:48px;background:#0f172a;color:#fff;border:0;border-radius:9999px;padding:0 24px;font:600 14px/1 inherit;cursor:pointer;transition:opacity .15s}
button:hover{opacity:.85}
.foot{margin:22px 0 0;font-size:12px;color:#94a3b8;text-align:center}
</style><main class="card"><p class="brand"><span class="dot" aria-hidden="true"></span>VIECNHANHAI</p><h1>Xác minh email</h1><p class="lead">${message}</p><form method="post" action="/api/auth/email/verify"><input type="hidden" name="token" value="${token}"><button type="submit">Xác minh và tiếp tục</button></form><p class="foot">© 2026 VIECNHANHAI · Bảo mật hồ sơ tại chỗ</p></main></html>`,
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
  if (!sessionId) return redirect('/login?error=account_locked', 303); // ADR-153: tài khoản bị khóa
  cookies.set(SESSION_COOKIE, sessionId, sessionCookieOptions(env));
  return redirect(row?.onboarded ? '/dashboard' : '/wallet', 303);
};
