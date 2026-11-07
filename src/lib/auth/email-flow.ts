import type { AstroCookies } from 'astro';
import { sendAuthEmail } from '@/lib/auth/email';
import { hashPassword, verifyPassword } from '@/lib/auth/password';
import { newAuthToken, hashAuthToken } from '@/lib/auth/tokens';
import { allowAuthAttempt, clearAuthBucket, isAuthBlocked, recordAuthFailure } from '@/lib/auth/rate-limit';
import { sanitizeRedirect } from '@/lib/auth/index';
import { createSession, SESSION_COOKIE, sessionCookieOptions } from '@/lib/auth/session';

export type EmailAction = 'register' | 'login' | 'forgot' | 'reset';

// Chính sách rate limit theo action (bảng auth_rate_limits, cửa sổ 15 phút — rate-limit.ts)
const ACTION_LIMITS: Record<EmailAction, number> = { login: 10, reset: 8, register: 4, forgot: 4 };
// ADR-058: sau 5 lần sai liên tiếp, email bị khóa 15 phút bất kể IP — chống
// brute-force 1 tài khoản bằng cách xoay IP. Đăng nhập đúng sẽ xóa bucket fail.
const LOGIN_FAIL_EMAIL_LIMIT = 5;
const RATE_LIMITED_BODY = { error: 'rate_limited', message: 'Bạn thử quá nhiều lần. Vui lòng đợi 15 phút rồi thử lại.' };
// Chính sách mật khẩu dùng chung mọi luồng (register + reset)
const PASSWORD_MIN_LENGTH = 12;
const PASSWORD_MAX_LENGTH = 128;
// TTL token xác minh/đặt lại mật khẩu —bind modifier qua param (convention của cleanup.ts)
const TOKEN_TTL_MINUTES = 30;
const TOKEN_TTL_MODIFIER = `+${TOKEN_TTL_MINUTES} minutes`;

export interface EmailActionResult {
  status: number;
  // Envelope ADR-037: error là mã máy, message là câu hiển thị cho người dùng
  body: { message?: string; error?: string; redirect?: string };
}

type Payload = { email?: unknown; password?: unknown; redirect?: unknown; token?: unknown };

function normalizedEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

function passwordValue(value: unknown): string | null {
  return typeof value === 'string' && value.length >= PASSWORD_MIN_LENGTH && value.length <= PASSWORD_MAX_LENGTH
    ? value
    : null;
}

function tokenValue(value: unknown): string | null {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value) ? value : null;
}

function configuredBaseUrl(env: CloudflareEnv): string {
  if (!env.AUTH_BASE_URL) throw new Error('Thiếu AUTH_BASE_URL');
  const url = new URL(env.AUTH_BASE_URL);
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('AUTH_BASE_URL phải là origin HTTPS hợp lệ (localhost có thể dùng HTTP)');
  }
  return url.origin;
}

function configuredEmailOrigin(env: CloudflareEnv): string {
  const origin = configuredBaseUrl(env);
  if (!env.RESEND_API_KEY || !env.AUTH_EMAIL_FROM) throw new Error('Thiếu cấu hình gửi email');
  return origin;
}

// Delivery mode cho token email: 'resend' khi đã cấu hình đủ, 'console' chỉ dành cho
// dev local chưa cấu hình Resend (link in ra console dev server thay vì gửi thật).
type EmailDelivery = 'resend' | 'console';

function isLocalRequest(request: Request): boolean {
  const host = new URL(request.url).hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host.endsWith('.localhost');
}

function emailDelivery(env: CloudflareEnv, request: Request): EmailDelivery {
  if (env.RESEND_API_KEY && env.AUTH_EMAIL_FROM && env.AUTH_BASE_URL) return 'resend';
  if (isLocalRequest(request)) return 'console';
  throw new Error('Thiếu cấu hình gửi email (RESEND_API_KEY, AUTH_EMAIL_FROM)');
}

// Console mode dùng AUTH_BASE_URL nếu có, không thì dùng origin của request (http://localhost:4321).
function tokenLinkOrigin(env: CloudflareEnv, request: Request): string {
  return env.AUTH_BASE_URL ? configuredBaseUrl(env) : new URL(request.url).origin;
}

async function sendTokenEmail(options: {
  db: D1Database;
  env: CloudflareEnv;
  request: Request;
  delivery: EmailDelivery;
  email: string;
  userId: string;
  purpose: 'verify_email' | 'reset_password';
}): Promise<void> {
  const baseUrl = options.delivery === 'resend' ? configuredEmailOrigin(options.env) : tokenLinkOrigin(options.env, options.request);
  const token = newAuthToken();
  const tokenHash = await hashAuthToken(token);
  await options.db
    .prepare('DELETE FROM auth_tokens WHERE user_id = ? AND purpose = ?')
    .bind(options.userId, options.purpose)
    .run();
  await options.db
    .prepare('INSERT INTO auth_tokens (token_hash, user_id, purpose, expires_at) VALUES (?, ?, ?, datetime(\'now\', ?))')
    .bind(tokenHash, options.userId, options.purpose, TOKEN_TTL_MODIFIER)
    .run();

  const url = options.purpose === 'verify_email'
    ? `${baseUrl}/api/auth/email/verify?token=${token}`
    : `${baseUrl}/login?mode=reset&token=${token}`;
  if (options.delivery === 'console') {
    const label = options.purpose === 'verify_email' ? 'xác minh email' : 'đặt lại mật khẩu';
    console.log(
      `[auth:dev] Chưa cấu hình Resend (RESEND_API_KEY) — link ${label} cho ${options.email} (hết hạn sau ${TOKEN_TTL_MINUTES} phút):\n  ${url}`,
    );
    return;
  }
  try {
    await sendAuthEmail({
      env: options.env,
      to: options.email,
      subject: options.purpose === 'verify_email' ? 'Xác minh email VIECNHANHAI' : 'Đặt lại mật khẩu VIECNHANHAI',
      title: options.purpose === 'verify_email' ? 'Xác minh email của bạn' : 'Đặt lại mật khẩu',
      message: options.purpose === 'verify_email'
        ? 'Xác minh địa chỉ email để hoàn tất tạo tài khoản VIECNHANHAI.'
        : 'Bạn vừa yêu cầu đặt lại mật khẩu. Liên kết này có hiệu lực trong 30 phút.',
      actionLabel: options.purpose === 'verify_email' ? 'Xác minh email' : 'Đặt lại mật khẩu',
      actionUrl: url,
    });
  } catch (error) {
    await options.db.prepare('DELETE FROM auth_tokens WHERE token_hash = ?').bind(tokenHash).run();
    throw error;
  }
}

export async function handleEmailAction(options: {
  action: EmailAction;
  payload: Payload;
  request: Request;
  env: CloudflareEnv;
  cookies: AstroCookies;
}): Promise<EmailActionResult> {
  const { action, payload, request, env, cookies } = options;
  let delivery: EmailDelivery;
  if (action === 'register' || action === 'forgot') {
    try {
      delivery = emailDelivery(env, request);
    } catch (error) {
      console.error('[auth] Email delivery is not configured:', error);
      return { status: 503, body: { error: 'email_not_configured', message: 'Đăng nhập email chưa được cấu hình. Vui lòng dùng Google hoặc GitHub.' } };
    }
  } else {
    delivery = 'resend'; // login/reset không gửi email — giá trị không được dùng
  }
  const email = normalizedEmail(payload.email);
  if (!(await allowAuthAttempt(env.DB, action, request, ACTION_LIMITS[action]))) {
    return { status: 429, body: RATE_LIMITED_BODY };
  }

  if (action === 'register') {
    const password = passwordValue(payload.password);
    if (!email || !password) {
      return { status: 400, body: { error: 'invalid_input', message: 'Nhập email hợp lệ và mật khẩu từ 12 đến 128 ký tự.' } };
    }
    const existing = await env.DB.prepare(
      `SELECT u.id, u.password_hash, e.verified_at
       FROM users u LEFT JOIN user_emails e ON e.user_id = u.id
       WHERE lower(u.email) = ? LIMIT 1`
    ).bind(email).first<{ id: string; password_hash: string | null; verified_at: string | null }>();

    if (existing) {
      if (existing.password_hash && !existing.verified_at) {
        await sendTokenEmail({ db: env.DB, env, request, delivery, email, userId: existing.id, purpose: 'verify_email' });
        return { status: 202, body: { message: 'Nếu có thể xác minh tài khoản này, chúng tôi đã gửi email hướng dẫn.' } };
      }
      return { status: 409, body: { error: 'email_exists', message: 'Email đã có tài khoản. Hãy đăng nhập bằng phương thức đã dùng trước đó.' } };
    }

    const id = crypto.randomUUID();
    const passwordHash = await hashPassword(password);
    await env.DB.batch([
      env.DB.prepare('INSERT INTO users (id, primary_auth_key, email, name, password_hash, onboarded) VALUES (?, ?, ?, NULL, ?, 0)')
        .bind(id, `email:${email}`, email, passwordHash),
      env.DB.prepare('INSERT INTO auth_identities (provider, subject, user_id) VALUES (\'email\', ?, ?)')
        .bind(email, id),
      env.DB.prepare('INSERT INTO user_emails (email, user_id) VALUES (?, ?)')
        .bind(email, id),
    ]);
    await sendTokenEmail({ db: env.DB, env, request, delivery, email, userId: id, purpose: 'verify_email' });
    return { status: 202, body: { message: 'Đã gửi email xác minh. Mở hộp thư và xác minh để hoàn tất đăng ký.' } };
  }

  if (action === 'login') {
    const password =
      typeof payload.password === 'string' && payload.password.length <= PASSWORD_MAX_LENGTH ? payload.password : '';
    if (!email || !password) return { status: 400, body: { error: 'invalid_input', message: 'Email hoặc mật khẩu chưa đúng.' } };
    // ADR-058: email đã bị khóa do sai liên tiếp → chặn trước cả khi tra DB/verify
    const failBucket = `login-fail:${email}`;
    if (await isAuthBlocked(env.DB, failBucket, LOGIN_FAIL_EMAIL_LIMIT)) {
      return { status: 429, body: RATE_LIMITED_BODY };
    }
    const user = await env.DB.prepare(
      `SELECT u.id, u.password_hash, u.onboarded, e.verified_at
       FROM user_emails e JOIN users u ON u.id = e.user_id WHERE e.email = ? COLLATE NOCASE`
    ).bind(email).first<{ id: string; password_hash: string | null; onboarded: number; verified_at: string | null }>();
    const valid = await verifyPassword(password, user?.password_hash ?? null);
    if (!user || !user.verified_at || !valid) {
      await recordAuthFailure(env.DB, failBucket);
      return { status: 401, body: { error: 'invalid_credentials', message: 'Email hoặc mật khẩu chưa đúng, hoặc email chưa được xác minh.' } };
    }
    // Đăng nhập đúng → xóa bucket fail để người gõ nhầm không tự khóa mình (ADR-058)
    await clearAuthBucket(env.DB, failBucket);

    const sessionId = await createSession(env.DB, user.id);
    if (!sessionId) {
      // ADR-153: tài khoản bị quản trị viên khóa
      return { status: 403, body: { error: 'account_locked', message: 'Tài khoản đã bị khóa. Vui lòng liên hệ hỗ trợ.' } };
    }
    cookies.set(SESSION_COOKIE, sessionId, sessionCookieOptions(env));
    const target = sanitizeRedirect(typeof payload.redirect === 'string' ? payload.redirect : null);
    return {
      status: 200,
      body: { redirect: user.onboarded ? target : `/wallet?next=${encodeURIComponent(target)}` },
    };
  }

  if (action === 'forgot') {
    if (!email) return { status: 400, body: { error: 'invalid_input', message: 'Nhập địa chỉ email hợp lệ.' } };
    const user = await env.DB.prepare(
      `SELECT u.id FROM users u JOIN user_emails e ON e.user_id = u.id
       WHERE e.email = ? COLLATE NOCASE AND e.verified_at IS NOT NULL LIMIT 1`
    ).bind(email).first<{ id: string }>();
    if (user) {
      await sendTokenEmail({ db: env.DB, env, request, delivery, email, userId: user.id, purpose: 'reset_password' });
    }
    return { status: 202, body: { message: 'Nếu email thuộc tài khoản đã xác minh, hướng dẫn đặt lại mật khẩu sẽ được gửi đến hộp thư.' } };
  }

  const token = tokenValue(payload.token);
  const password = passwordValue(payload.password);
  if (!token || !password) {
    return { status: 400, body: { error: 'invalid_input', message: 'Liên kết không hợp lệ hoặc mật khẩu chưa đạt 12 ký tự.' } };
  }
  const tokenHash = await hashAuthToken(token);
  const row = await env.DB.prepare(
    `SELECT user_id FROM auth_tokens WHERE token_hash = ? AND purpose = 'reset_password'
     AND used_at IS NULL AND expires_at > datetime('now')`
  ).bind(tokenHash).first<{ user_id: string }>();
  if (!row) {
    return { status: 400, body: { error: 'invalid_token', message: 'Liên kết đã hết hạn hoặc đã được sử dụng. Hãy yêu cầu liên kết mới.' } };
  }

  const passwordHash = await hashPassword(password);
  const consumedAt = new Date().toISOString().replace('T', ' ').replace(/\.\d+Z$/, 'Z');
  const results = await env.DB.batch([
    env.DB.prepare("UPDATE auth_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND expires_at > datetime('now')")
      .bind(consumedAt, tokenHash),
    env.DB.prepare(
      `UPDATE users SET password_hash = ? WHERE id = ? AND EXISTS (
        SELECT 1 FROM auth_tokens WHERE token_hash = ? AND used_at = ?
      )`
    ).bind(passwordHash, row.user_id, tokenHash, consumedAt),
    env.DB.prepare(
      `DELETE FROM sessions WHERE user_id = ? AND EXISTS (
        SELECT 1 FROM auth_tokens WHERE token_hash = ? AND used_at = ?
      )`
    ).bind(row.user_id, tokenHash, consumedAt),
  ]);
  if (!results[0]?.meta.changes) {
    return { status: 400, body: { error: 'invalid_token', message: 'Liên kết đã được sử dụng. Hãy yêu cầu liên kết mới.' } };
  }
  return { status: 200, body: { message: 'Đã đặt lại mật khẩu. Bạn có thể đăng nhập.' } };
}

export async function verifyEmailToken(db: D1Database, token: string): Promise<string | null> {
  const tokenHash = await hashAuthToken(token);
  const row = await db.prepare(
    `SELECT user_id FROM auth_tokens WHERE token_hash = ? AND purpose = 'verify_email'
     AND used_at IS NULL AND expires_at > datetime('now')`
  ).bind(tokenHash).first<{ user_id: string }>();
  if (!row) return null;

  const consumedAt = new Date().toISOString().replace('T', ' ').replace(/\.\d+Z$/, 'Z');
  const results = await db.batch([
    db.prepare("UPDATE auth_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND expires_at > datetime('now')")
      .bind(consumedAt, tokenHash),
    db.prepare(
      `UPDATE user_emails SET verified_at = COALESCE(verified_at, ?)
       WHERE user_id = ? AND EXISTS (SELECT 1 FROM auth_tokens WHERE token_hash = ? AND used_at = ?)`
    ).bind(consumedAt, row.user_id, tokenHash, consumedAt),
  ]);
  return results[0]?.meta.changes ? row.user_id : null;
}
