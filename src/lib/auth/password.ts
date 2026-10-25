import { fromBase64Url, toBase64Url } from './codec';

// Cloudflare Workers (workerd) giới hạn PBKDF2 tối đa 100.000 vòng lặp —
// 600k (khuyến nghị OWASP cho server riêng) ném NotSupportedError ngay tại
// derive, làm chết mọi login/register email trên môi trường deploy thật.
const ITERATIONS = 100_000;
const encoder = new TextEncoder();

async function derive(password: string, salt: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  // object algorithm (không phải string) + cast BufferSource: workers-types định nghĩa
  // TextEncoder.encode trả Uint8Array<ArrayBufferLike> trong khi TS lib muốn ArrayBufferView<ArrayBuffer>
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password) as BufferSource,
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS },
    key,
    256
  );
  return new Uint8Array(bits);
}

function equal(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index++) diff |= a[index] ^ b[index];
  return diff === 0;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(password, salt);
  return `pbkdf2-sha256$${ITERATIONS}$${toBase64Url(salt)}$${toBase64Url(hash)}`;
}

export async function verifyPassword(password: string, encoded: string | null): Promise<boolean> {
  const [algorithm, rounds, saltValue, hashValue, extra] = (encoded ?? '').split('$');
  if (algorithm !== 'pbkdf2-sha256' || rounds !== String(ITERATIONS) || !saltValue || !hashValue || extra) {
    await derive(password, new Uint8Array(16));
    return false;
  }
  try {
    // Uint8Array.from() mà workers-types định nghĩa là <ArrayBufferLike> — buffer thật là ArrayBuffer riêng
    const derived = await derive(password, fromBase64Url(saltValue) as Uint8Array<ArrayBuffer>);
    return equal(derived, fromBase64Url(hashValue));
  } catch {
    await derive(password, new Uint8Array(16));
    return false;
  }
}
