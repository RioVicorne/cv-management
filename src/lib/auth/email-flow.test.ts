import type { AstroCookies } from 'astro';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleEmailAction, verifyEmailToken } from '@/lib/auth/email-flow';
import { verifyPassword } from '@/lib/auth/password';
import { createSession } from '@/lib/auth/session';
import { createAuthDb, createTestCookies, testEnv, testRequest, type TestCookies } from '@/testing/d1';

const BASE = 'https://app.example.com';
const EMAIL = 'buyer@example.com';
const PASSWORD = 'mat-khau-an-toan-123';
const NEW_PASSWORD = 'mat-khau-moi-bao-mat-456';

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: 'email_test' }), { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

/** body HTML của các email đã "gửi" qua mock fetch (Resend). */
function sentEmailBodies(): string[] {
  return (fetchMock.mock.calls as Array<[unknown, { body: string }]>)
    .map(([, init]) => JSON.parse(init.body) as { html: string })
    .map((parsed) => parsed.html);
}
function tokenFromLastEmail(): string {
  return sentEmailBodies().at(-1)!.match(/token=([a-f0-9]{64})/)![1];
}

function call(db: D1Database, cookies: AstroCookies, name: 'register' | 'login' | 'forgot' | 'reset', payload: Record<string, unknown>) {
  return handleEmailAction({ action: name, payload, request: testRequest(`${BASE}/api/auth/email/${name}`), env: testEnv({ DB: db }), cookies });
}

async function registerVerified(db: D1Database, cookies: TestCookies, email = EMAIL): Promise<void> {
  await call(db, cookies.cookies, 'register', { email, password: PASSWORD });
  await db.prepare('UPDATE user_emails SET verified_at = datetime(\'now\') WHERE email = ?').bind(email).run();
}

describe('handleEmailAction — register', () => {
  it('tạo user + identity email + email chưa verify, gửi link xác minh', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    const res = await call(db, cookies, 'register', { email: EMAIL, password: PASSWORD });

    expect(res.status).toBe(202);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const user = await db.prepare('SELECT id, password_hash, primary_auth_key, onboarded FROM users WHERE email = ?').bind(EMAIL)
      .first<{ id: string; password_hash: string | null; primary_auth_key: string; onboarded: number }>();
    expect(user?.primary_auth_key).toBe(`email:${EMAIL}`);
    expect(user?.onboarded).toBe(0);
    expect(await verifyPassword(PASSWORD, user?.password_hash ?? null)).toBe(true);
    const identity = await db.prepare("SELECT user_id FROM auth_identities WHERE provider = 'email' AND subject = ?").bind(EMAIL).first<{ user_id: string }>();
    expect(identity?.user_id).toBe(user?.id);
    const emailRow = await db.prepare('SELECT verified_at FROM user_emails WHERE email = ?').bind(EMAIL).first<{ verified_at: string | null }>();
    expect(emailRow?.verified_at).toBeNull();
    const token = await db.prepare('SELECT purpose, used_at FROM auth_tokens WHERE user_id = ?').bind(user?.id).first<{ purpose: string; used_at: string | null }>();
    expect(token).toMatchObject({ purpose: 'verify_email', used_at: null });
  });

  it('email chưa verify đăng ký lại → gửi lại link (202), không nhân bản user', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    await call(db, cookies, 'register', { email: EMAIL, password: PASSWORD });
    const res = await call(db, cookies, 'register', { email: EMAIL, password: PASSWORD });
    expect(res.status).toBe(202);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const count = await db.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>();
    expect(count?.n).toBe(1);
  });

  it('email đã verify → 409, không gửi email', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    await registerVerified(db, { cookies } as TestCookies);
    const res = await call(db, cookies, 'register', { email: EMAIL, password: PASSWORD });
    expect(res.status).toBe(409);
    expect(fetchMock).toHaveBeenCalledTimes(1); // chỉ lần register đầu
  });

  it('payload không hợp lệ → 400', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    expect((await call(db, cookies, 'register', { email: 'not-an-email', password: PASSWORD })).status).toBe(400);
    expect((await call(db, cookies, 'register', { email: EMAIL, password: 'ngan' })).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('Resend lỗi → ném lỗi (route trả 503) và token bị xóa sạch', async () => {
    fetchMock = vi.fn(async () => new Response('boom', { status: 500 }));
    vi.stubGlobal('fetch', fetchMock);
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    await expect(call(db, cookies, 'register', { email: EMAIL, password: PASSWORD })).rejects.toThrow(/Resend/);
    const tokens = await db.prepare('SELECT COUNT(*) AS n FROM auth_tokens').first<{ n: number }>();
    expect(tokens?.n).toBe(0);
  });
});

describe('handleEmailAction — login', () => {
  it('chưa verify → 401', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    await call(db, cookies, 'register', { email: EMAIL, password: PASSWORD });
    const res = await call(db, cookies, 'login', { email: EMAIL, password: PASSWORD });
    expect(res.status).toBe(401);
  });

  it('sai mật khẩu → 401', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    await registerVerified(db, createTestCookies());
    const res = await call(db, cookies, 'login', { email: EMAIL, password: 'sai-mat-khau-ro rang' });
    expect(res.status).toBe(401);
  });

  it('đúng sau verify → 200, tạo session, set cookie, redirect onboarding khi chưa onboarded', async () => {
    const db = createAuthDb();
    const { cookies, store } = createTestCookies();
    await registerVerified(db, { cookies, store });
    const res = await call(db, cookies, 'login', { email: EMAIL, password: PASSWORD });

    expect(res.status).toBe(200);
    expect(res.body.redirect).toBe('/onboarding?next=%2Fdashboard');
    const sessions = await db.prepare('SELECT COUNT(*) AS n FROM sessions').first<{ n: number }>();
    expect(sessions?.n).toBe(1);
    expect(store.get('cvm_session')).toMatch(/^[a-f0-9]{64}$/);
  });

  it('đã onboarded + ?redirect → về đúng target sau sanitize', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    await registerVerified(db, createTestCookies());
    await db.prepare('UPDATE users SET onboarded = 1 WHERE email = ?').bind(EMAIL).run();
    const res = await call(db, cookies, 'login', { email: EMAIL, password: PASSWORD, redirect: '/jobs' });
    expect(res.body.redirect).toBe('/jobs');
    // redirect ngoài nội bộ bị sanitize về mặc định
    const res2 = await call(db, cookies, 'login', { email: EMAIL, password: PASSWORD, redirect: '//evil.example' });
    expect(res2.body.redirect).toBe('/dashboard');
  });
});

describe('handleEmailAction — forgot/reset', () => {
  it('email lạ → 202 enumeration-safe, không gửi gì', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    const res = await call(db, cookies, 'forgot', { email: 'ghost@example.com' });
    expect(res.status).toBe(202);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reset bằng token hợp lệ → đổi mật khẩu + thu hồi mọi session, token chấm dứt', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    await registerVerified(db, createTestCookies());
    const userId = (await db.prepare('SELECT id FROM users WHERE email = ?').bind(EMAIL).first<{ id: string }>())!.id;
    // user đang có 1 session đang chạy (thiết bị cũ)
    await createSession(db, userId);

    await call(db, cookies, 'forgot', { email: EMAIL });
    const token = tokenFromLastEmail();
    const res = await call(db, cookies, 'reset', { token, password: NEW_PASSWORD });

    expect(res.status).toBe(200);
    const user = await db.prepare('SELECT password_hash FROM users WHERE id = ?').bind(userId).first<{ password_hash: string }>();
    expect(await verifyPassword(NEW_PASSWORD, user?.password_hash ?? null)).toBe(true);
    const sessions = await db.prepare('SELECT COUNT(*) AS n FROM sessions').first<{ n: number }>();
    expect(sessions?.n).toBe(0);
    const tokenRow = await db.prepare('SELECT used_at FROM auth_tokens WHERE token_hash = ?').bind(await (await import('@/lib/auth/tokens')).hashAuthToken(token)).first<{ used_at: string | null }>();
    expect(tokenRow?.used_at).not.toBeNull();

    // token đã dùng → 400
    expect((await call(db, cookies, 'reset', { token, password: NEW_PASSWORD })).status).toBe(400);
  });

  it('token hỏng/hết hạn → 400', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    expect((await call(db, cookies, 'reset', { token: 'z'.repeat(64), password: NEW_PASSWORD })).status).toBe(400);
    expect((await call(db, cookies, 'reset', { token: 'a'.repeat(64), password: NEW_PASSWORD })).status).toBe(400);
  });
});

describe('verifyEmailToken', () => {
  it('xác minh email, đánh dấu token đã dùng; dùng lại → null', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    await call(db, cookies, 'register', { email: EMAIL, password: PASSWORD });
    const token = tokenFromLastEmail();

    const userId = await verifyEmailToken(db, token);
    expect(userId).toBeTruthy();
    const emailRow = await db.prepare('SELECT verified_at FROM user_emails WHERE email = ?').bind(EMAIL).first<{ verified_at: string | null }>();
    expect(emailRow?.verified_at).not.toBeNull();
    expect(await verifyEmailToken(db, token)).toBeNull();
  });
});
