import { describe, expect, it } from 'vitest';
import { AUTH_SECRET, testEnv } from '@/testing/d1';
import { hmacHex, toBase64Url } from './codec';
import {
  createPendingOAuthToken,
  OAUTH_PENDING_COOKIE,
  OAUTH_PENDING_TTL_MS,
  pendingOAuthCookieOptions,
  verifyPendingOAuthToken,
} from './oauth-consent';
import { createStateToken, verifyStateToken } from './state';

// ADR-347: hồ sơ OAuth của người chưa có tài khoản đi qua một cookie tạm ký HMAC.
// Cookie này là thứ duy nhất cho phép tạo tài khoản mà không qua màn /consent →
// mọi đường giả mạo, tái dùng loại token khác, hết hạn đều phải fail-closed.

const NOW = 1_700_000_000_000;
const PENDING = {
  identity: {
    provider: 'github' as const,
    subject: 'gh-77',
    email: 'new@example.com',
    name: 'New User',
    avatarUrl: null,
    profileJson: '{"login":"anhnv"}',
  },
  redirect: '/dashboard',
};

/** Dựng token có chữ ký HỢP LỆ nhưng payload tùy ý — mô phỏng kẻ biết secret hoặc lỗi code. */
async function forged(payload: Record<string, unknown>): Promise<string> {
  const body = toBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  return `${body}.${await hmacHex(AUTH_SECRET, `oauth-pending.v1:${body}`)}`;
}

describe('cookie tạm OAuth chờ đồng ý (ADR-347)', () => {
  it('create → verify giữ nguyên hồ sơ + redirect trong suốt hạn 10 phút', async () => {
    const token = await createPendingOAuthToken(AUTH_SECRET, PENDING, NOW);
    expect(token.length).toBeLessThan(3800);
    expect(await verifyPendingOAuthToken(AUTH_SECRET, token, NOW)).toEqual(PENDING);
    expect(await verifyPendingOAuthToken(AUTH_SECRET, token, NOW + OAUTH_PENDING_TTL_MS - 1)).toEqual(PENDING);
  });

  it('hết hạn sau 10 phút → null (cùng quy ước exp kín của state OAuth: hết hạn ngay SAU mốc)', async () => {
    const token = await createPendingOAuthToken(AUTH_SECRET, PENDING, NOW);
    expect(await verifyPendingOAuthToken(AUTH_SECRET, token, NOW + OAUTH_PENDING_TTL_MS)).toEqual(PENDING);
    expect(await verifyPendingOAuthToken(AUTH_SECRET, token, NOW + OAUTH_PENDING_TTL_MS + 1)).toBeNull();
    expect(await verifyPendingOAuthToken(AUTH_SECRET, token, NOW + OAUTH_PENDING_TTL_MS + 3_600_000)).toBeNull();
  });

  it('sửa payload hoặc dùng secret khác → null', async () => {
    const token = await createPendingOAuthToken(AUTH_SECRET, PENDING, NOW);
    const [body, sig] = token.split('.');
    const swapped = toBase64Url(new TextEncoder().encode(JSON.stringify({ ...PENDING, redirect: 'https://evil.example' })));
    expect(await verifyPendingOAuthToken(AUTH_SECRET, `${swapped}.${sig}`, NOW)).toBeNull();
    expect(await verifyPendingOAuthToken(AUTH_SECRET, `${body}x.${sig}`, NOW)).toBeNull();
    expect(await verifyPendingOAuthToken(AUTH_SECRET, `${body}.${sig.slice(0, -1)}0`, NOW)).toBeNull();
    expect(await verifyPendingOAuthToken('secret-khac', token, NOW)).toBeNull();
    expect(await verifyPendingOAuthToken(AUTH_SECRET, 'khong-co-dau-cham', NOW)).toBeNull();
  });

  it('token loại khác dùng chung AUTH_SECRET (state OAuth) → null; ngược lại cũng null (tiền tố miền ADR-204)', async () => {
    const state = await createStateToken(AUTH_SECRET, '/dashboard', NOW);
    expect(await verifyPendingOAuthToken(AUTH_SECRET, state, NOW)).toBeNull();
    const pending = await createPendingOAuthToken(AUTH_SECRET, PENDING, NOW);
    expect(await verifyStateToken(AUTH_SECRET, pending, NOW)).toBeNull();
  });

  it('chữ ký hợp lệ nhưng payload sai kiểu (provider lạ / thiếu email / redirect không phải chuỗi) → null', async () => {
    const base = { exp: NOW + 60_000 };
    expect(await verifyPendingOAuthToken(AUTH_SECRET, await forged({ ...base, identity: { ...PENDING.identity, provider: 'evil' }, redirect: '/dashboard' }), NOW)).toBeNull();
    expect(await verifyPendingOAuthToken(AUTH_SECRET, await forged({ ...base, identity: { provider: 'github', subject: 'x' }, redirect: '/dashboard' }), NOW)).toBeNull();
    expect(await verifyPendingOAuthToken(AUTH_SECRET, await forged({ ...base, identity: PENDING.identity, redirect: 42 }), NOW)).toBeNull();
    expect(await verifyPendingOAuthToken(AUTH_SECRET, await forged({ ...base, identity: PENDING.identity }), NOW)).toBeNull();
    expect(await verifyPendingOAuthToken(AUTH_SECRET, await forged({ identity: PENDING.identity, redirect: '/dashboard' }), NOW)).toBeNull(); // không exp
  });

  it('thiếu AUTH_SECRET → không ký được và không verify được gì (fail-closed)', async () => {
    await expect(createPendingOAuthToken('', PENDING, NOW)).rejects.toThrow(/AUTH_SECRET/);
    const token = await createPendingOAuthToken(AUTH_SECRET, PENDING, NOW);
    expect(await verifyPendingOAuthToken('', token, NOW)).toBeNull();
    expect(await verifyPendingOAuthToken(AUTH_SECRET, undefined as unknown as string, NOW)).toBeNull();
  });

  it('cookie tạm: httpOnly + path / + lax + hạn đúng 10 phút, secure theo cookie phiên', () => {
    const opts = pendingOAuthCookieOptions(testEnv());
    expect(opts).toMatchObject({ path: '/', httpOnly: true, sameSite: 'lax', maxAge: OAUTH_PENDING_TTL_MS / 1000 });
    expect(OAUTH_PENDING_COOKIE).toBe('cvm_oauth_pending');
  });
});
