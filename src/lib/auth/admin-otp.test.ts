import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hmacHex } from '@/lib/auth/codec';
import { maskEmail, requestAdminOtp, verifyAdminOtp } from '@/lib/auth/admin-otp';
import { createAdminSession, verifyAdminSession } from '@/lib/auth/admin-session';
import { createSession } from '@/lib/auth/session';
import { hasAdminAccess } from '@/lib/admin/index';
import { AUTH_SECRET, createAuthDb, testEnv, testRequest } from '@/testing/d1';

// ADR-300: đăng nhập quản trị bằng email OTP — chỉ ADMIN_EMAIL nhận mã; flow tách
// hoàn toàn khỏi users; user session không bao giờ qua được cổng admin (ADR-047).

const BASE = 'https://app.example.com';
const ADMIN_EMAIL = 'khoatran.payment@gmail.com';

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

function makeEnv(db: D1Database, overrides: Partial<CloudflareEnv> = {}): CloudflareEnv {
  return testEnv({ DB: db, ADMIN_EMAIL: ADMIN_EMAIL, ...overrides });
}

async function requestCode(db: D1Database, email = ADMIN_EMAIL, ip = '203.0.113.9') {
  return requestAdminOtp(makeEnv(db), testRequest(`${BASE}/api/admin/login/otp/request`, ip), email);
}

async function verifyCode(db: D1Database, code: string, email = ADMIN_EMAIL, ip = '203.0.113.9') {
  return verifyAdminOtp(makeEnv(db), testRequest(`${BASE}/api/admin/login/otp/verify`, ip), email, code);
}

async function rows(db: D1Database) {
  return (await db.prepare('SELECT token_hash, used_at FROM admin_otp_tokens').all<{ token_hash: string; used_at: string | null }>()).results;
}

describe('requestAdminOtp — gửi mã (ADR-300)', () => {
  it('email khớp ADMIN_EMAIL → gửi mã, D1 chỉ lưu hash keyed + TTL ~10 phút', async () => {
    const db = createAuthDb();
    await expect(requestCode(db)).resolves.toBe('sent');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const mail = sentEmails()[0];
    expect(mail.subject).toBe('Mã đăng nhập quản trị — Việc Nhanh AI');
    expect(mail.html).toContain('QUẢN TRỊ'); // cảnh báo riêng, nặng hơn email user
    const code = codeFromLastEmail();
    // Hash keyed theo quy ước ADR-204/F26 — tiền tố miền 'admin-otp.v1:' khác user flow
    const row = await db.prepare(
      `SELECT token_hash, used_at,
        expires_at > datetime('now', '+9 minutes') AND expires_at <= datetime('now', '+10 minutes') AS ttl_ok
       FROM admin_otp_tokens`
    ).first<{ token_hash: string; used_at: string | null; ttl_ok: number }>();
    expect(row).toMatchObject({ used_at: null, ttl_ok: 1 });
    expect(row?.token_hash).toBe(await hmacHex(AUTH_SECRET, `admin-otp.v1:${ADMIN_EMAIL}:${code}`));
    expect(row?.token_hash).not.toBe(await hmacHex(AUTH_SECRET, `otp.v1:${ADMIN_EMAIL}:${code}`)); // không đụng công thức user
  });

  it('email KHÔNG khớp → im lặng hoàn toàn ở tầng lib: không email, không ghi DB (ADR-304: route chặn bước 1)', async () => {
    const db = createAuthDb();
    await expect(requestCode(db, 'attacker@example.com')).resolves.toBe('wrong_email');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await rows(db)).toEqual([]);
  });

  it('gửi lại mã → mã cũ bị thay thế (một mã sống duy nhất)', async () => {
    const db = createAuthDb();
    await requestCode(db);
    const firstCode = codeFromLastEmail();
    await requestCode(db);
    const secondCode = codeFromLastEmail();
    expect(secondCode).not.toBe(firstCode);
    const all = await rows(db);
    expect(all).toHaveLength(1);
    expect(all[0].token_hash).toBe(await hmacHex(AUTH_SECRET, `admin-otp.v1:${ADMIN_EMAIL}:${secondCode}`));
  });

  it('Resend lỗi → dọn row vừa chèn, trả send_failed', async () => {
    const db = createAuthDb();
    vi.stubGlobal('fetch', vi.fn(async () => new Response('boom', { status: 500 })));
    await expect(requestCode(db)).resolves.toBe('send_failed');
    expect(await rows(db)).toEqual([]);
  });

  it('quá 5 yêu cầu / 15 phút / IP → rate_limited', async () => {
    const db = createAuthDb();
    for (let i = 0; i < 5; i++) await expect(requestCode(db)).resolves.toBe('sent');
    await expect(requestCode(db)).resolves.toBe('rate_limited');
  });

  it('cap gửi theo ADMIN_EMAIL 5 email / 15 phút — kể cả đổi IP', async () => {
    const db = createAuthDb();
    for (let i = 0; i < 5; i++) await expect(requestCode(db, ADMIN_EMAIL, `203.0.113.${i + 1}`)).resolves.toBe('sent');
    await expect(requestCode(db, ADMIN_EMAIL, '198.51.100.7')).resolves.toBe('rate_limited');
  });

  it('thiếu ADMIN_EMAIL (console tắt) → không gửi gì, không ghi gì', async () => {
    const db = createAuthDb();
    const env = testEnv({ DB: db }); // không set ADMIN_EMAIL
    await expect(requestAdminOtp(env, testRequest(`${BASE}/x`), 'anyone@example.com')).resolves.toBe('wrong_email');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await rows(db)).toEqual([]);
  });
});

describe('verifyAdminOtp — đối chiếu mã (ADR-300)', () => {
  it('mã đúng → ok; mã tiêu thụ một lần (replay → invalid)', async () => {
    const db = createAuthDb();
    await requestCode(db);
    const code = codeFromLastEmail();
    await expect(verifyCode(db, code)).resolves.toBe('ok');
    expect((await rows(db))[0].used_at).not.toBeNull();
    await expect(verifyCode(db, code)).resolves.toBe('invalid');
  });

  it('sai mã 5 lần → khóa email 15 phút: mã ĐÚNG sau đó vẫn bị chặn', async () => {
    const db = createAuthDb();
    await requestCode(db);
    const code = codeFromLastEmail();
    const wrong = String((Number(code) + 1) % 1_000_000).padStart(6, '0');
    for (let i = 0; i < 5; i++) await expect(verifyCode(db, wrong, ADMIN_EMAIL, `203.0.113.${i + 1}`)).resolves.toBe('invalid');
    await expect(verifyCode(db, code)).resolves.toBe('rate_limited');
  });

  it('mã đúng nhưng email không phải ADMIN_EMAIL → invalid', async () => {
    const db = createAuthDb();
    await requestCode(db);
    const code = codeFromLastEmail();
    await expect(verifyCode(db, code, 'attacker@example.com')).resolves.toBe('invalid');
  });

  it('mã định dạng sai → invalid (đếm vào fail bucket như lần sai thường)', async () => {
    const db = createAuthDb();
    await expect(verifyCode(db, 'abc12')).resolves.toBe('invalid');
    await expect(verifyCode(db, '1234567')).resolves.toBe('invalid');
  });

  it('thiếu cấu hình (không ADMIN_EMAIL) → invalid fail-closed', async () => {
    const db = createAuthDb();
    const env = testEnv({ DB: db });
    await expect(verifyAdminOtp(env, testRequest(`${BASE}/x`), ADMIN_EMAIL, '123456')).resolves.toBe('invalid');
  });
});

// Yêu cầu cốt lõi của ADR-300: user flow và admin flow không chạm nhau —
// session USER (kể cả email trùng ADMIN_EMAIL) không bao giờ qua được cổng /admin.
describe('cách ly user ↔ admin (ADR-047 giữ nguyên dưới ADR-300)', () => {
  it('session id của USER không bao giờ được hasAdminAccess chấp nhận', async () => {
    const db = createAuthDb();
    // Tạo user THẬT có email trùng ADMIN_EMAIL rồi login như user thường
    const userId = 'u-admin-email';
    await db.batch([
      db.prepare("INSERT INTO users (id, primary_auth_key, email, onboarded) VALUES (?, 'email:x', ?, 1)").bind(userId, ADMIN_EMAIL),
      db.prepare('INSERT INTO user_emails (email, user_id, verified_at) VALUES (?, ?, datetime(\'now\'))').bind(ADMIN_EMAIL, userId),
    ]);
    const sessionId = await createSession(db, userId);
    expect(sessionId).toBeTruthy();
    const env = testEnv({ DB: db, ADMIN_EMAIL: ADMIN_EMAIL });
    await expect(hasAdminAccess(env, sessionId)).resolves.toBe(false); // session user ≠ cookie admin
    await expect(verifyAdminSession(env.AUTH_SECRET ?? '', sessionId!)).resolves.toBe(false);
    // Còn cookie admin thật thì qua được
    const adminToken = await createAdminSession(env.AUTH_SECRET ?? '');
    await expect(hasAdminAccess(env, adminToken)).resolves.toBe(true);
  });

  it('flow OTP admin không ghi gì vào bảng users/auth_tokens của user', async () => {
    const db = createAuthDb();
    await requestCode(db);
    const code = codeFromLastEmail();
    await expect(verifyCode(db, code)).resolves.toBe('ok');
    const users = await db.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>();
    const tokens = await db.prepare('SELECT COUNT(*) AS n FROM auth_tokens').first<{ n: number }>();
    expect(users?.n).toBe(0);
    expect(tokens?.n).toBe(0);
  });
});

describe('maskEmail', () => {
  it('che local part, giữ domain', () => {
    expect(maskEmail(ADMIN_EMAIL)).toBe('k***@gmail.com');
    expect(maskEmail('a@b.co')).toBe('a***@b.co');
  });
});
