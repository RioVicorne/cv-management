import type { AstroCookies } from 'astro';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleEmailAction, type EmailAction } from '@/lib/auth/email-flow';
import { verifyPassword } from '@/lib/auth/password';
import { createSession } from '@/lib/auth/session';
import { hashAuthToken } from '@/lib/auth/tokens';
import { hmacHex } from '@/lib/auth/codec';
import { AUTH_SECRET } from '@/testing/d1';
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
  await call(db, cookies.cookies, 'register', { email, password: PASSWORD });
  await db.prepare('UPDATE user_emails SET verified_at = datetime(\'now\') WHERE email = ?').bind(email).run();
}

describe('handleEmailAction — register', () => {
  it('tạo user + identity email + email chưa verify, gửi mã OTP 6 số (không còn link)', async () => {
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
    await call(db, cookies, 'register', { email: EMAIL, password: PASSWORD });
    const res = await call(db, cookies, 'register', { email: EMAIL, password: PASSWORD });
    expect(res.status).toBe(202);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const count = await db.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>();
    expect(count?.n).toBe(1);
    const userId = await userIdOf(db);
    const rows = (await db.prepare('SELECT token_hash FROM auth_tokens WHERE user_id = ?').bind(userId).all<{ token_hash: string }>()).results;
    expect(rows).toHaveLength(1);
    expect(rows[0].token_hash).toBe(await hmacHex(AUTH_SECRET, `otp.v1:${userId}:${codeFromLastEmail()}`));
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

  it('ADR-200: mật khẩu đúng 8 ký tự được chấp nhận, 7 ký tự bị chặn', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    expect((await call(db, cookies, 'register', { email: EMAIL, password: 'baykytu' })).status).toBe(400);
    expect((await call(db, cookies, 'register', { email: EMAIL, password: 'day-la-8' })).status).toBe(202);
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

describe('handleEmailAction — verify-otp', () => {
  it('đúng mã → xác minh email, tạo session + cookie, redirect onboarding; mã chỉ dùng 1 lần', async () => {
    const db = createAuthDb();
    const { cookies, store } = createTestCookies();
    await call(db, cookies, 'register', { email: EMAIL, password: PASSWORD });
    const code = codeFromLastEmail();

    const res = await call(db, cookies, 'verify-otp', { email: EMAIL, code, password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.redirect).toBe('/wallet?next=%2Fdashboard');
    expect(store.get('cvm_session')).toMatch(/^[a-f0-9]{64}$/);
    const sessions = await db.prepare('SELECT COUNT(*) AS n FROM sessions').first<{ n: number }>();
    expect(sessions?.n).toBe(1);
    const emailRow = await db.prepare('SELECT verified_at FROM user_emails WHERE email = ?').bind(EMAIL).first<{ verified_at: string | null }>();
    expect(emailRow?.verified_at).not.toBeNull();
    const token = await db.prepare('SELECT used_at FROM auth_tokens WHERE user_id = ?').bind(await userIdOf(db)).first<{ used_at: string | null }>();
    expect(token?.used_at).not.toBeNull();

    // Dùng lại mã → 400 invalid_code; sau xác minh đăng nhập mật khẩu bình thường
    const replay = await call(db, cookies, 'verify-otp', { email: EMAIL, code, password: PASSWORD });
    expect(replay).toMatchObject({ status: 400, body: { error: 'invalid_code' } });
    expect((await call(db, cookies, 'login', { email: EMAIL, password: PASSWORD })).status).toBe(200);
  });

  it('mật khẩu chốt theo người nhập đúng mã — kẻ đăng ký trước bằng email người khác không giữ được mật khẩu', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    const ATTACKER_PASSWORD = 'mat-khau-ke-gian-999';
    // Kẻ gian đăng ký trước (chưa xác minh) → chủ email đăng ký sau nhận mã trong hộp thư
    await call(db, cookies, 'register', { email: EMAIL, password: ATTACKER_PASSWORD });
    expect((await call(db, cookies, 'register', { email: EMAIL, password: PASSWORD })).status).toBe(202);
    const res = await call(db, cookies, 'verify-otp', { email: EMAIL, code: codeFromLastEmail(), password: PASSWORD });
    expect(res.status).toBe(200);

    expect((await call(db, cookies, 'login', { email: EMAIL, password: PASSWORD })).status).toBe(200);
    expect((await call(db, cookies, 'login', { email: EMAIL, password: ATTACKER_PASSWORD })).status).toBe(401);
  });

  it('sai mã → 400 invalid_code, email vẫn chưa xác minh, không tạo session', async () => {
    const db = createAuthDb();
    const { cookies, store } = createTestCookies();
    await call(db, cookies, 'register', { email: EMAIL, password: PASSWORD });
    const res = await call(db, cookies, 'verify-otp', { email: EMAIL, code: otherCode(codeFromLastEmail()), password: PASSWORD });

    expect(res).toMatchObject({ status: 400, body: { error: 'invalid_code' } });
    const emailRow = await db.prepare('SELECT verified_at FROM user_emails WHERE email = ?').bind(EMAIL).first<{ verified_at: string | null }>();
    expect(emailRow?.verified_at).toBeNull();
    expect(store.has('cvm_session')).toBe(false);
  });

  it('email lạ / mã hết hạn → cùng 400 invalid_code (không lộ lý do)', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    const ghost = await call(db, cookies, 'verify-otp', { email: 'ghost@example.com', code: '123456', password: PASSWORD });
    expect(ghost).toMatchObject({ status: 400, body: { error: 'invalid_code' } });

    await call(db, cookies, 'register', { email: EMAIL, password: PASSWORD });
    const code = codeFromLastEmail();
    await db.prepare("UPDATE auth_tokens SET expires_at = datetime('now', '-1 minute')").run();
    const expired = await call(db, cookies, 'verify-otp', { email: EMAIL, code, password: PASSWORD });
    expect(expired).toMatchObject({ status: 400, body: ghost.body });
  });

  it('ADR-058/186: sai 5 lần từ 5 IP → email bị khóa 429 kể cả mã đúng; gửi mã mới không mở khóa sớm', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    await call(db, cookies, 'register', { email: EMAIL, password: PASSWORD });
    const code = codeFromLastEmail();

    for (let i = 1; i <= 5; i++) {
      const res = await call(db, cookies, 'verify-otp', { email: EMAIL, code: otherCode(code), password: PASSWORD }, `${i}.1.1.1`);
      expect(res.status).toBe(400);
    }
    const blocked = await call(db, cookies, 'verify-otp', { email: EMAIL, code, password: PASSWORD }, '9.9.9.9');
    expect(blocked).toMatchObject({ status: 429, body: { error: 'rate_limited' } });

    // Gửi lại mã vẫn bị khóa với mã mới
    await call(db, cookies, 'register', { email: EMAIL, password: PASSWORD });
    const fresh = codeFromLastEmail();
    expect((await call(db, cookies, 'verify-otp', { email: EMAIL, code: fresh, password: PASSWORD }, '9.9.9.9')).status).toBe(429);

    // Hết cửa sổ 15 phút → mã mới dùng được, bucket fail bị xóa
    await db.prepare("UPDATE auth_rate_limits SET reset_at = datetime('now', '-1 minute') WHERE bucket = ?").bind(`otp-fail:${EMAIL}`).run();
    expect((await call(db, cookies, 'verify-otp', { email: EMAIL, code: fresh, password: PASSWORD }, '9.9.9.9')).status).toBe(200);
    const bucket = await db.prepare('SELECT attempts FROM auth_rate_limits WHERE bucket = ?').bind(`otp-fail:${EMAIL}`).first();
    expect(bucket).toBeNull();
  });

  it('đã onboarded + ?redirect → về đúng target sau sanitize', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    await call(db, cookies, 'register', { email: EMAIL, password: PASSWORD });
    await db.prepare('UPDATE users SET onboarded = 1 WHERE email = ?').bind(EMAIL).run();
    const res = await call(db, cookies, 'verify-otp', { email: EMAIL, code: codeFromLastEmail(), password: PASSWORD, redirect: '//evil.example' });
    expect(res.body.redirect).toBe('/dashboard');
  });

  it('ADR-153: tài khoản bị khóa → 403 account_locked, không set cookie', async () => {
    const db = createAuthDb();
    const { cookies, store } = createTestCookies();
    await call(db, cookies, 'register', { email: EMAIL, password: PASSWORD });
    await db.prepare("UPDATE users SET status = 'locked' WHERE email = ?").bind(EMAIL).run();
    const res = await call(db, cookies, 'verify-otp', { email: EMAIL, code: codeFromLastEmail(), password: PASSWORD });
    expect(res).toMatchObject({ status: 403, body: { error: 'account_locked' } });
    expect(store.has('cvm_session')).toBe(false);
  });

  it('payload thiếu/sai định dạng → 400 invalid_input', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    for (const payload of [
      { email: EMAIL, code: '12345', password: PASSWORD },
      { email: EMAIL, code: 'abcdef', password: PASSWORD },
      { email: EMAIL, code: '123456' },
      { code: '123456', password: PASSWORD },
    ]) {
      expect((await call(db, cookies, 'verify-otp', payload)).body.error).toBe('invalid_input');
    }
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

describe('handleEmailAction — forgot/reset (mã OTP)', () => {
  it('email lạ hoặc chưa xác minh → 202 enumeration-safe, không gửi mã', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    expect((await call(db, cookies, 'forgot', { email: 'ghost@example.com' })).status).toBe(202);
    expect(fetchMock).not.toHaveBeenCalled();

    await call(db, cookies, 'register', { email: EMAIL, password: PASSWORD }); // chưa xác minh — 1 email đăng ký
    expect((await call(db, cookies, 'forgot', { email: EMAIL })).status).toBe(202);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('reset bằng mã hợp lệ → đổi mật khẩu + thu hồi mọi session; mã chỉ dùng 1 lần', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    await registerVerified(db, createTestCookies());
    const userId = await userIdOf(db);
    // user đang có 1 session đang chạy (thiết bị cũ)
    await createSession(db, userId);
    // F04 (ADR-209): kèm cả credential lập trình — PAT thủ công (không hết hạn)
    // + OAuth refresh chain; reset mật khẩu phải giết cả hai
    await db.batch([
      db.prepare("INSERT INTO mcp_tokens (id, user_id, name, token_hash) VALUES ('pat-1', ?, 'Old PAT', 'th-pat')").bind(userId),
      db.prepare("INSERT INTO oauth_clients (id, name, redirect_uris_json) VALUES ('cli-1', 'Test client', '[]')"),
      db.prepare("INSERT INTO oauth_refresh_tokens (id, token_hash, client_id, user_id, mcp_token_id, expires_at) VALUES ('rt-1', 'th-rt', 'cli-1', ?, 'pat-1', datetime('now', '+30 days'))").bind(userId),
    ]);

    await call(db, cookies, 'forgot', { email: EMAIL });
    expect(sentEmails().at(-1)!.subject).toBe('Mã đặt lại mật khẩu Việc Nhanh AI');
    const code = codeFromLastEmail();
    const res = await call(db, cookies, 'reset', { email: EMAIL, code, password: NEW_PASSWORD });

    expect(res.status).toBe(200);
    const user = await db.prepare('SELECT password_hash FROM users WHERE id = ?').bind(userId).first<{ password_hash: string }>();
    expect(await verifyPassword(NEW_PASSWORD, user?.password_hash ?? null)).toBe(true);
    const sessions = await db.prepare('SELECT COUNT(*) AS n FROM sessions').first<{ n: number }>();
    expect(sessions?.n).toBe(0);
    const tokenRow = await db.prepare('SELECT used_at FROM auth_tokens WHERE token_hash = ?')
      .bind(await hmacHex(AUTH_SECRET, `otp.v1:${userId}:${code}`)).first<{ used_at: string | null }>();
    expect(tokenRow?.used_at).not.toBeNull();
    // F04: PAT + refresh chain đều bị thu hồi
    const pat = await db.prepare("SELECT revoked_at FROM mcp_tokens WHERE id = 'pat-1'").first<{ revoked_at: string | null }>();
    expect(pat?.revoked_at).not.toBeNull();
    const rt = await db.prepare("SELECT revoked_at FROM oauth_refresh_tokens WHERE id = 'rt-1'").first<{ revoked_at: string | null }>();
    expect(rt?.revoked_at).not.toBeNull();

    // mã đã dùng → 400
    const replay = await call(db, cookies, 'reset', { email: EMAIL, code, password: NEW_PASSWORD });
    expect(replay).toMatchObject({ status: 400, body: { error: 'invalid_code' } });
  });

  it('sai mã → 400 invalid_code, mật khẩu giữ nguyên; sai 5 lần → khóa 429', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    await registerVerified(db, createTestCookies());
    await call(db, cookies, 'forgot', { email: EMAIL });
    const code = codeFromLastEmail();

    for (let i = 1; i <= 5; i++) {
      const res = await call(db, cookies, 'reset', { email: EMAIL, code: otherCode(code), password: NEW_PASSWORD }, `${i}.2.2.2`);
      expect(res).toMatchObject({ status: 400, body: { error: 'invalid_code' } });
    }
    expect((await call(db, cookies, 'reset', { email: EMAIL, code, password: NEW_PASSWORD }, '9.9.9.9')).status).toBe(429);
    const user = await db.prepare('SELECT password_hash FROM users WHERE email = ?').bind(EMAIL).first<{ password_hash: string }>();
    expect(await verifyPassword(PASSWORD, user?.password_hash ?? null)).toBe(true);
  });

  it('đặt lại xong → gỡ khóa đăng nhập ADR-058 (người quên mật khẩu không phải đợi thêm 15 phút)', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    await registerVerified(db, createTestCookies());
    for (let i = 1; i <= 5; i++) await call(db, cookies, 'login', { email: EMAIL, password: 'quen-mat-khau-roi-1' }, `${i}.3.3.3`);
    expect((await call(db, cookies, 'login', { email: EMAIL, password: PASSWORD }, '9.9.9.9')).status).toBe(429);

    await call(db, cookies, 'forgot', { email: EMAIL });
    expect((await call(db, cookies, 'reset', { email: EMAIL, code: codeFromLastEmail(), password: NEW_PASSWORD })).status).toBe(200);
    expect((await call(db, cookies, 'login', { email: EMAIL, password: NEW_PASSWORD }, '9.9.9.9')).status).toBe(200);
  });

  it('payload thiếu/sai → 400 invalid_input', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    expect((await call(db, cookies, 'reset', { email: EMAIL, code: '12345', password: NEW_PASSWORD })).body.error).toBe('invalid_input');
    expect((await call(db, cookies, 'reset', { email: EMAIL, code: '123456', password: 'ngan' })).body.error).toBe('invalid_input');
    expect((await call(db, cookies, 'reset', { code: '123456', password: NEW_PASSWORD })).body.error).toBe('invalid_input');
  });
});

describe('handleEmailAction — check-otp (cửa kiểm mã trước màn đặt mật khẩu mới — ADR-186)', () => {
  it('mã đúng → 200 NHƯNG KHÔNG tiêu thụ — reset sau đó dùng cùng mã vẫn thành công', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    await registerVerified(db, createTestCookies());
    await call(db, cookies, 'forgot', { email: EMAIL });
    const code = codeFromLastEmail();

    const check = await call(db, cookies, 'check-otp', { email: EMAIL, code });
    expect(check.status).toBe(200);
    const token = await db.prepare('SELECT used_at FROM auth_tokens WHERE purpose = ?').bind('reset_password').first<{ used_at: string | null }>();
    expect(token?.used_at).toBeNull(); // chưa tiêu thụ

    const reset = await call(db, cookies, 'reset', { email: EMAIL, code, password: NEW_PASSWORD });
    expect(reset.status).toBe(200); // cùng mã, tiêu thụ ở bước reset
  });

  it('mã sai → 400 invalid_code + đếm chung bucket reset-fail; đủ 5 lần → 429 kể cả mã đúng', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    await registerVerified(db, createTestCookies());
    await call(db, cookies, 'forgot', { email: EMAIL });
    const code = codeFromLastEmail();

    for (let i = 1; i <= 5; i++) {
      const res = await call(db, cookies, 'check-otp', { email: EMAIL, code: otherCode(code) }, `${i}.4.4.4`);
      expect(res).toMatchObject({ status: 400, body: { error: 'invalid_code' } });
    }
    const blocked = await call(db, cookies, 'check-otp', { email: EMAIL, code }, '9.9.9.9');
    expect(blocked).toMatchObject({ status: 429, body: { error: 'rate_limited' } });
    // reset cũng bị chặn cùng bucket
    expect((await call(db, cookies, 'reset', { email: EMAIL, code, password: NEW_PASSWORD }, '9.9.9.9')).status).toBe(429);
  });

  it('email lạ / chưa xác minh / thiếu payload → 400 generic, không lộ lý do', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    const ghost = await call(db, cookies, 'check-otp', { email: 'ghost@example.com', code: '123456' });
    expect(ghost).toMatchObject({ status: 400, body: { error: 'invalid_code' } });

    await call(db, cookies, 'register', { email: EMAIL, password: PASSWORD }); // chưa xác minh
    const unverified = await call(db, cookies, 'check-otp', { email: EMAIL, code: '123456' });
    expect(unverified).toMatchObject({ status: 400, body: { error: 'invalid_code' } });

    expect((await call(db, cookies, 'check-otp', { email: EMAIL })).body.error).toBe('invalid_input');
    expect((await call(db, cookies, 'check-otp', { code: '123456' })).body.error).toBe('invalid_input');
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
    const res = await callLocal(db, cookies, 'register', { email: EMAIL, password: PASSWORD });

    expect(res.status).toBe(202);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(logSpy).toHaveBeenCalledTimes(1);
    expect(logSpy.mock.calls[0].join(' ')).toContain(`mã xác minh email cho ${EMAIL}`);

    const verified = await callLocal(db, cookies, 'verify-otp', { email: EMAIL, code: codeFromLastLog(), password: PASSWORD });
    expect(verified.status).toBe(200);
  });

  it('forgot trên localhost → 202, mã đặt lại mật khẩu in ra console', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    await callLocal(db, cookies, 'register', { email: EMAIL, password: PASSWORD });
    await db.prepare('UPDATE user_emails SET verified_at = datetime(\'now\') WHERE email = ?').bind(EMAIL).run();
    const res = await callLocal(db, cookies, 'forgot', { email: EMAIL });

    expect(res.status).toBe(202);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(logSpy.mock.calls.at(-1)!.join(' ')).toContain('mã đặt lại mật khẩu');
    const reset = await callLocal(db, cookies, 'reset', { email: EMAIL, code: codeFromLastLog(), password: NEW_PASSWORD });
    expect(reset.status).toBe(200);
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

  it('ADR-186: đủ RESEND_API_KEY + AUTH_EMAIL_FROM là gửi Resend — email mã không cần AUTH_BASE_URL', async () => {
    const db = createAuthDb();
    const { cookies } = createTestCookies();
    const res = await handleEmailAction({
      action: 'register',
      payload: { email: EMAIL, password: PASSWORD },
      request: testRequest(`${BASE}/api/auth/email/register`),
      env: testEnv({ DB: db, AUTH_BASE_URL: undefined }),
      cookies,
    });

    expect(res.status).toBe(202);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(logSpy).not.toHaveBeenCalled();
  });
});
