// OAuth state chống CSRF: payload JSON (exp + redirect) base64url + HMAC-SHA256.
// State vừa nằm trong URL callback vừa nằm trong cookie httpOnly — callback so khớp cả hai.

import { fromBase64Url, timingSafeEqualString, toBase64Url } from './codec';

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

export const STATE_TTL_MS = 10 * 60 * 1000;

export async function createStateToken(secret: string, redirect: string, now = Date.now()): Promise<string> {
  const payload = { exp: now + STATE_TTL_MS, redirect };
  const body = toBase64Url(encoder.encode(JSON.stringify(payload)));
  const sig = await hmacHex(secret, body);
  return `${body}.${sig}`;
}

export async function verifyStateToken(
  secret: string,
  token: string,
  now = Date.now()
): Promise<{ redirect: string } | null> {
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = await hmacHex(secret, body);
  // so sánh thời gian-hằng để tránh timing attack
  if (!timingSafeEqualString(sig, expected)) return null;
  try {
    const payload = JSON.parse(new TextDecoder().decode(fromBase64Url(body))) as {
      exp: number;
      redirect: string;
    };
    if (typeof payload.exp !== 'number' || payload.exp < now) return null;
    return { redirect: payload.redirect };
  } catch {
    return null;
  }
}
