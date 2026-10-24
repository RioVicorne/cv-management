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
    expect(res.body.redirect).toBe('/wallet?next=%2Fdashboard');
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

  it('ADR-058: sai 5 lần từ 5 IP khác nhau → email bị khóa 429 (khóa theo email, không theo IP)', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    await registerVerified(db, createTestCookies());

    const attempt = (password: string, ip: string) =>
      handleEmailAction({
        action: 'login',
        payload: { email: EMAIL, password },
        request: testRequest(`${BASE}/api/auth/email/login`, ip),
        env: testEnv({ DB: db }),
        cookies,
      });

    // 5 lần sai, mỗi lần một IP — bucket IP riêng từng IP không bao giờ chạm trần
    for (let i = 1; i <= 5; i++) {
      const res = await attempt('sai-mat-khau-roi-123', `${i}.1.1.1`);
      expect(res.status).toBe(401);
    }
    // IP hoàn toàn mới + mật khẩu ĐÚNG vẫn bị chặn vì email đã khóa
    const blocked = await attempt(PASSWORD, '9.9.9.9');
    expect(blocked.status).toBe(429);
    expect(blocked.body).toMatchObject({ error: 'rate_limited' });

    // hết cửa sổ 15 phút → hết khóa, đăng nhập đúng xóa bucket fail
    await db
      .prepare("UPDATE auth_rate_limits SET reset_at = datetime('now', '-1 minute') WHERE bucket = ?")
      .bind(`login-fail:${EMAIL}`)
      .run();
    const ok = await attempt(PASSWORD, '9.9.9.9');
    expect(ok.status).toBe(200);
    const bucket = await db.prepare('SELECT attempts FROM auth_rate_limits WHERE bucket = ?').bind(`login-fail:${EMAIL}`).first<{ attempts: number }>();
    expect(bucket).toBeNull();
  });

  it('ADR-058: gõ nhầm vài lần rồi đúng → bucket fail bị xóa, người thật không tự khóa', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    await registerVerified(db, createTestCookies());

    const attempt = (password: string) =>
      handleEmailAction({
        action: 'login',
        payload: { email: EMAIL, password },
        request: testRequest(`${BASE}/api/auth/email/login`, '1.2.3.4'),
        env: testEnv({ DB: db }),
        cookies,
      });

    expect((await attempt('sai-lan-1-roi-123')).status).toBe(401);
    expect((await attempt('sai-lan-2-roi-123')).status).toBe(401);
    expect((await attempt(PASSWORD)).status).toBe(200); // đúng → clear bucket
    // 4 lần sai nữa (đếm lại từ 0) → 4 < 5, chưa khóa
    for (let i = 0; i < 4; i++) await attempt('sai-tiep-di-123');
    expect((await attempt(PASSWORD)).status).toBe(200);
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

describe('handleEmailAction — dev fallback chưa cấu hình Resend', () => {
  const LOCAL = 'http://localhost:4321';
  let logSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => {
    logSpy.mockRestore();
  });

  const devEnv = { RESEND_API_KEY: undefined, AUTH_EMAIL_FROM: undefined, AUTH_BASE_URL: undefined };

  function callLocal(db: D1Database, cookies: AstroCookies, name: 'register' | 'forgot', payload: Record<string, unknown>) {
    return handleEmailAction({
      action: name,
      payload,
      request: testRequest(`${LOCAL}/api/auth/email/${name}`),
      env: testEnv({ DB: db, ...devEnv }),
      cookies,
    });
  }

  function tokenFromLogs(): string {
    const logged = logSpy.mock.calls.map((args) => args.join(' ')).join('\n');
    return logged.match(/token=([a-f0-9]{64})/)![1];
  }

  it('register trên localhost → 202, không gọi Resend, link xác minh in ra console', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    const res = await callLocal(db, cookies, 'register', { email: EMAIL, password: PASSWORD });

    expect(res.status).toBe(202);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(logSpy).toHaveBeenCalledTimes(1);
    const logged = logSpy.mock.calls.map((args) => args.join(' ')).join('\n');
    expect(logged).toContain(`${LOCAL}/api/auth/email/verify?token=`);
    const token = await db.prepare('SELECT purpose FROM auth_tokens').first<{ purpose: string }>();
    expect(token).toMatchObject({ purpose: 'verify_email' });

    // Link in console dùng được thật: verifyEmailToken xác minh thành công
    expect(await verifyEmailToken(db, tokenFromLogs())).not.toBeNull();
  });

  it('forgot trên localhost → 202, link đặt lại mật khẩu in ra console', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    await callLocal(db, cookies, 'register', { email: EMAIL, password: PASSWORD });
    await db.prepare('UPDATE user_emails SET verified_at = datetime(\'now\') WHERE email = ?').bind(EMAIL).run();
    const res = await callLocal(db, cookies, 'forgot', { email: EMAIL });

    expect(res.status).toBe(202);
    expect(fetchMock).not.toHaveBeenCalled();
    const lastLog = logSpy.mock.calls.at(-1)!.join(' ');
    expect(lastLog).toContain(`${LOCAL}/login?mode=reset&token=`);
    expect(lastLog.match(/token=([a-f0-9]{64})/)![1]).toMatch(/^[a-f0-9]{64}$/);
  });

  it('chưa cấu hình trên origin deploy → vẫn 503 email_not_configured', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    const res = await handleEmailAction({
      action: 'register',
      payload: { email: EMAIL, password: PASSWORD },
      request: testRequest(`${BASE}/api/auth/email/register`),
      env: testEnv({ DB: db, ...devEnv }),
      cookies,
    });

    expect(res.status).toBe(503);
    expect(res.body.error).toBe('email_not_configured');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(logSpy).not.toHaveBeenCalled();
  });

  it('console mode ưu tiên AUTH_BASE_URL khi có', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    await handleEmailAction({
      action: 'register',
      payload: { email: EMAIL, password: PASSWORD },
      request: testRequest(`${LOCAL}/api/auth/email/register`),
      env: testEnv({ DB: db, ...devEnv, AUTH_BASE_URL: 'http://127.0.0.1:8787' }),
      cookies,
    });

    const logged = logSpy.mock.calls.map((args) => args.join(' ')).join('\n');
    expect(logged).toContain('http://127.0.0.1:8787/api/auth/email/verify?token=');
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
