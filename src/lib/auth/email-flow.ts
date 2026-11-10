import type { AstroCookies } from 'astro';
import { sendAuthEmail } from '@/lib/auth/email';
import { hashPassword, verifyPassword } from '@/lib/auth/password';
import { newOtpCode } from '@/lib/auth/tokens';
import { hmacHex } from '@/lib/auth/codec';
import { allowAuthAttempt, clearAuthBucket, isAuthBlocked, recordAuthFailure } from '@/lib/auth/rate-limit';
import { sanitizeRedirect } from '@/lib/auth/index';
import { createSession, SESSION_COOKIE, sessionCookieOptions } from '@/lib/auth/session';

export type EmailAction = 'register' | 'verify-otp' | 'check-otp' | 'login' | 'forgot' | 'reset';

// Chính sách rate limit theo action (bảng auth_rate_limits, cửa sổ 15 phút — rate-limit.ts)
const ACTION_LIMITS: Record<EmailAction, number> = { login: 10, 'verify-otp': 10, 'check-otp': 10, reset: 8, register: 4, forgot: 4 };
// ADR-058: sau 5 lần sai liên tiếp, email bị khóa 15 phút bất kể IP — chống
// brute-force 1 tài khoản bằng cách xoay IP. Đăng nhập đúng sẽ xóa bucket fail.
const LOGIN_FAIL_EMAIL_LIMIT = 5;
// ADR-186: cùng cơ chế cho nhập sai mã OTP (verify-otp, reset) — 5 lần đoán trên
// 1.000.000 mã rồi khóa 15 phút; gửi mã mới không mở khóa sớm.
const OTP_FAIL_EMAIL_LIMIT = 5;
const RATE_LIMITED_BODY = { error: 'rate_limited', message: 'Bạn thử quá nhiều lần. Vui lòng đợi 15 phút rồi thử lại.' };
const ACCOUNT_LOCKED_BODY = { error: 'account_locked', message: 'Tài khoản đã bị khóa. Vui lòng liên hệ hỗ trợ.' };
// Sai mã, mã hết hạn hay email không có mã chờ đều trả cùng một câu — không lộ lý do
const INVALID_CODE_BODY = { error: 'invalid_code', message: 'Mã xác minh không đúng hoặc đã hết hạn.' };
// Chính sách mật khẩu dùng chung mọi luồng (register + verify-otp + reset)
// ADR-200: hạ 12 → 8 — mức chuẩn NIST SP 800-63B; brute-force đã chặn bởi
// rate limit + khóa email 5 lần sai (ADR-058/186), min-length cao chỉ thêm friction.
const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_LENGTH = 128;
// TTL mã OTP xác minh/đặt lại mật khẩu (ADR-186) — bind modifier qua param (convention của cleanup.ts)
const OTP_TTL_MINUTES = 10;
const OTP_TTL_MODIFIER = `+${OTP_TTL_MINUTES} minutes`;

export interface EmailActionResult {
  status: number;
  // Envelope ADR-037: error là mã máy, message là câu hiển thị cho người dùng
  body: { message?: string; error?: string; redirect?: string };
}

type Payload = { email?: unknown; password?: unknown; redirect?: unknown; code?: unknown };
type OtpPurpose = 'verify_email' | 'reset_password';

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

function codeValue(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const code = value.trim();
  return /^\d{6}$/.test(code) ? code : null;
}

// Delivery mode cho email mã OTP: 'resend' khi đã cấu hình đủ, 'console' chỉ dành cho
// dev local chưa cấu hình Resend (mã in ra console dev server thay vì gửi thật).
type EmailDelivery = 'resend' | 'console';

function isLocalRequest(request: Request): boolean {
  const host = new URL(request.url).hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host.endsWith('.localhost');
}

function emailDelivery(env: CloudflareEnv, request: Request): EmailDelivery {
  // Email OTP không chứa link nên không cần AUTH_BASE_URL (ADR-186)
  if (env.RESEND_API_KEY && env.AUTH_EMAIL_FROM) return 'resend';
  // Dev server (astro dev, MODE='development') — kể cả khi vào qua tunnel
  // cloudflared (localhost.viecnhanhai.com): mã in ra console thay vì 503.
  // Dùng MODE chứ không phải DEV vì vitest cũng có DEV=true nhưng MODE='test',
  // còn build production MODE='production' → staging/prod không bao giờ vào đây.
  if (isLocalRequest(request) || import.meta.env.MODE === 'development') return 'console';
  throw new Error('Thiếu cấu hình gửi email (RESEND_API_KEY, AUTH_EMAIL_FROM)');
}

// Mã 6 số dễ trùng giữa các user mà token_hash là PRIMARY KEY → gắn user id vào
// trước khi hash. D1 vẫn chỉ lưu hash, mã thô chỉ nằm trong email (ADR-016/186).
// F26 (audit run-2): hash CÓ KHÓA bằng AUTH_SECRET (tiền tố miền 'otp.v1:' theo
// quy ước ADR-204) — kẻ chỉ đọc được D1 không thể offline brute-force 10^6 mã nữa;
// trước đây sha256(userId:code) không khóa nên suy ngược được ngay.
function otpHash(secret: string | undefined, userId: string, code: string): Promise<string> {
  if (!secret) {
    // Thiếu AUTH_SECRET = cấu hình sai: không cấp và không xác minh được mã nào
    return Promise.reject(new Error('AUTH_SECRET chưa cấu hình — không thể hash mã OTP'));
  }
  return hmacHex(secret, `otp.v1:${userId}:${code}`);
}

// Mốc tiêu thụ token: vừa ghi used_at vừa làm khóa EXISTS cho các UPDATE cùng
// batch — chỉ lần gọi thực sự tiêu thụ token mới được đổi dữ liệu.
function consumedStamp(): string {
  return new Date().toISOString().replace('T', ' ').replace(/\.\d+Z$/, 'Z');
}

async function sendOtpEmail(options: {
  db: D1Database;
  env: CloudflareEnv;
  delivery: EmailDelivery;
  email: string;
  userId: string;
  purpose: OtpPurpose;
}): Promise<void> {
  const code = newOtpCode();
  const tokenHash = await otpHash(options.env.AUTH_SECRET, options.userId, code);
  // Mỗi user + purpose chỉ 1 mã còn hiệu lực — gửi lại mã thì mã cũ hết tác dụng
  await options.db
    .prepare('DELETE FROM auth_tokens WHERE user_id = ? AND purpose = ?')
    .bind(options.userId, options.purpose)
    .run();
  await options.db
    .prepare('INSERT INTO auth_tokens (token_hash, user_id, purpose, expires_at) VALUES (?, ?, ?, datetime(\'now\', ?))')
    .bind(tokenHash, options.userId, options.purpose, OTP_TTL_MODIFIER)
    .run();

  const verify = options.purpose === 'verify_email';
  if (options.delivery === 'console') {
    console.log(
      `[auth:dev] Chưa cấu hình Resend (RESEND_API_KEY) — mã ${verify ? 'xác minh email' : 'đặt lại mật khẩu'} cho ${options.email} (hết hạn sau ${OTP_TTL_MINUTES} phút): ${code}`,
    );
    return;
  }
  try {
    await sendAuthEmail({
      env: options.env,
      to: options.email,
      subject: verify ? 'Mã xác minh Việc Nhanh AI' : 'Mã đặt lại mật khẩu Việc Nhanh AI',
      title: verify ? 'Xác minh email của bạn' : 'Đặt lại mật khẩu',
      message: verify
        ? `Nhập mã dưới đây vào màn hình đăng ký để hoàn tất tạo tài khoản Việc Nhanh AI. Mã có hiệu lực trong ${OTP_TTL_MINUTES} phút.`
        : `Bạn vừa yêu cầu đặt lại mật khẩu. Nhập mã dưới đây cùng mật khẩu mới — mã có hiệu lực trong ${OTP_TTL_MINUTES} phút.`,
      code,
    });
  } catch (error) {
    await options.db.prepare('DELETE FROM auth_tokens WHERE token_hash = ?').bind(tokenHash).run();
    throw error;
  }
}

// Mã còn hiệu lực (đúng user + purpose, chưa dùng, chưa hết hạn) → trả hash để
// bước tiêu thụ khóa đúng dòng đó; không khớp → null.
async function findOtp(
  db: D1Database,
  secret: string | undefined,
  userId: string,
  code: string,
  purpose: OtpPurpose
): Promise<string | null> {
  let tokenHash: string;
  try {
    tokenHash = await otpHash(secret, userId, code);
  } catch {
    return null; // thiếu AUTH_SECRET → mọi mã đều "sai" (fail-closed)
  }
  const row = await db.prepare(
    `SELECT 1 AS found FROM auth_tokens WHERE token_hash = ? AND user_id = ? AND purpose = ?
     AND used_at IS NULL AND expires_at > datetime('now')`
  ).bind(tokenHash, userId, purpose).first<{ found: number }>();
  return row ? tokenHash : null;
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
    delivery = 'resend'; // verify-otp/login/reset không gửi email — giá trị không được dùng
  }
  const email = normalizedEmail(payload.email);
  if (!(await allowAuthAttempt(env.DB, action, request, ACTION_LIMITS[action]))) {
    return { status: 429, body: RATE_LIMITED_BODY };
  }

  if (action === 'register') {
    const password = passwordValue(payload.password);
    if (!email || !password) {
      return { status: 400, body: { error: 'invalid_input', message: 'Nhập email hợp lệ và mật khẩu từ 8 đến 128 ký tự.' } };
    }
    const existing = await env.DB.prepare(
      `SELECT u.id, u.password_hash, e.verified_at
       FROM users u LEFT JOIN user_emails e ON e.user_id = u.id
       WHERE lower(u.email) = ? LIMIT 1`
    ).bind(email).first<{ id: string; password_hash: string | null; verified_at: string | null }>();

    if (existing) {
      if (existing.password_hash && !existing.verified_at) {
        // Chưa xác minh → gửi mã mới (cũng là đường "Gửi lại mã" của form OTP)
        await sendOtpEmail({ db: env.DB, env, delivery, email, userId: existing.id, purpose: 'verify_email' });
        return { status: 202, body: { message: 'Nếu có thể xác minh tài khoản này, chúng tôi đã gửi mã xác minh đến hộp thư.' } };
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
    await sendOtpEmail({ db: env.DB, env, delivery, email, userId: id, purpose: 'verify_email' });
    return { status: 202, body: { message: `Đã gửi mã xác minh đến hộp thư. Nhập mã để hoàn tất đăng ký (mã hết hạn sau ${OTP_TTL_MINUTES} phút).` } };
  }

  if (action === 'verify-otp') {
    const code = codeValue(payload.code);
    const password = passwordValue(payload.password);
    if (!email || !code || !password) {
      return { status: 400, body: { error: 'invalid_input', message: 'Nhập đủ mã xác minh 6 số.' } };
    }
    const failBucket = `otp-fail:${email}`;
    if (await isAuthBlocked(env.DB, failBucket, OTP_FAIL_EMAIL_LIMIT)) {
      return { status: 429, body: RATE_LIMITED_BODY };
    }
    const user = await env.DB.prepare(
      `SELECT u.id, u.onboarded FROM user_emails e JOIN users u ON u.id = e.user_id
       WHERE e.email = ? COLLATE NOCASE AND e.verified_at IS NULL`
    ).bind(email).first<{ id: string; onboarded: number }>();
    const tokenHash = user ? await findOtp(env.DB, env.AUTH_SECRET, user.id, code, 'verify_email') : null;
    if (!user || !tokenHash) {
      await recordAuthFailure(env.DB, failBucket);
      return { status: 400, body: INVALID_CODE_BODY };
    }

    const passwordHash = await hashPassword(password);
    const consumedAt = consumedStamp();
    const results = await env.DB.batch([
      env.DB.prepare("UPDATE auth_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND expires_at > datetime('now')")
        .bind(consumedAt, tokenHash),
      env.DB.prepare(
        `UPDATE user_emails SET verified_at = COALESCE(verified_at, ?)
         WHERE user_id = ? AND EXISTS (SELECT 1 FROM auth_tokens WHERE token_hash = ? AND used_at = ?)`
      ).bind(consumedAt, user.id, tokenHash, consumedAt),
      // Mật khẩu chốt theo người chứng minh sở hữu email (nhập đúng mã): kẻ đăng ký
      // trước bằng email người khác không giữ được mật khẩu của mình (chặn chiếm trước tài khoản)
      env.DB.prepare(
        `UPDATE users SET password_hash = ?
         WHERE id = ? AND EXISTS (SELECT 1 FROM auth_tokens WHERE token_hash = ? AND used_at = ?)`
      ).bind(passwordHash, user.id, tokenHash, consumedAt),
    ]);
    if (!results[0]?.meta.changes) return { status: 400, body: INVALID_CODE_BODY };
    await clearAuthBucket(env.DB, failBucket);

    const sessionId = await createSession(env.DB, user.id);
    if (!sessionId) return { status: 403, body: ACCOUNT_LOCKED_BODY }; // ADR-153
    cookies.set(SESSION_COOKIE, sessionId, sessionCookieOptions(env));
    const target = sanitizeRedirect(typeof payload.redirect === 'string' ? payload.redirect : null);
    return {
      status: 200,
      body: { redirect: user.onboarded ? target : `/wallet?next=${encodeURIComponent(target)}` },
    };
  }

  // check-otp: CỬA KIỂM MÃ trước khi hiện form đặt mật khẩu mới (owner yêu cầu tách
  // bước — ADR-186 bổ sung). Chỉ KIỂM TRA mã reset_password, KHÔNG tiêu thụ —
  // bước reset (mã + mật khẩu mới) mới tiêu thụ như cũ. Sai mã đếm chung bucket
  // reset-fail với reset để không dò mã qua 2 cửa.
  if (action === 'check-otp') {
    const code = codeValue(payload.code);
    if (!email || !code) {
      return { status: 400, body: { error: 'invalid_input', message: 'Nhập email và mã xác minh 6 số.' } };
    }
    const failBucket = `reset-fail:${email}`;
    if (await isAuthBlocked(env.DB, failBucket, OTP_FAIL_EMAIL_LIMIT)) {
      return { status: 429, body: RATE_LIMITED_BODY };
    }
    const user = await env.DB.prepare(
      `SELECT u.id FROM user_emails e JOIN users u ON u.id = e.user_id
       WHERE e.email = ? COLLATE NOCASE AND e.verified_at IS NOT NULL`
    ).bind(email).first<{ id: string }>();
    const tokenHash = user ? await findOtp(env.DB, env.AUTH_SECRET, user.id, code, 'reset_password') : null;
    if (!user || !tokenHash) {
      await recordAuthFailure(env.DB, failBucket);
      return { status: 400, body: INVALID_CODE_BODY };
    }
    return { status: 200, body: { message: 'Mã hợp lệ.' } };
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
      return { status: 403, body: ACCOUNT_LOCKED_BODY };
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
      await sendOtpEmail({ db: env.DB, env, delivery, email, userId: user.id, purpose: 'reset_password' });
    }
    return { status: 202, body: { message: 'Nếu email thuộc tài khoản đã xác minh, mã đặt lại mật khẩu đã được gửi đến hộp thư.' } };
  }

  // reset: email + mã OTP (purpose reset_password) + mật khẩu mới (ADR-186)
  const code = codeValue(payload.code);
  const password = passwordValue(payload.password);
  if (!email || !code || !password) {
    return { status: 400, body: { error: 'invalid_input', message: 'Nhập email, mã 6 số và mật khẩu mới từ 8 đến 128 ký tự.' } };
  }
  const failBucket = `reset-fail:${email}`;
  if (await isAuthBlocked(env.DB, failBucket, OTP_FAIL_EMAIL_LIMIT)) {
    return { status: 429, body: RATE_LIMITED_BODY };
  }
  const user = await env.DB.prepare(
    `SELECT u.id FROM user_emails e JOIN users u ON u.id = e.user_id
     WHERE e.email = ? COLLATE NOCASE AND e.verified_at IS NOT NULL`
  ).bind(email).first<{ id: string }>();
  const tokenHash = user ? await findOtp(env.DB, env.AUTH_SECRET, user.id, code, 'reset_password') : null;
  if (!user || !tokenHash) {
    await recordAuthFailure(env.DB, failBucket);
    return { status: 400, body: INVALID_CODE_BODY };
  }

  const passwordHash = await hashPassword(password);
  const consumedAt = consumedStamp();
  const results = await env.DB.batch([
    env.DB.prepare("UPDATE auth_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND expires_at > datetime('now')")
      .bind(consumedAt, tokenHash),
    env.DB.prepare(
      `UPDATE users SET password_hash = ? WHERE id = ? AND EXISTS (
        SELECT 1 FROM auth_tokens WHERE token_hash = ? AND used_at = ?
      )`
    ).bind(passwordHash, user.id, tokenHash, consumedAt),
    env.DB.prepare(
      `DELETE FROM sessions WHERE user_id = ? AND EXISTS (
        SELECT 1 FROM auth_tokens WHERE token_hash = ? AND used_at = ?
      )`
    ).bind(user.id, tokenHash, consumedAt),
    // F04 (ADR-209): reset mật khẩu cũng thu hồi MCP PAT + OAuth refresh chain,
    // cùng khóa EXISTS tiêu thụ OTP như hai statement trên
    env.DB.prepare(
      `UPDATE mcp_tokens SET revoked_at = datetime('now')
       WHERE user_id = ? AND revoked_at IS NULL AND EXISTS (
         SELECT 1 FROM auth_tokens WHERE token_hash = ? AND used_at = ?
       )`
    ).bind(user.id, tokenHash, consumedAt),
    env.DB.prepare(
      `UPDATE oauth_refresh_tokens SET revoked_at = datetime('now')
       WHERE user_id = ? AND revoked_at IS NULL AND EXISTS (
         SELECT 1 FROM auth_tokens WHERE token_hash = ? AND used_at = ?
       )`
    ).bind(user.id, tokenHash, consumedAt),
  ]);
  if (!results[0]?.meta.changes) return { status: 400, body: INVALID_CODE_BODY };
  // Đặt lại xong → gỡ luôn khóa đăng nhập do gõ sai (ADR-058): người vừa reset vì
  // quên mật khẩu thường đã bị khóa, không bắt họ đợi thêm 15 phút.
  await clearAuthBucket(env.DB, failBucket);
  await clearAuthBucket(env.DB, `login-fail:${email}`);
  return { status: 200, body: { message: 'Đã đặt lại mật khẩu. Bạn có thể đăng nhập.' } };
}
