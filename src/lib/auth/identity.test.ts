import { describe, expect, it } from 'vitest';
import { signInOAuth, type OAuthIdentity } from '@/lib/auth/identity';
import { createAuthDb } from '@/testing/d1';

const GOOGLE: OAuthIdentity = {
  provider: 'google',
  subject: 'sub-g1',
  email: 'shared@example.com',
  name: 'Google User',
  avatarUrl: 'https://img.example.com/g.png',
};
const GITHUB: OAuthIdentity = { ...GOOGLE, provider: 'github', subject: 'gh-42' };

async function count(db: D1Database, table: string): Promise<number> {
  const row = await db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>();
  return row?.n ?? 0;
}

/** Thu hẹp union về nhánh session (tsc không tự thu hẹp qua expect). */
function accountOf(outcome: Awaited<ReturnType<typeof signInOAuth>>): { id: string; onboarded: number } {
  if (outcome.kind !== 'session') throw new Error(`kỳ vọng 'session', nhận '${outcome.kind}'`);
  return outcome;
}

describe('signInOAuth (account linking ADR-016/017 + cổng đồng ý ADR-347)', () => {
  it('identity đã tồn tại → session (không cần đồng ý), refresh name/avatar và verify email', async () => {
    const db = createAuthDb();
    const id = crypto.randomUUID();
    await db.batch([
      db.prepare("INSERT INTO users (id, primary_auth_key, email, name, avatar_url, onboarded) VALUES (?, 'google:sub-g1', 'shared@example.com', 'Old Name', NULL, 1)").bind(id),
      db.prepare("INSERT INTO auth_identities (provider, subject, user_id) VALUES ('google', 'sub-g1', ?)").bind(id),
      db.prepare("INSERT INTO user_emails (email, user_id) VALUES ('shared@example.com', ?)").bind(id),
    ]);

    // consentGranted=false đúng như callback gọi — user cũ đăng nhập thẳng
    expect(await signInOAuth(db, GOOGLE, false)).toEqual({ kind: 'session', id, onboarded: 1 });

    const user = await db.prepare('SELECT name, avatar_url FROM users WHERE id = ?').bind(id).first<{ name: string | null; avatar_url: string | null }>();
    expect(user).toMatchObject({ name: 'Google User', avatar_url: GOOGLE.avatarUrl });
    const email = await db.prepare('SELECT verified_at FROM user_emails WHERE email = ?').bind('shared@example.com').first<{ verified_at: string | null }>();
    expect(email?.verified_at).not.toBeNull();
  });

  it('email provider đã xác minh trùng user khác → link identity vào user đó (ADR-016 AC4)', async () => {
    const db = createAuthDb();
    const emailUserId = crypto.randomUUID();
    await db.batch([
      db.prepare("INSERT INTO users (id, primary_auth_key, email, name, onboarded) VALUES (?, 'email:shared@example.com', 'shared@example.com', 'Email User', 1)").bind(emailUserId),
      db.prepare("INSERT INTO user_emails (email, user_id, verified_at) VALUES ('shared@example.com', ?, datetime('now'))").bind(emailUserId),
    ]);

    expect(await signInOAuth(db, GITHUB, false)).toEqual({ kind: 'session', id: emailUserId, onboarded: 1 });

    const identity = await db.prepare("SELECT user_id FROM auth_identities WHERE provider = 'github' AND subject = 'gh-42'").first<{ user_id: string }>();
    expect(identity?.user_id).toBe(emailUserId);
  });

  // F02 (audit run-2) đã vô nghĩa từ ADR-293 (không còn mật khẩu): email chưa
  // verify do ai đó đăng ký trước — chủ mailbox thật luôn tự lấy lại được qua
  // đăng nhập OTP; OAuth link chỉ cần verify email và gắn identity đúng chủ.
  it('email CHƯA verify (đăng ký trước) → link identity + verify email cho chủ thật', async () => {
    const db = createAuthDb();
    const preRegId = crypto.randomUUID();
    await db.batch([
      db.prepare("INSERT INTO users (id, primary_auth_key, email, name, onboarded) VALUES (?, 'email:shared@example.com', 'shared@example.com', 'Pre-registered', 1)").bind(preRegId),
      // verified_at NULL — đúng như /register tạo cho email bất kỳ
      db.prepare("INSERT INTO user_emails (email, user_id) VALUES ('shared@example.com', ?)").bind(preRegId),
    ]);

    expect(await signInOAuth(db, GOOGLE, false)).toEqual({ kind: 'session', id: preRegId, onboarded: 1 });

    const email = await db.prepare('SELECT verified_at FROM user_emails WHERE email = ?').bind('shared@example.com').first<{ verified_at: string | null }>();
    expect(email?.verified_at).not.toBeNull();
  });

  it('email trùng users.email nhưng không có user_emails (legacy) → conflict, không nhận hộ', async () => {
    const db = createAuthDb();
    const legacyId = crypto.randomUUID();
    await db.prepare("INSERT INTO users (id, primary_auth_key, email, name, onboarded) VALUES (?, 'google:legacy', 'shared@example.com', 'Legacy', 1)").bind(legacyId).run();

    expect(await signInOAuth(db, GITHUB, false)).toEqual({ kind: 'conflict' });
    expect(await count(db, 'auth_identities')).toBe(0);
  });

  // ADR-347: callback gọi với consentGranted=false — người chưa có tài khoản KHÔNG
  // được tạo user trước khi đồng ý (Điều 9 Luật 91/2025).
  it('hoàn toàn mới + CHƯA đồng ý → needs_consent và KHÔNG ghi gì vào DB', async () => {
    const db = createAuthDb();
    expect(await signInOAuth(db, GITHUB, false)).toEqual({ kind: 'needs_consent' });
    for (const table of ['users', 'auth_identities', 'user_emails', 'credit_transactions']) {
      expect(await count(db, table), table).toBe(0);
    }
  });

  it('hoàn toàn mới + đã đồng ý → tạo user primary_auth_key "provider:subject", onboarded = 0 (ADR-017)', async () => {
    const db = createAuthDb();
    const outcome = await signInOAuth(db, GITHUB, true);

    expect(outcome).toEqual({ kind: 'session', id: expect.any(String), onboarded: 0 });
    const created = accountOf(outcome);
    const user = await db.prepare('SELECT primary_auth_key, email FROM users WHERE id = ?').bind(created.id).first<{ primary_auth_key: string; email: string }>();
    expect(user).toEqual({ primary_auth_key: 'github:gh-42', email: 'shared@example.com' });
    // user mới: email xem như đã xác minh bởi provider
    const email = await db.prepare('SELECT user_id, verified_at FROM user_emails WHERE email = ?').bind('shared@example.com').first<{ user_id: string; verified_at: string | null }>();
    expect(email?.user_id).toBe(created.id);
    expect(email?.verified_at).not.toBeNull();
    // ADR-299: dòng ledger grant_signup cùng transaction
    expect(await count(db, 'credit_transactions')).toBe(1);
  });

  it('chấp nhận 2 lần với cùng hồ sơ → lần 2 đăng nhập tiếp, không tạo user thứ 2', async () => {
    const db = createAuthDb();
    const first = await signInOAuth(db, GITHUB, true);
    const second = await signInOAuth(db, GITHUB, true);
    expect(second).toEqual({ kind: 'session', id: accountOf(first).id, onboarded: 0 });
    expect(await count(db, 'users')).toBe(1);
  });

  it('trong lúc chờ đồng ý email đã được đăng ký bằng OTP → chấp nhận chỉ gắn identity, không tạo user mới', async () => {
    const db = createAuthDb();
    expect(await signInOAuth(db, GITHUB, false)).toEqual({ kind: 'needs_consent' });

    const otpUserId = crypto.randomUUID();
    await db.batch([
      db.prepare("INSERT INTO users (id, primary_auth_key, email, onboarded) VALUES (?, 'email:shared@example.com', 'shared@example.com', 0)").bind(otpUserId),
      db.prepare("INSERT INTO user_emails (email, user_id) VALUES ('shared@example.com', ?)").bind(otpUserId),
    ]);

    expect(await signInOAuth(db, GITHUB, true)).toEqual({ kind: 'session', id: otpUserId, onboarded: 0 });
    expect(await count(db, 'users')).toBe(1);
    const linked = await db.prepare("SELECT user_id FROM auth_identities WHERE provider = 'github' AND subject = 'gh-42'").first<{ user_id: string }>();
    expect(linked?.user_id).toBe(otpUserId);
  });

  it('profileJson (ADR-040): user mới lưu vào identity, login lại → refresh khi có giá trị mới, giữ khi NULL', async () => {
    const db = createAuthDb();
    const meta = JSON.stringify({ login: 'anhnv', profileUrl: 'https://github.com/anhnv' });
    const row = await signInOAuth(db, { ...GITHUB, profileJson: meta }, true);
    const stored = await db
      .prepare(`SELECT profile_json FROM auth_identities WHERE provider = 'github' AND subject = 'gh-42'`)
      .first<{ profile_json: string | null }>();
    expect(stored?.profile_json).toBe(meta);

    // Login lại: profileJson mới đè giá trị cũ...
    const newer = JSON.stringify({ login: 'anhnv', profileUrl: 'https://github.com/anhnv', location: 'Hà Nội' });
    await signInOAuth(db, { ...GITHUB, profileJson: newer }, false);
    const refreshed = await db
      .prepare(`SELECT profile_json FROM auth_identities WHERE provider = 'github' AND subject = 'gh-42'`)
      .first<{ profile_json: string | null }>();
    expect(refreshed?.profile_json).toBe(newer);

    // ...còn NULL thì giữ nguyên metadata cũ (COALESCE)
    await signInOAuth(db, { ...GITHUB, profileJson: null }, false);
    const kept = await db
      .prepare(`SELECT profile_json FROM auth_identities WHERE provider = 'github' AND subject = 'gh-42'`)
      .first<{ profile_json: string | null }>();
    expect(kept?.profile_json).toBe(newer);
    expect(row.kind).toBe('session');
  });
});
