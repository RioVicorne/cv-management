// Phiên đăng nhập quản trị riêng (ADR-046, tách miền chữ ký ADR-204; ADR-300 bỏ
// mật khẩu — đăng nhập bằng email OTP) — KHÔNG dùng bảng users/sessions: cookie
// `cvm_admin` = payload base64url {typ:'admin', exp} + HMAC-SHA256(AUTH_SECRET)
// ký trên `ADMIN_SESSION_DOMAIN + payload`. AUTH_SECRET còn ký OAuth state (state.ts — mint
// CÔNG KHAI qua /api/auth/login) với cùng format body.sig: thiếu tiền tố miền thì state token qua
// được verifyAdminSession (audit run-2 F01). Body state là base64url (không bao giờ chứa ':')
// nên không chữ ký state nào khớp được chuỗi có tiền tố. Không ghi DB, TTL ngắn.

import { timingSafeEqualString, toBase64Url, fromBase64Url } from './codec';

export const ADMIN_SESSION_COOKIE = 'cvm_admin';
// ADR-305: phiên 30 NGÀY + tự gia hạn trượt (middleware mint lại cookie mỗi lần
// vào /admin) — owner chỉ nhập OTP khi lần đầu / sau 30 ngày không dùng / logout,
// thay vì mỗi ngày một mã như hồi TTL 8h (tốn email Resend).
export const ADMIN_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** Tùy chọn cookie phiên quản trị — dùng chung login route + middleware (ADR-305). */
export function adminCookieOptions() {
  return {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: true, // localhost được trình duyệt coi là trustworthy nên dev vẫn chạy
    maxAge: Math.floor(ADMIN_SESSION_TTL_MS / 1000),
  } as const;
}
// Đổi version = vô hiệu hóa mọi phiên quản trị đang sống (đăng nhập lại)
const ADMIN_SESSION_DOMAIN = 'cvm-admin-session.v1:';

const encoder = new TextEncoder();

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function createAdminSession(secret: string, now = Date.now()): Promise<string> {
  // WebCrypto từ chối HMAC key rỗng — thiếu AUTH_SECRET trả token rỗng (caller phải
  // check secret trước khi set cookie; verifyAdminSession cũng từ chối secret rỗng)
  if (!secret) return '';
  const payload = toBase64Url(encoder.encode(JSON.stringify({ typ: 'admin', exp: now + ADMIN_SESSION_TTL_MS })));
  const sig = await hmacHex(secret, ADMIN_SESSION_DOMAIN + payload);
  return `${payload}.${sig}`;
}

export async function verifyAdminSession(secret: string, token: string, now = Date.now()): Promise<boolean> {
  // AUTH_SECRET thiếu = cấu hình sai: từ chối mọi token thay vì ký/chữ ký bằng chuỗi rỗng
  if (!secret) return false;
  const dot = token.indexOf('.');
  if (dot <= 0) return false;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!timingSafeEqualString(sig, await hmacHex(secret, ADMIN_SESSION_DOMAIN + body))) return false;
  try {
    const { typ, exp } = JSON.parse(new TextDecoder().decode(fromBase64Url(body))) as { typ?: unknown; exp?: unknown };
    return typ === 'admin' && typeof exp === 'number' && exp >= now;
  } catch {
    return false;
  }
}
