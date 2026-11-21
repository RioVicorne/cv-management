import type { AstroCookies } from 'astro';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleEmailAction, type EmailAction } from '@/lib/auth/email-flow';
import { hashAuthToken } from '@/lib/auth/tokens';
import { hmacHex } from '@/lib/auth/codec';
import { AUTH_SECRET } from '@/testing/d1';
import { createAuthDb, createTestCookies, testEnv, testRequest, type TestCookies } from '@/testing/d1';

// ADR-293: passwordless — register/login đều gửi OTP, verify-otp tiêu thụ mã → session.

const BASE = 'https://app.example.com';
const EMAIL = 'buyer@example.com';

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: 'email_test' }), { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

/** Payload các email đã "gửi" qua mock fetch (Resend). */
function sentEmails(): Array<{ subject: string; html: string }> {
  return (fetchMock.mock.calls as Array<[unknown, { body: string }]>)
    .map(([, init]) => JSON.parse(init.body) as { subject: string; html: string });
}
/** Mã OTP 6 số trong email gần nhất (khối mã render dạng `>123456<`). */
function codeFromLastEmail(): string {
  return sentEmails().at(-1)!.html.match(/>(\d{6})</)![1];
}
/** Một mã 6 số chắc chắn khác `code`. */
function otherCode(code: string): string {
  return String((Number(code) + 1) % 1_000_000).padStart(6, '0');
}

function call(db: D1Database, cookies: AstroCookies, name: EmailAction, payload: Record<string, unknown>, ip?: string) {
  return handleEmailAction({ action: name, payload, request: testRequest(`${BASE}/api/auth/email/${name}`, ip), env: testEnv({ DB: db }), cookies });
}

async function userIdOf(db: D1Database, email = EMAIL): Promise<string> {
  return (await db.prepare('SELECT id FROM users WHERE email = ?').bind(email).first<{ id: string }>())!.id;
}

async function registerVerified(db: D1Database, cookies: TestCookies, email = EMAIL): Promise<void> {
  await call(db, cookies.cookies, 'register', { email });
  await db.prepare('UPDATE user_emails SET verified_at = datetime(\'now\') WHERE email = ?').bind(email).run();
}

describe('handleEmailAction — register (passwordless)', () => {
  it('tạo user KHÔNG mật khẩu + identity email + email chưa verify, gửi mã OTP 6 số (không còn link)', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    const res = await call(db, cookies, 'register', { email: EMAIL });

    expect(res.status).toBe(202);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const user = await db.prepare('SELECT id, primary_auth_key, onboarded FROM users WHERE email = ?').bind(EMAIL)
      .first<{ id: string; primary_auth_key: string; onboarded: number }>();
    expect(user?.primary_auth_key).toBe(`email:${EMAIL}`);
    expect(user?.onboarded).toBe(0);
    const identity = await db.prepare("SELECT user_id FROM auth_identities WHERE provider = 'email' AND subject = ?").bind(EMAIL).first<{ user_id: string }>();
    expect(identity?.user_id).toBe(user?.id);
    const emailRow = await db.prepare('SELECT verified_at FROM user_emails WHERE email = ?').bind(EMAIL).first<{ verified_at: string | null }>();
    expect(emailRow?.verified_at).toBeNull();

    const mail = sentEmails()[0];
    expect(mail.subject).toBe('Mã xác minh Việc Nhanh AI');
    expect(mail.html).not.toContain('href=');
    const code = codeFromLastEmail();
    // D1 chỉ lưu hash CÓ KHÓA của mã (F26/ADR-210: HMAC AUTH_SECRET, tiền tố 'otp.v1:')
    // — không còn là sha256(userId:code) không khóa (offline brute-force được khi đọc D1)
    const token = await db.prepare(
      `SELECT token_hash, purpose, used_at,
        expires_at > datetime('now', '+9 minutes') AND expires_at <= datetime('now', '+10 minutes') AS ttl_ok
       FROM auth_tokens WHERE user_id = ?`
    ).bind(user?.id).first<{ token_hash: string; purpose: string; used_at: string | null; ttl_ok: number }>();
    expect(token).toMatchObject({ purpose: 'verify_email', used_at: null, ttl_ok: 1 });
    expect(token?.token_hash).toBe(await hmacHex(AUTH_SECRET, `otp.v1:${user?.id}:${code}`));
    // regression F26: hash MỚI phải khác công thức cũ không khóa
    expect(token?.token_hash).not.toBe(await hashAuthToken(`${user?.id}:${code}`));
  });

  it('email chưa verify đăng ký lại → gửi mã mới (202), mã cũ bị thay, không nhân bản user', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    await call(db, cookies, 'register', { email: EMAIL });
    const res = await call(db, cookies, 'register', { email: EMAIL });
    expect(res.status).toBe(202);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const count = await db.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>();
    expect(count?.n).toBe(1);
    const userId = await userIdOf(db);
    const rows = (await db.prepare('SELECT token_hash FROM auth_tokens WHERE user_id = ?').bind(userId).all<{ token_hash: string }>()).results;
    expect(rows).toHaveLength(1);
    expect(rows[0].token_hash).toBe(await hmacHex(AUTH_SECRET, `otp.v1:${userId}:${codeFromLastEmail()}`));
  });

  it('email đã verify → 409 email_exists, không gửi email', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    await registerVerified(db, { cookies } as TestCookies);
    const res = await call(db, cookies, 'register', { email: EMAIL });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('email_exists');
    expect(fetchMock).toHaveBeenCalledTimes(1); // chỉ lần register đầu
  });

  it('email không hợp lệ → 400', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    expect((await call(db, cookies, 'register', { email: 'not-an-email' })).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('Resend lỗi → ném lỗi (route trả 503) và token bị xóa sạch', async () => {
    fetchMock = vi.fn(async () => new Response('boom', { status: 500 }));
    vi.stubGlobal('fetch', fetchMock);
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    await expect(call(db, cookies, 'register', { email: EMAIL })).rejects.toThrow(/Resend/);
    const tokens = await db.prepare('SELECT COUNT(*) AS n FROM auth_tokens').first<{ n: number }>();
    expect(tokens?.n).toBe(0);
  });
});

describe('handleEmailAction — login (gửi OTP — ADR-293)', () => {
  it('user đã verify → 202 + email "Mã đăng nhập"; mã dùng verify-otp → session', async () => {
    const db = createAuthDb();
    const { cookies, store } = createTestCookies();
    await registerVerified(db, { cookies, store });

    const res = await call(db, cookies, 'login', { email: EMAIL });
    expect(res.status).toBe(202);
    expect(fetchMock).toHaveBeenCalledTimes(2); // 1 register seed + 1 login
    expect(sentEmails().at(-1)!.subject).toBe('Mã đăng nhập Việc Nhanh AI');
    const code = codeFromLastEmail();
    const userId = await userIdOf(db);
    const token = await db.prepare('SELECT token_hash, purpose FROM auth_tokens WHERE user_id = ?').bind(userId).first();
    expect(token?.token_hash).toBe(await hmacHex(AUTH_SECRET, `otp.v1:${userId}:${code}`));

    const verified = await call(db, cookies, 'verify-otp', { email: EMAIL, code });
    expect(verified.status).toBe(200);
    expect(store.get('cvm_session')).toMatch(/^[a-f0-9]{64}$/);
  });

  it('user CHƯA verify → gửi mã xác minh; verify-otp xác minh email + vào app luôn', async () => {
    const db = createAuthDb();
    const { cookies, store } = createTestCookies();
    await call(db, cookies, 'register', { email: EMAIL }); // chưa verify

    const res = await call(db, cookies, 'login', { email: EMAIL });
    expect(res.status).toBe(202);
    expect(sentEmails().at(-1)!.subject).toBe('Mã xác minh Việc Nhanh AI');
    const verified = await call(db, cookies, 'verify-otp', { email: EMAIL, code: codeFromLastEmail() });
    expect(verified.status).toBe(200);
    const emailRow = await db.prepare('SELECT verified_at FROM user_emails WHERE email = ?').bind(EMAIL).first<{ verified_at: string | null }>();
    expect(emailRow?.verified_at).not.toBeNull();
    expect(store.has('cvm_session')).toBe(true);
  });

  it('email chưa có tài khoản → 404 email_not_found, không gửi email', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    const res = await call(db, cookies, 'login', { email: 'ghost@example.com' });
    expect(res).toMatchObject({ status: 404, body: { error: 'email_not_found' } });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('email không hợp lệ → 400', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    expect((await call(db, cookies, 'login', { email: 'nope' })).status).toBe(400);
  });

  it('thiếu cấu hình Resend trên origin deploy → 503 email_not_configured (login giờ cũng gửi email)', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    const res = await handleEmailAction({
      action: 'login',
      payload: { email: EMAIL },
      request: testRequest(`${BASE}/api/auth/email/login`),
      env: testEnv({ DB: db, RESEND_API_KEY: undefined, AUTH_EMAIL_FROM: undefined }),
      cookies,
    });
    expect(res).toMatchObject({ status: 503, body: { error: 'email_not_configured' } });
  });
});

describe('handleEmailAction — verify-otp (thống nhất: mã đúng = chứng minh mailbox = session)', () => {
  it('đúng mã sau đăng ký → xác minh email, tạo session + cookie, redirect onboarding; mã chỉ dùng 1 lần', async () => {
    const db = createAuthDb();
    const { cookies, store } = createTestCookies();
    await call(db, cookies, 'register', { email: EMAIL });
    const code = codeFromLastEmail();

    const res = await call(db, cookies, 'verify-otp', { email: EMAIL, code });
    expect(res.status).toBe(200);
    expect(res.body.redirect).toBe('/wallet?next=%2Fdashboard');
    expect(store.get('cvm_session')).toMatch(/^[a-f0-9]{64}$/);
    const sessions = await db.prepare('SELECT COUNT(*) AS n FROM sessions').first<{ n: number }>();
    expect(sessions?.n).toBe(1);
    const emailRow = await db.prepare('SELECT verified_at FROM user_emails WHERE email = ?').bind(EMAIL).first<{ verified_at: string | null }>();
    expect(emailRow?.verified_at).not.toBeNull();
    const token = await db.prepare('SELECT used_at FROM auth_tokens WHERE user_id = ?').bind(await userIdOf(db)).first<{ used_at: string | null }>();
    expect(token?.used_at).not.toBeNull();

    // Dùng lại mã → 400 invalid_code
    const replay = await call(db, cookies, 'verify-otp', { email: EMAIL, code });
    expect(replay).toMatchObject({ status: 400, body: { error: 'invalid_code' } });
  });

  it('user đã verify (đăng nhập) → KHÔNG đụng mốc verified_at cũ, session mới tạo bình thường', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    await registerVerified(db, createTestCookies());
    const oldVerified = await db.prepare('SELECT verified_at FROM user_emails WHERE email = ?').bind(EMAIL).first<{ verified_at: string }>();
    await db.prepare("UPDATE user_emails SET verified_at = '2026-01-01 00:00:00' WHERE email = ?").bind(EMAIL).run();

    await call(db, cookies, 'login', { email: EMAIL });
    const res = await call(db, cookies, 'verify-otp', { email: EMAIL, code: codeFromLastEmail() });
    expect(res.status).toBe(200);
    const emailRow = await db.prepare('SELECT verified_at FROM user_emails WHERE email = ?').bind(EMAIL).first<{ verified_at: string }>();
    expect(emailRow?.verified_at).toBe('2026-01-01 00:00:00'); // COALESCE giữ mốc cũ
    expect(oldVerified).toBeTruthy();
  });

  it('sai mã → 400 invalid_code, email vẫn chưa xác minh, không tạo session', async () => {
    const db = createAuthDb();
    const { cookies, store } = createTestCookies();
    await call(db, cookies, 'register', { email: EMAIL });
    const res = await call(db, cookies, 'verify-otp', { email: EMAIL, code: otherCode(codeFromLastEmail()) });

    expect(res).toMatchObject({ status: 400, body: { error: 'invalid_code' } });
    const emailRow = await db.prepare('SELECT verified_at FROM user_emails WHERE email = ?').bind(EMAIL).first<{ verified_at: string | null }>();
    expect(emailRow?.verified_at).toBeNull();
    expect(store.has('cvm_session')).toBe(false);
  });

  it('email lạ / mã hết hạn → cùng 400 invalid_code (không lộ lý do)', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    const ghost = await call(db, cookies, 'verify-otp', { email: 'ghost@example.com', code: '123456' });
    expect(ghost).toMatchObject({ status: 400, body: { error: 'invalid_code' } });

    await call(db, cookies, 'register', { email: EMAIL });
    const code = codeFromLastEmail();
    await db.prepare("UPDATE auth_tokens SET expires_at = datetime('now', '-1 minute')").run();
    const expired = await call(db, cookies, 'verify-otp', { email: EMAIL, code });
    expect(expired).toMatchObject({ status: 400, body: ghost.body });
  });

  it('ADR-058/186: sai 5 lần từ 5 IP → email bị khóa 429 kể cả mã đúng; gửi mã mới không mở khóa sớm', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    await call(db, cookies, 'register', { email: EMAIL });
    const code = codeFromLastEmail();

    for (let i = 1; i <= 5; i++) {
      const res = await call(db, cookies, 'verify-otp', { email: EMAIL, code: otherCode(code) }, `${i}.1.1.1`);
      expect(res.status).toBe(400);
    }
    const blocked = await call(db, cookies, 'verify-otp', { email: EMAIL, code }, '9.9.9.9');
    expect(blocked).toMatchObject({ status: 429, body: { error: 'rate_limited' } });

    // Gửi lại mã vẫn bị khóa với mã mới
    await call(db, cookies, 'register', { email: EMAIL });
    const fresh = codeFromLastEmail();
    expect((await call(db, cookies, 'verify-otp', { email: EMAIL, code: fresh }, '9.9.9.9')).status).toBe(429);

    // Hết cửa sổ 15 phút → mã mới dùng được, bucket fail bị xóa
    await db.prepare("UPDATE auth_rate_limits SET reset_at = datetime('now', '-1 minute') WHERE bucket = ?").bind(`otp-fail:${EMAIL}`).run();
    expect((await call(db, cookies, 'verify-otp', { email: EMAIL, code: fresh }, '9.9.9.9')).status).toBe(200);
    const bucket = await db.prepare('SELECT attempts FROM auth_rate_limits WHERE bucket = ?').bind(`otp-fail:${EMAIL}`).first();
    expect(bucket).toBeNull();
  });

  it('đã onboarded + ?redirect → về đúng target sau sanitize', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    await registerVerified(db, createTestCookies());
    await db.prepare('UPDATE users SET onboarded = 1 WHERE email = ?').bind(EMAIL).run();
    await call(db, cookies, 'login', { email: EMAIL });
    const res = await call(db, cookies, 'verify-otp', { email: EMAIL, code: codeFromLastEmail(), redirect: '//evil.example' });
    expect(res.body.redirect).toBe('/dashboard');
  });

  it('ADR-153: tài khoản bị khóa → 403 account_locked, không set cookie', async () => {
    const db = createAuthDb();
    const { cookies, store } = createTestCookies();
    await call(db, cookies, 'register', { email: EMAIL });
    await db.prepare("UPDATE users SET status = 'locked' WHERE email = ?").bind(EMAIL).run();
    const res = await call(db, cookies, 'verify-otp', { email: EMAIL, code: codeFromLastEmail() });
    expect(res).toMatchObject({ status: 403, body: { error: 'account_locked' } });
    expect(store.has('cvm_session')).toBe(false);
  });

  it('payload thiếu/sai định dạng → 400 invalid_input', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    for (const payload of [
      { email: EMAIL, code: '12345' },
      { email: EMAIL, code: 'abcdef' },
      { code: '123456' },
      { email: EMAIL },
    ]) {
      expect((await call(db, cookies, 'verify-otp', payload)).body.error).toBe('invalid_input');
    }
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

  function callLocal(db: D1Database, cookies: AstroCookies, name: EmailAction, payload: Record<string, unknown>) {
    return handleEmailAction({
      action: name,
      payload,
      request: testRequest(`${LOCAL}/api/auth/email/${name}`),
      env: testEnv({ DB: db, ...devEnv }),
      cookies,
    });
  }

  function codeFromLastLog(): string {
    return logSpy.mock.calls.at(-1)!.join(' ').match(/: (\d{6})$/)![1];
  }

  it('register trên localhost → 202, không gọi Resend, mã OTP in ra console và dùng được thật', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    const res = await callLocal(db, cookies, 'register', { email: EMAIL });

    expect(res.status).toBe(202);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(logSpy).toHaveBeenCalledTimes(1);
    expect(logSpy.mock.calls[0].join(' ')).toContain(`mã xác minh email cho ${EMAIL}`);

    const verified = await callLocal(db, cookies, 'verify-otp', { email: EMAIL, code: codeFromLastLog() });
    expect(verified.status).toBe(200);
  });

  it('login trên localhost → 202, mã đăng nhập in ra console', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    await callLocal(db, cookies, 'register', { email: EMAIL });
    await db.prepare('UPDATE user_emails SET verified_at = datetime(\'now\') WHERE email = ?').bind(EMAIL).run();
    const res = await callLocal(db, cookies, 'login', { email: EMAIL });

    expect(res.status).toBe(202);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(logSpy.mock.calls.at(-1)!.join(' ')).toContain('mã đăng nhập');
    const verified = await callLocal(db, cookies, 'verify-otp', { email: EMAIL, code: codeFromLastLog() });
    expect(verified.status).toBe(200);
  });

  it('chưa cấu hình trên origin deploy → vẫn 503 email_not_configured', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    const res = await handleEmailAction({
      action: 'register',
      payload: { email: EMAIL },
      request: testRequest(`${BASE}/api/auth/email/register`),
      env: testEnv({ DB: db, ...devEnv }),
      cookies,
    });

    expect(res.status).toBe(503);
    expect(res.body.error).toBe('email_not_configured');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(logSpy).not.toHaveBeenCalled();
  });

  it('ADR-186: đủ RESEND_API_KEY + AUTH_EMAIL_FROM là gửi Resend — email mã không cần AUTH_BASE_URL', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    const res = await handleEmailAction({
      action: 'register',
      payload: { email: EMAIL },
      request: testRequest(`${BASE}/api/auth/email/register`),
      env: testEnv({ DB: db, AUTH_BASE_URL: undefined }),
      cookies,
    });

    expect(res.status).toBe(202);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(logSpy).not.toHaveBeenCalled();
  });
});
