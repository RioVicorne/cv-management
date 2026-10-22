// Phiên đăng nhập quản trị riêng (ADR-046) — KHÔNG dùng bảng users/sessions:
// cookie `cvm_admin` chứa payload base64url {exp} + HMAC-SHA256(AUTH_SECRET)
// (cùng pattern token OAuth state trong state.ts). Không ghi DB, TTL ngắn.
// Credentials: ADMIN_USERNAME + ADMIN_PASSWORD_HASH (PBKDF2 cùng format users.password_hash).

import { timingSafeEqualString, toBase64Url, fromBase64Url } from './codec';
import { verifyPassword } from './password';

export const ADMIN_SESSION_COOKIE = 'cvm_admin';
export const ADMIN_SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 giờ — phiên vận hành ngắn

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
  const payload = toBase64Url(encoder.encode(JSON.stringify({ exp: now + ADMIN_SESSION_TTL_MS })));
  const sig = await hmacHex(secret, payload);
  return `${payload}.${sig}`;
}

export async function verifyAdminSession(secret: string, token: string, now = Date.now()): Promise<boolean> {
  // AUTH_SECRET thiếu = cấu hình sai: từ chối mọi token thay vì ký/chữ ký bằng chuỗi rỗng
  if (!secret) return false;
  const dot = token.indexOf('.');
  if (dot <= 0) return false;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!timingSafeEqualString(sig, await hmacHex(secret, body))) return false;
  try {
    const { exp } = JSON.parse(new TextDecoder().decode(fromBase64Url(body))) as { exp?: unknown };
    return typeof exp === 'number' && exp >= now;
  } catch {
    return false;
  }
}

export interface AdminCredentialEnv {
  ADMIN_USERNAME?: string;
  ADMIN_PASSWORD_HASH?: string;
}

/**
 * Đối chiếu username + password đăng nhập quản trị.
 * Sai username vẫn chay một lần verifyPassword (dummy) để thời gian xử lý
 * không lộ thông tin username nào đang tồn tại.
 */
export async function verifyAdminCredentials(
  env: AdminCredentialEnv,
  username: string,
  password: string
): Promise<boolean> {
  const expectedUser = env.ADMIN_USERNAME ?? '';
  const userOk = expectedUser.length > 0 && timingSafeEqualString(username, expectedUser);
  const passOk = await verifyPassword(password, env.ADMIN_PASSWORD_HASH ?? null);
  return userOk && passOk;
}
