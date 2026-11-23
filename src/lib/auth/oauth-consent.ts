// ADR-347: hồ sơ OAuth của người dùng CHƯA có tài khoản được giữ tạm trong MỘT cookie
// ký HMAC (httpOnly, 10 phút, dùng một lần) để chờ họ đồng ý Điều khoản + Chính sách ở
// /consent — dòng users chỉ được tạo SAU khi đồng ý (Điều 9 Luật 91/2025). Trước bước đó
// không ghi gì vào D1: chưa có tài khoản nghĩa là chưa có sự đồng ý nào để lưu.
// Payload nằm trong cookie của chính trình duyệt người dùng (không qua URL) nên không
// lộ email ở query string, referer hay log.

import type { AstroCookies } from 'astro';
import { fromBase64Url, hmacHex, timingSafeEqualString, toBase64Url } from './codec';
import type { OAuthIdentity, OAuthProvider } from './identity';
import { createSession, SESSION_COOKIE, sessionCookieOptions } from './session';

export const OAUTH_PENDING_COOKIE = 'cvm_oauth_pending';
export const OAUTH_PENDING_TTL_MS = 10 * 60 * 1000;
// Quy ước ADR-204: token ký bằng AUTH_SECRET phải có tiền tố miền riêng để không thể
// bị verify nhầm sang loại token khác dùng chung secret (state OAuth, OTP, admin session).
const DOMAIN = 'oauth-pending.v1';
// Trình duyệt giới hạn ~4KB/cookie — vượt là cookie bị rơi im lặng, fail sớm cho rõ.
const MAX_TOKEN_LENGTH = 3800;
const PROVIDERS: readonly OAuthProvider[] = ['google', 'github'];

export interface PendingOAuth {
  identity: OAuthIdentity;
  /** Đích đến sau đăng nhập — đã qua sanitizeRedirect ở callback (chỉ path nội bộ). */
  redirect: string;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function isIdentity(value: unknown): value is OAuthIdentity {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  const nullableString = (field: unknown) => field === null || typeof field === 'string';
  return (
    PROVIDERS.includes(v.provider as OAuthProvider) &&
    typeof v.subject === 'string' &&
    typeof v.email === 'string' &&
    nullableString(v.name) &&
    nullableString(v.avatarUrl) &&
    (v.profileJson === undefined || nullableString(v.profileJson))
  );
}

export async function createPendingOAuthToken(
  secret: string,
  pending: PendingOAuth,
  now = Date.now()
): Promise<string> {
  if (!secret) throw new Error('AUTH_SECRET chưa cấu hình — không thể ký hồ sơ OAuth tạm');
  const body = toBase64Url(
    encoder.encode(JSON.stringify({ identity: pending.identity, redirect: pending.redirect, exp: now + OAUTH_PENDING_TTL_MS }))
  );
  const token = `${body}.${await hmacHex(secret, `${DOMAIN}:${body}`)}`;
  if (token.length > MAX_TOKEN_LENGTH) throw new Error('Hồ sơ OAuth quá lớn để giữ trong cookie tạm');
  return token;
}

/** Trả null khi: sai chữ ký, hết hạn, sai kiểu, hoặc là token của loại khác cùng secret. */
export async function verifyPendingOAuthToken(
  secret: string,
  token: string,
  now = Date.now()
): Promise<PendingOAuth | null> {
  if (!secret || typeof token !== 'string') return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const expected = await hmacHex(secret, `${DOMAIN}:${body}`);
  // so sánh thời gian-hằng để tránh timing attack
  if (!timingSafeEqualString(token.slice(dot + 1), expected)) return null;
  try {
    const payload = JSON.parse(decoder.decode(fromBase64Url(body))) as Record<string, unknown>;
    if (typeof payload.exp !== 'number' || payload.exp < now) return null;
    if (typeof payload.redirect !== 'string' || !isIdentity(payload.identity)) return null;
    return { identity: payload.identity, redirect: payload.redirect };
  } catch {
    return null;
  }
}

/** Cookie tạm: cùng thuộc tính với cookie phiên (httpOnly, secure theo môi trường, lax) + hạn 10 phút. */
export function pendingOAuthCookieOptions(env: CloudflareEnv) {
  return { ...sessionCookieOptions(env), maxAge: OAUTH_PENDING_TTL_MS / 1000 };
}

/**
 * Sau khi đã có tài khoản (đăng nhập hoặc vừa tạo sau khi đồng ý): tạo phiên + cookie
 * phiên, trả URL đích — user chưa onboarding về /wallet giữ target gốc trong ?next
 * (ADR-041). Tài khoản bị khóa → '/login?error=account_locked', không đặt cookie phiên (ADR-153).
 */
export async function establishSession(
  env: CloudflareEnv,
  cookies: AstroCookies,
  account: { id: string; onboarded: number },
  target: string
): Promise<string> {
  const sessionId = await createSession(env.DB, account.id);
  if (!sessionId) return '/login?error=account_locked';
  cookies.set(SESSION_COOKIE, sessionId, sessionCookieOptions(env));
  return account.onboarded ? target : `/wallet?next=${encodeURIComponent(target)}`;
}
