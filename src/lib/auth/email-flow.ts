import type { AstroCookies } from 'astro';
import { sendAuthEmail } from '@/lib/auth/email';
import { signupGrantLedgerStmt } from '@/lib/billing/ledger';
import { MATCH_CREDITS_DEFAULT } from '@/lib/credits';
import { newOtpCode } from '@/lib/auth/tokens';
import { hmacHex } from '@/lib/auth/codec';
import { allowAuthAttempt, clearAuthBucket, isAuthBlocked, recordAuthFailure } from '@/lib/auth/rate-limit';
import { sanitizeRedirect } from '@/lib/auth/index';
import { createSession, SESSION_COOKIE, sessionCookieOptions } from '@/lib/auth/session';

// ADR-293: bỏ mật khẩu người dùng — email xác thực HOÀN TOÀN bằng mã OTP 6 số
// (passwordless): đăng nhập và đăng ký đều kết thúc ở verify-otp tạo session.
// Mã OTP đúng = bằng chứng sở hữu mailbox, bất kể tài khoản đã verify trước đó
// (đăng nhập) hay chưa (hoàn tất đăng ký).
export type EmailAction = 'register' | 'verify-otp' | 'login';

// Chính sách rate limit theo action (bảng auth_rate_limits, cửa sổ 15 phút — rate-limit.ts)
const ACTION_LIMITS: Record<EmailAction, number> = { login: 10, 'verify-otp': 10, register: 4 };
// ADR-186: nhập sai mã OTP — 5 lần đoán trên 1.000.000 mã rồi khóa email 15 phút;
// gửi mã mới không mở khóa sớm.
const OTP_FAIL_EMAIL_LIMIT = 5;
const RATE_LIMITED_BODY = { error: 'rate_limited', message: 'Bạn thử quá nhiều lần. Vui lòng đợi 15 phút rồi thử lại.' };
const ACCOUNT_LOCKED_BODY = { error: 'account_locked', message: 'Tài khoản đã bị khóa. Vui lòng liên hệ hỗ trợ.' };
// Sai mã, mã hết hạn hay email không có mã chờ đều trả cùng một câu — không lộ lý do
const INVALID_CODE_BODY = { error: 'invalid_code', message: 'Mã xác minh không đúng hoặc đã hết hạn.' };
// TTL mã OTP (ADR-186/290) — bind modifier qua param (convention của cleanup.ts)
const OTP_TTL_MINUTES = 10;
const OTP_TTL_MODIFIER = `+${OTP_TTL_MINUTES} minutes`;

export interface EmailActionResult {
  status: number;
  // Envelope ADR-037: error là mã máy, message là câu hiển thị cho người dùng
  body: { message?: string; error?: string; redirect?: string };
}

type Payload = { email?: unknown; redirect?: unknown; code?: unknown };

function normalizedEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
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

// Gửi mã OTP purpose 'verify_email' (ADR-293: một purpose duy nhất — chứng minh
// sở hữu mailbox; copy email khác nhau theo tài khoản đã/ chưa verify).
async function sendOtpEmail(options: {
  db: D1Database;
  env: CloudflareEnv;
  delivery: EmailDelivery;
  email: string;
  userId: string;
  /** true = mã đăng nhập cho tài khoản đã verify; false = mã hoàn tất đăng ký. */
  verified: boolean;
}): Promise<void> {
  const code = newOtpCode();
  const tokenHash = await otpHash(options.env.AUTH_SECRET, options.userId, code);
  // Mỗi user + purpose chỉ 1 mã còn hiệu lực — gửi lại mã thì mã cũ hết tác dụng
  await options.db
    .prepare("DELETE FROM auth_tokens WHERE user_id = ? AND purpose = 'verify_email'")
    .bind(options.userId)
    .run();
  await options.db
    .prepare("INSERT INTO auth_tokens (token_hash, user_id, purpose, expires_at) VALUES (?, ?, 'verify_email', datetime('now', ?))")
    .bind(tokenHash, options.userId, OTP_TTL_MODIFIER)
    .run();

  if (options.delivery === 'console') {
    console.log(
      `[auth:dev] Chưa cấu hình Resend (RESEND_API_KEY) — mã ${options.verified ? 'đăng nhập' : 'xác minh email'} cho ${options.email} (hết hạn sau ${OTP_TTL_MINUTES} phút): ${code}`,
    );
    return;
  }
  try {
    await sendAuthEmail({
      env: options.env,
      to: options.email,
      subject: options.verified ? 'Mã đăng nhập Việc Nhanh AI' : 'Mã xác minh Việc Nhanh AI',
      title: options.verified ? 'Đăng nhập bằng mã' : 'Xác minh email của bạn',
      message: options.verified
        ? `Nhập mã dưới đây vào màn hình đăng nhập Việc Nhanh AI. Mã có hiệu lực trong ${OTP_TTL_MINUTES} phút.`
        : `Nhập mã dưới đây vào màn hình đăng ký để hoàn tất tạo tài khoản Việc Nhanh AI. Mã có hiệu lực trong ${OTP_TTL_MINUTES} phút.`,
      code,
    });
  } catch (error) {
    await options.db.prepare('DELETE FROM auth_tokens WHERE token_hash = ?').bind(tokenHash).run();
    throw error;
  }
}

// Mã còn hiệu lực (đúng user, chưa dùng, chưa hết hạn) → trả hash để bước tiêu
// thụ khóa đúng dòng đó; không khớp → null.
async function findOtp(
  db: D1Database,
  secret: string | undefined,
  userId: string,
  code: string
): Promise<string | null> {
  let tokenHash: string;
  try {
    tokenHash = await otpHash(secret, userId, code);
  } catch {
    return null; // thiếu AUTH_SECRET → mọi mã đều "sai" (fail-closed)
  }
  const row = await db.prepare(
    `SELECT 1 AS found FROM auth_tokens WHERE token_hash = ? AND user_id = ? AND purpose = 'verify_email'
     AND used_at IS NULL AND expires_at > datetime('now')`
  ).bind(tokenHash, userId).first<{ found: number }>();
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
  if (action === 'register' || action === 'login') {
    // Hai action gửi email mã OTP — thiếu cấu hình Resend thì fail sớm
    try {
      delivery = emailDelivery(env, request);
    } catch (error) {
      console.error('[auth] Email delivery is not configured:', error);
      return { status: 503, body: { error: 'email_not_configured', message: 'Đăng nhập email chưa được cấu hình. Vui lòng dùng Google hoặc GitHub.' } };
    }
  } else {
    delivery = 'resend'; // verify-otp không gửi email — giá trị không được dùng
  }
  const email = normalizedEmail(payload.email);
  if (!(await allowAuthAttempt(env.DB, action, request, ACTION_LIMITS[action]))) {
    return { status: 429, body: RATE_LIMITED_BODY };
  }

  if (action === 'register') {
    if (!email) {
      return { status: 400, body: { error: 'invalid_input', message: 'Nhập địa chỉ email hợp lệ.' } };
    }
    const existing = await env.DB.prepare(
      `SELECT u.id, e.verified_at
       FROM users u LEFT JOIN user_emails e ON e.user_id = u.id
       WHERE lower(u.email) = ? LIMIT 1`
    ).bind(email).first<{ id: string; verified_at: string | null }>();

    if (existing) {
      if (!existing.verified_at) {
        // Chưa xác minh → gửi mã mới (cũng là đường "Gửi lại mã" của form OTP)
        await sendOtpEmail({ db: env.DB, env, delivery, email, userId: existing.id, verified: false });
        return { status: 202, body: { message: 'Nếu có thể xác minh tài khoản này, chúng tôi đã gửi mã xác minh đến hộp thư.' } };
      }
      return { status: 409, body: { error: 'email_exists', message: 'Email đã có tài khoản. Hãy chuyển sang Đăng nhập.' } };
    }

    const id = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare('INSERT INTO users (id, primary_auth_key, email, name, onboarded, match_credits) VALUES (?, ?, ?, NULL, 0, ?)')
        .bind(id, `email:${email}`, email, MATCH_CREDITS_DEFAULT),
      env.DB.prepare("INSERT INTO auth_identities (provider, subject, user_id) VALUES ('email', ?, ?)")
        .bind(email, id),
      env.DB.prepare('INSERT INTO user_emails (email, user_id) VALUES (?, ?)')
        .bind(email, id),
      // ADR-299: dòng ledger grant_signup (+mức miễn phí MATCH_CREDITS_DEFAULT,
      // ADR-326 hạ 20→3) — cùng transaction
      signupGrantLedgerStmt(env.DB, id),
    ]);
    await sendOtpEmail({ db: env.DB, env, delivery, email, userId: id, verified: false });
    return { status: 202, body: { message: `Đã gửi mã xác minh đến hộp thư. Nhập mã để hoàn tất đăng ký (mã hết hạn sau ${OTP_TTL_MINUTES} phút).` } };
  }

  if (action === 'login') {
    if (!email) {
      return { status: 400, body: { error: 'invalid_input', message: 'Nhập địa chỉ email hợp lệ.' } };
    }
    const user = await env.DB.prepare(
      `SELECT u.id, e.verified_at
       FROM user_emails e JOIN users u ON u.id = e.user_id WHERE e.email = ? COLLATE NOCASE`
    ).bind(email).first<{ id: string; verified_at: string | null }>();
    if (!user) {
      // ADR-293: lộ có/không tài khoản để UI gợi ý sang tab Đăng ký — đổi lấy
      // UX không đường chết (tab Đăng ký vốn đã lộ qua 409 email_exists).
      return { status: 404, body: { error: 'email_not_found', message: 'Email này chưa có tài khoản. Hãy tạo tài khoản mới.' } };
    }
    // Tài khoản chưa verify vẫn nhận mã — nhập đúng mã là verify luôn + vào app
    await sendOtpEmail({ db: env.DB, env, delivery, email, userId: user.id, verified: !!user.verified_at });
    return { status: 202, body: { message: `Đã gửi mã đăng nhập đến hộp thư (mã hết hạn sau ${OTP_TTL_MINUTES} phút).` } };
  }

  // verify-otp: mã OTP đúng = chứng minh sở hữu mailbox (ADR-293) → tạo session
  // cho MỌI tài khoản: đã verify (đăng nhập) hay chưa verify (verify + vào app).
  const code = codeValue(payload.code);
  if (!email || !code) {
    return { status: 400, body: { error: 'invalid_input', message: 'Nhập mã xác minh 6 số.' } };
  }
  const failBucket = `otp-fail:${email}`;
  if (await isAuthBlocked(env.DB, failBucket, OTP_FAIL_EMAIL_LIMIT)) {
    return { status: 429, body: RATE_LIMITED_BODY };
  }
  const user = await env.DB.prepare(
    `SELECT u.id, u.onboarded FROM user_emails e JOIN users u ON u.id = e.user_id
     WHERE e.email = ? COLLATE NOCASE`
  ).bind(email).first<{ id: string; onboarded: number }>();
  const tokenHash = user ? await findOtp(env.DB, env.AUTH_SECRET, user.id, code) : null;
  if (!user || !tokenHash) {
    await recordAuthFailure(env.DB, failBucket);
    return { status: 400, body: INVALID_CODE_BODY };
  }

  const consumedAt = consumedStamp();
  const results = await env.DB.batch([
    env.DB.prepare("UPDATE auth_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND expires_at > datetime('now')")
      .bind(consumedAt, tokenHash),
    // COALESCE: tài khoản đã verify giữ mốc verify cũ, tài khoản mới chốt verify ngay
    env.DB.prepare(
      `UPDATE user_emails SET verified_at = COALESCE(verified_at, ?)
       WHERE user_id = ? AND EXISTS (SELECT 1 FROM auth_tokens WHERE token_hash = ? AND used_at = ?)`
    ).bind(consumedAt, user.id, tokenHash, consumedAt),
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
