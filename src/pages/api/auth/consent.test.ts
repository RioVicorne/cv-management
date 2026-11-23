import { describe, expect, it } from 'vitest';
import { AUTH_SECRET, createAuthDb, createTestCookies, testEnv, type TestCookies } from '@/testing/d1';
import { createPendingOAuthToken, OAUTH_PENDING_COOKIE } from '@/lib/auth/oauth-consent';
import { SESSION_COOKIE } from '@/lib/auth/session';
import { POST as consent } from './consent';

// ADR-347: màn đồng ý của người dùng CHƯA có tài khoản (đăng nhập Google/GitHub lần
// đầu). Callback chỉ giữ hồ sơ trong cookie tạm ký; endpoint này mới tạo tài khoản.

const BASE = 'https://app.example.com';
const IDENT = {
  provider: 'github' as const,
  subject: 'gh-77',
  email: 'new@example.com',
  name: 'New User',
  avatarUrl: null,
  profileJson: '{"login":"anhnv"}',
};

function ctx(db: D1Database, jar: TestCookies, body: unknown, origin = BASE) {
  return {
    locals: { runtime: { env: testEnv({ DB: db, AUTH_SECRET }) } },
    cookies: jar.cookies,
    request: new Request(`${BASE}/api/auth/consent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin, 'cf-connecting-ip': '203.0.113.9' },
      body: JSON.stringify(body),
    }),
    url: new URL(`${BASE}/api/auth/consent`),
  } as unknown as Parameters<typeof consent>[0];
}

async function withPending(db: D1Database, redirect = '/dashboard'): Promise<TestCookies> {
  const jar = createTestCookies();
  jar.store.set(OAUTH_PENDING_COOKIE, await createPendingOAuthToken(AUTH_SECRET, { identity: IDENT, redirect }));
  return jar;
}

async function count(db: D1Database, table: string): Promise<number> {
  const row = await db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>();
  return row?.n ?? 0;
}

async function expectNothingCreated(db: D1Database): Promise<void> {
  for (const table of ['users', 'auth_identities', 'user_emails', 'credit_transactions', 'sessions']) {
    expect(await count(db, table), table).toBe(0);
  }
}

describe('POST /api/auth/consent (ADR-347)', () => {
  it('từ chối → không tạo gì, xoá cookie tạm, về trang chủ', async () => {
    const db = createAuthDb();
    const jar = await withPending(db);
    const res = await consent(ctx(db, jar, { accept: false }));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ redirect: '/' });
    expect(jar.store.has(OAUTH_PENDING_COOKIE)).toBe(false);
    await expectNothingCreated(db);
  });

  it('không có cookie tạm (gõ thẳng API) → 400 state_invalid', async () => {
    const db = createAuthDb();
    const res = await consent(ctx(db, createTestCookies(), { accept: true }));
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toMatchObject({ error: 'state_invalid' });
    await expectNothingCreated(db);
  });

  it('cookie tạm bị sửa / sai secret / không phải JSON body → 400, không tạo gì', async () => {
    const db = createAuthDb();
    const jar = await withPending(db);
    const [body, sig] = jar.store.get(OAUTH_PENDING_COOKIE)!.split('.');
    jar.store.set(OAUTH_PENDING_COOKIE, `${body.slice(0, -3)}aaa.${sig}`);
    const tampered = await consent(ctx(db, jar, { accept: true }));
    expect(tampered.status).toBe(400);
    await expect(tampered.json()).resolves.toMatchObject({ error: 'state_invalid' });

    const jar2 = createTestCookies();
    jar2.store.set(OAUTH_PENDING_COOKIE, await createPendingOAuthToken('secret-khac', { identity: IDENT, redirect: '/dashboard' }));
    const wrongSecret = await consent(ctx(db, jar2, { accept: true }));
    expect(wrongSecret.status).toBe(400);

    const jar3 = await withPending(db);
    const notJson = await consent({
      ...ctx(db, jar3, undefined),
      request: new Request(`${BASE}/api/auth/consent`, { method: 'POST', headers: { origin: BASE, 'content-type': 'text/plain' }, body: 'accept=true' }),
    } as unknown as Parameters<typeof consent>[0]);
    expect(notJson.status).toBe(415);
    // cookie tạm bị xoá ngay khi đọc — không giữ lại hồ sơ sau request lỗi
    expect(jar.store.has(OAUTH_PENDING_COOKIE)).toBe(false);
    await expectNothingCreated(db);
  });

  it('Origin khác → 403, không tạo gì', async () => {
    const db = createAuthDb();
    const jar = await withPending(db);
    const res = await consent(ctx(db, jar, { accept: true }, 'https://evil.example'));
    expect(res.status).toBe(403);
    await expectNothingCreated(db);
  });

  it('đồng ý → tạo đúng 1 tài khoản + phiên, cookie tạm xoá, user mới về /wallet giữ ?next', async () => {
    const db = createAuthDb();
    const jar = await withPending(db, '/upgrade?pack=pack_10');
    const res = await consent(ctx(db, jar, { accept: true }));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ redirect: '/wallet?next=%2Fupgrade%3Fpack%3Dpack_10' });

    expect(jar.store.has(OAUTH_PENDING_COOKIE)).toBe(false);
    const rawSession = jar.store.get(SESSION_COOKIE);
    expect(rawSession).toEqual(expect.any(String));
    const user = await db.prepare("SELECT id, primary_auth_key, email FROM users WHERE primary_auth_key = 'github:gh-77'").first<{ id: string; email: string }>();
    expect(user?.email).toBe('new@example.com');
    expect(await count(db, 'users')).toBe(1);
    expect(await count(db, 'credit_transactions')).toBe(1);
    // Phiên lưu SHA-256 của session id (ADR-036), đúng user vừa tạo
    const session = await db.prepare('SELECT user_id FROM sessions').first<{ user_id: string }>();
    expect(session?.user_id).toBe(user?.id);
  });

  it('cookie tạm dùng một lần: gửi lại chấp nhận → 400 và không có user thứ 2', async () => {
    const db = createAuthDb();
    const jar = await withPending(db);
    expect((await consent(ctx(db, jar, { accept: true }))).status).toBe(200);
    const again = await consent(ctx(db, jar, { accept: true }));
    expect(again.status).toBe(400);
    expect(await count(db, 'users')).toBe(1);
  });

  it('giữa lúc chờ đồng ý email đã có tài khoản → chấp nhận chỉ gắn identity, về đích đã lưu', async () => {
    const db = createAuthDb();
    const jar = await withPending(db, '/dashboard');
    const otpUserId = crypto.randomUUID();
    await db.batch([
      db.prepare("INSERT INTO users (id, primary_auth_key, email, name, onboarded) VALUES (?, 'email:new@example.com', 'new@example.com', 'OTP User', 1)").bind(otpUserId),
      db.prepare("INSERT INTO user_emails (email, user_id, verified_at) VALUES ('new@example.com', ?, datetime('now'))").bind(otpUserId),
    ]);
    const res = await consent(ctx(db, jar, { accept: true }));
    await expect(res.json()).resolves.toEqual({ redirect: '/dashboard' });
    expect(await count(db, 'users')).toBe(1);
    const linked = await db.prepare("SELECT user_id FROM auth_identities WHERE provider = 'github' AND subject = 'gh-77'").first<{ user_id: string }>();
    expect(linked?.user_id).toBe(otpUserId);
  });

  it('redirect trong cookie tạm là URL ngoài (payload bị lộ/đổi) → vẫn chỉ về path nội bộ', async () => {
    const db = createAuthDb();
    // Dựng token hợp lệ với redirect xấu — như nếu có lỗi ở phía callback
    const jar = await withPending(db, '//evil.example');
    const [body, sig] = jar.store.get(OAUTH_PENDING_COOKIE)!.split('.');
    jar.store.set(OAUTH_PENDING_COOKIE, `${body}.${sig}`);
    const res = await consent(ctx(db, jar, { accept: true }));
    // sanitizeRedirect chặn protocol-relative URL → về mặc định /dashboard
    await expect(res.json()).resolves.toEqual({ redirect: '/wallet?next=%2Fdashboard' });
  });
});
