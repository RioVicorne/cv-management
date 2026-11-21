import { describe, expect, it } from 'vitest';
import { createAuthDb, createTestCookies, testEnv, testRequest } from '@/testing/d1';
import { createAdminPasskeyChallenge, consumeAdminPasskeyChallenge } from '@/lib/auth/admin-passkey';
import {
  adminHasPasskey,
  deleteAdminPasskey,
  getAdminCredential,
  listAdminCredentialIds,
  saveAdminCredential,
  touchAdminPasskey,
} from '@/lib/auth/admin-passkey';
import { createPasskeyChallenge, consumePasskeyChallenge } from '@/lib/auth/passkey';
import { toBase64Url } from '@/lib/auth/codec';
import { POST as loginOptions } from '@/pages/api/admin/login/passkey/options';
import { POST as registerOptions } from '@/pages/api/admin/passkey/register/options';
import { ADMIN_SESSION_COOKIE, createAdminSession } from '@/lib/auth/admin-session';
import { AUTH_SECRET } from '@/testing/d1';

// ADR-306: passkey console tách hoàn toàn passkey user — bảng admin_passkeys
// không FK users; challenge purpose 'admin-register'/'admin-auth' không tiêu thụ
// được challenge của user flow và ngược ra.

const BASE = 'https://app.example.com';

function cookieLocals(db: D1Database): App.Locals {
  return { runtime: { env: testEnv({ DB: db, ADMIN_EMAIL: 'khoatran.payment@gmail.com' }) } } as unknown as App.Locals;
}

/** Request POST có Origin cùng host — assertSameOrigin đòi hỏi (ADR-037). */
function originRequest(path: string): Request {
  const url = `${BASE}${path}`;
  return new Request(url, { method: 'POST', headers: { origin: new URL(url).origin, 'cf-connecting-ip': '203.0.113.9' } });
}

describe('challenge purpose tách user ↔ admin', () => {
  it("challenge 'register' của USER không tiêu thụ được bởi 'admin-register'", async () => {
    const db = createAuthDb();
    const userChallenge = await createPasskeyChallenge(db, 'register', 'u1');
    await expect(consumeAdminPasskeyChallenge(db, userChallenge, 'admin-register')).resolves.toBe(false);
  });

  it("challenge 'admin-register' dùng được đúng một lần; user flow không tái sử dụng", async () => {
    const db = createAuthDb();
    const challenge = await createAdminPasskeyChallenge(db, 'admin-register');
    await expect(consumeAdminPasskeyChallenge(db, challenge, 'admin-register')).resolves.toBe(true);
    await expect(consumeAdminPasskeyChallenge(db, challenge, 'admin-register')).resolves.toBe(false); // single-use
    await expect(consumePasskeyChallenge(db, challenge, 'register')).resolves.toBeUndefined();
  });

  it("challenge 'auth' của user không tiêu thụ được bởi 'admin-auth'", async () => {
    const db = createAuthDb();
    const userChallenge = await createPasskeyChallenge(db, 'auth', null);
    await expect(consumeAdminPasskeyChallenge(db, userChallenge, 'admin-auth')).resolves.toBe(false);
  });
});

describe('admin_passkeys CRUD', () => {
  const publicKey = new Uint8Array([1, 2, 3, 4]);

  it('save → get roundtrip: public key base64url decode đúng, counter/transports', async () => {
    const db = createAuthDb();
    await saveAdminCredential(db, {
      credentialId: 'cred-1',
      publicKey,
      counter: 7,
      transports: ['internal'],
      deviceType: 'multiDevice',
      backedUp: true,
      name: 'Laptop',
    });
    await expect(adminHasPasskey(db)).resolves.toBe(true);
    const stored = await getAdminCredential(db, 'cred-1');
    expect(stored).not.toBeNull();
    expect(Array.from(stored!.publicKey)).toEqual([1, 2, 3, 4]);
    expect(stored!.counter).toBe(7);
    expect(stored!.transports).toEqual(['internal']);
  });

  it('touch cập nhật counter + last_used_at; delete xóa đúng row', async () => {
    const db = createAuthDb();
    await saveAdminCredential(db, {
      credentialId: 'cred-2',
      publicKey,
      counter: 0,
      deviceType: 'singleDevice',
      backedUp: false,
      name: null,
    });
    await touchAdminPasskey(db, 'cred-2', 3);
    const stored = await getAdminCredential(db, 'cred-2');
    expect(stored?.counter).toBe(3);
    const row = await db.prepare('SELECT last_used_at FROM admin_passkeys WHERE id = ?').bind('cred-2').first<{ last_used_at: string }>();
    expect(row?.last_used_at).not.toBeNull();
    await expect(deleteAdminPasskey(db, 'cred-2')).resolves.toBe(true);
    await expect(deleteAdminPasskey(db, 'cred-2')).resolves.toBe(false); // đã xóa
    await expect(adminHasPasskey(db)).resolves.toBe(false);
  });

  it('listAdminCredentialIds parse transports JSON; hash công khóa là base64url thuần', async () => {
    const db = createAuthDb();
    await saveAdminCredential(db, {
      credentialId: 'cred-3',
      publicKey,
      counter: 0,
      transports: ['usb', 'nfc'],
      deviceType: 'singleDevice',
      backedUp: false,
      name: 'YubiKey',
    });
    const ids = await listAdminCredentialIds(db);
    expect(ids).toEqual([{ id: 'cred-3', transports: ['usb', 'nfc'] }]);
    // public key lưu đúng chuẩn codec (không phải hex)
    const raw = await db.prepare('SELECT public_key FROM admin_passkeys WHERE id = ?').bind('cred-3').first<{ public_key: string }>();
    expect(raw?.public_key).toBe(toBase64Url(publicKey));
  });
});

// Route-level: các nhánh không cần ceremony WebAuthn thật
describe('routes passkey admin — nhánh lỗi', () => {
  it('login options: chưa có passkey nào → 404 no_passkey', async () => {
    const db = createAuthDb();
    const res = await loginOptions({
      request: originRequest('/api/admin/login/passkey/options'),
      locals: cookieLocals(db),
      url: new URL(`${BASE}/api/admin/login/passkey/options`),
    } as Parameters<typeof loginOptions>[0]);
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: 'no_passkey' });
  });

  it('login options: CÓ passkey → 200, options chứa allowCredentials', async () => {
    const db = createAuthDb();
    await saveAdminCredential(db, {
      credentialId: 'cred-login',
      publicKey: new Uint8Array([9, 9]),
      counter: 0,
      transports: ['internal'],
      deviceType: 'multiDevice',
      backedUp: true,
      name: 'Test',
    });
    const res = await loginOptions({
      request: originRequest('/api/admin/login/passkey/options'),
      locals: cookieLocals(db),
      url: new URL(`${BASE}/api/admin/login/passkey/options`),
    } as Parameters<typeof loginOptions>[0]);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { allowCredentials: { id: string; type: string; transports: string[] }[] };
    expect(body.allowCredentials).toEqual([{ id: 'cred-login', type: 'public-key', transports: ['internal'] }]);
  });

  it('register options: KHÔNG có cookie admin → 401', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies(); // chưa set cvm_admin
    const res = await registerOptions({
      request: originRequest('/api/admin/passkey/register/options'),
      locals: cookieLocals(db),
      url: new URL(`${BASE}/api/admin/passkey/register/options`),
      cookies,
    } as Parameters<typeof registerOptions>[0]);
    expect(res.status).toBe(401);
  });

  it('register options: cookie admin hợp lệ → 200 và challenge lưu purpose admin-register', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    cookies.set(ADMIN_SESSION_COOKIE, await createAdminSession(AUTH_SECRET));
    const res = await registerOptions({
      request: originRequest('/api/admin/passkey/register/options'),
      locals: cookieLocals(db),
      url: new URL(`${BASE}/api/admin/passkey/register/options`),
      cookies,
    } as Parameters<typeof registerOptions>[0]);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { challenge: string; user: { name: string } };
    expect(body.user.name).toBe('khoatran.payment@gmail.com');
    // Challenge tạo ra tiêu thụ được bởi đúng purpose admin-register
    await expect(consumeAdminPasskeyChallenge(db, body.challenge, 'admin-register')).resolves.toBe(true);
  });
});
