// ADR-300: đăng nhập quản trị bằng EMAIL OTP — bỏ hẳn mật khẩu ADMIN_USERNAME/
// ADMIN_PASSWORD_HASH (supersede phần credentials của ADR-046). Chỉ duy nhất địa
// chỉ trong secret ADMIN_EMAIL nhận được mã; người vận hành không cần nhớ mật khẩu.
//
// CÁCH LY USER ↔ ADMIN (bảo toàn ADR-047): flow này HOÀN TOÀN TÁCH khỏi user flow
// (email-flow.ts) — không đọc/ghi bảng users, không tạo session user. Cổng /admin
// vẫn chỉ mở qua cookie cvm_admin (verifyAdminSession), nên tài khoản user thường
// (kể cả email trùng ADMIN_EMAIL) không bao giờ có quyền quản trị.

import { hmacHex } from '@/lib/auth/codec';
import { newOtpCode } from '@/lib/auth/tokens';
import { sendAuthEmail } from '@/lib/auth/email';
import { allowAuthAttempt, clearAuthBucket, isAuthBlocked, recordAuthFailure } from '@/lib/auth/rate-limit';

// TTL mã OTP quản trị — ngắn như user flow; đổi mã mới là mã cũ hết tác dụng
const OTP_TTL_MINUTES = 10;
const OTP_TTL_MODIFIER = `+${OTP_TTL_MINUTES} minutes`;
// Rate limit (auth_rate_limits, cửa sổ 15 phút — rate-limit.ts):
const REQUEST_LIMIT = 5; // mỗi IP: 5 yêu cầu gửi mã
const VERIFY_LIMIT = 5; // mỗi IP: 5 lần nhập mã
const SEND_EMAIL_LIMIT = 5; // mỗi ADMIN_EMAIL: 5 email gửi đi (chống email-bomb)
const FAIL_EMAIL_LIMIT = 5; // 5 lần sai mã trên 1 email → khóa 15 phút (mirror user ADR-186)

export interface AdminOtpEnv {
  DB: D1Database;
  AUTH_SECRET?: string;
  ADMIN_EMAIL?: string;
  RESEND_API_KEY?: string;
  AUTH_EMAIL_FROM?: string;
}

/** Chuẩn hóa email nhập vào (trim + lowercase + kiểm tra hình dạng) — như email-flow.ts. */
export function normalizedAdminEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

/** Che bớt email cho UI bước nhập mã: khoatran.payment@gmail.com → k***@gmail.com */
export function maskEmail(email: string): string {
  const at = email.indexOf('@');
  if (at <= 0) return '•••';
  const local = email.slice(0, at);
  const domain = email.slice(at);
  return `${local.slice(0, 1)}***${domain}`;
}

// Hash keyed theo quy ước ADR-204/F26: tiền tố miền riêng 'admin-otp.v1:' + email —
// kẻ chỉ đọc được D1 không thể offline brute-force 10^6 mã, và hash không đụng độ
// công thức 'otp.v1:<userId>:<code>' của user flow.
function adminOtpHash(secret: string | undefined, email: string, code: string): Promise<string> {
  if (!secret) {
    return Promise.reject(new Error('AUTH_SECRET chưa cấu hình — không thể hash mã OTP quản trị'));
  }
  return hmacHex(secret, `admin-otp.v1:${email}:${code}`);
}

// Delivery mode — giữ đồng bộ logic với emailDelivery() trong email-flow.ts
// (nhân bản có chủ đích để hai flow không ràng buộc import vào nhau).
type EmailDelivery = 'resend' | 'console';

function isLocalRequest(request: Request): boolean {
  const host = new URL(request.url).hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host.endsWith('.localhost');
}

function adminEmailDelivery(env: AdminOtpEnv, request: Request): EmailDelivery {
  if (env.RESEND_API_KEY && env.AUTH_EMAIL_FROM) return 'resend';
  if (isLocalRequest(request) || import.meta.env.MODE === 'development') return 'console';
  throw new Error('Thiếu cấu hình gửi email (RESEND_API_KEY, AUTH_EMAIL_FROM)');
}

export type AdminOtpRequestResult =
  | 'sent' // đã gửi mã (hoặc in console dev)
  | 'wrong_email' // email hợp lệ nhưng không phải ADMIN_EMAIL — KHÔNG gửi, caller phản ứng giống 'sent' (anti-enumeration)
  | 'rate_limited' // quá giới hạn IP hoặc cap gửi theo email
  | 'send_failed' // Resend lỗi — row vừa chèn đã được dọn
  | 'not_configured'; // thiếu ADMIN_EMAIL/AUTH_SECRET (console tắt)

/**
 * Bước 1: xin mã OTP quản trị. Chỉ email khớp secret ADMIN_EMAIL mới được gửi mã;
 * email khác im lặng hoàn toàn (route vẫn redirect như thường để không lộ email nào là admin).
 */
export async function requestAdminOtp(env: AdminOtpEnv, request: Request, email: string | null): Promise<AdminOtpRequestResult> {
  if (!env.ADMIN_EMAIL || !env.AUTH_SECRET || !email || email !== env.ADMIN_EMAIL.trim().toLowerCase()) {
    return 'wrong_email';
  }
  if (!(await allowAuthAttempt(env.DB, 'admin-otp', request, REQUEST_LIMIT))) return 'rate_limited';
  if (await isAuthBlocked(env.DB, `admin-otp-send:${email}`, SEND_EMAIL_LIMIT)) return 'rate_limited';

  let delivery: EmailDelivery;
  try {
    delivery = adminEmailDelivery(env, request);
  } catch {
    return 'not_configured';
  }

  const code = newOtpCode();
  let tokenHash: string;
  try {
    tokenHash = await adminOtpHash(env.AUTH_SECRET, email, code);
  } catch {
    return 'not_configured'; // thiếu AUTH_SECRET — fail closed
  }
  // Bảng chỉ phục vụ MỘT admin email → luôn đúng "một mã sống": xóa sạch rồi chèn mã mới
  await env.DB.prepare('DELETE FROM admin_otp_tokens').run();
  await env.DB
    .prepare("INSERT INTO admin_otp_tokens (token_hash, expires_at) VALUES (?, datetime('now', ?))")
    .bind(tokenHash, OTP_TTL_MODIFIER)
    .run();

  if (delivery === 'console') {
    console.log(`[admin-auth:dev] Mã đăng nhập QUẢN TRỊ cho ${email} (hết hạn sau ${OTP_TTL_MINUTES} phút): ${code}`);
    await recordAuthFailure(env.DB, `admin-otp-send:${email}`); // cap gửi tính cả console mode
    return 'sent';
  }
  try {
    await sendAuthEmail({
      env,
      to: email,
      subject: 'Mã đăng nhập quản trị — Việc Nhanh AI',
      title: 'Đăng nhập quản trị',
      message: `Nhập mã dưới đây vào trang đăng nhập quản trị Việc Nhanh AI. Mã có hiệu lực trong ${OTP_TTL_MINUTES} phút.`,
      code,
      warning:
        '<b>Đây là mã đăng nhập QUẢN TRỊ</b> — mở toàn quyền vận hành của Việc Nhanh AI. Không chia sẻ cho bất kỳ ai. Chúng tôi sẽ không bao giờ hỏi mã của bạn.',
    });
  } catch (error) {
    await env.DB.prepare('DELETE FROM admin_otp_tokens WHERE token_hash = ?').bind(tokenHash).run();
    console.error('[admin-auth] Gửi email OTP thất bại:', error);
    return 'send_failed';
  }
  await recordAuthFailure(env.DB, `admin-otp-send:${email}`);
  return 'sent';
}

export type AdminOtpVerifyResult = 'ok' | 'invalid' | 'rate_limited';

/**
 * Bước 2: đối chiếu mã. Đúng → 'ok' (route tự mint cookie cvm_admin + audit).
 * Sai/hết hạn/replay/thiếu cấu hình đều là 'invalid' — không lộ lý do.
 */
export async function verifyAdminOtp(
  env: AdminOtpEnv,
  request: Request,
  email: string | null,
  code: string | null
): Promise<AdminOtpVerifyResult> {
  const codeOk = typeof code === 'string' && /^\d{6}$/.test(code.trim()) ? code.trim() : null;
  const failBucket = `admin-otp-fail:${email ?? 'unknown'}`;
  if (!env.ADMIN_EMAIL || !env.AUTH_SECRET) return 'invalid'; // console tắt — fail closed
  if (!(await allowAuthAttempt(env.DB, 'admin-otp-verify', request, VERIFY_LIMIT))) return 'rate_limited';
  if (await isAuthBlocked(env.DB, failBucket, FAIL_EMAIL_LIMIT)) return 'rate_limited';

  if (!email || email !== env.ADMIN_EMAIL.trim().toLowerCase() || !codeOk) {
    // Email lạ/spam mã vẫn đếm vào bucket của chính nó — không ảnh hưởng admin thật
    await recordAuthFailure(env.DB, failBucket);
    return 'invalid';
  }

  let tokenHash: string;
  try {
    tokenHash = await adminOtpHash(env.AUTH_SECRET, email, codeOk);
  } catch {
    return 'invalid';
  }
  const row = await env.DB
    .prepare("SELECT 1 AS found FROM admin_otp_tokens WHERE token_hash = ? AND used_at IS NULL AND expires_at > datetime('now')")
    .bind(tokenHash)
    .first<{ found: number }>();
  if (!row) {
    await recordAuthFailure(env.DB, failBucket);
    return 'invalid';
  }

  // Tiêu thụ nguyên tử: chỉ lần đổi được used_at mới tính là đăng nhập thành công
  const consumedAt = new Date().toISOString().replace('T', ' ').replace(/\.\d+Z$/, 'Z');
  const consumed = await env.DB
    .prepare("UPDATE admin_otp_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND expires_at > datetime('now')")
    .bind(consumedAt, tokenHash)
    .run();
  if (!consumed.meta.changes) {
    await recordAuthFailure(env.DB, failBucket);
    return 'invalid';
  }
  await clearAuthBucket(env.DB, failBucket);
  return 'ok';
}
