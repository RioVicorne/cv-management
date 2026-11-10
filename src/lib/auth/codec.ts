// Helpers mã hóa/codec chung cho toàn bộ src/lib/auth (base64url, hex, SHA-256,
// so sánh thời gian-hằng). Trước đây các primitive này bị nhân bản ở password.ts,
// state.ts, google.ts, tokens.ts, session.ts — gom về một chỗ để không lệch nhau.

const encoder = new TextEncoder();

export function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(value: string): Uint8Array {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=');
  const binary = atob(base64);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

export function toHex(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Ngẫu nhiên cryptographic `byteLength` byte, mã hex (session id, auth token...). */
export function randomHex(byteLength: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
  return toHex(bytes);
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value));
  return toHex(new Uint8Array(digest));
}

/**
 * HMAC-SHA256 hex có khóa. Quy ước ADR-204: mọi token mới ký bằng AUTH_SECRET
 * PHẢI có tiền tố miền riêng trong message (vd 'otp.v1:...', 'cvm-admin-session.v1:...')
 * để token loại này không thể bị verify nhầm sang loại khác cùng secret.
 */
export async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return toHex(new Uint8Array(sig));
}

/** So sánh chuỗi thời gian-hằng (chống timing attack trên signature/token). */
export function timingSafeEqualString(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
