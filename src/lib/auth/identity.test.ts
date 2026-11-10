import { describe, expect, it } from 'vitest';
import { resolveOAuthUser, type OAuthIdentity } from '@/lib/auth/identity';
import { createAuthDb } from '@/testing/d1';

const GOOGLE: OAuthIdentity = {
  provider: 'google',
  subject: 'sub-g1',
  email: 'shared@example.com',
  name: 'Google User',
  avatarUrl: 'https://img.example.com/g.png',
};

describe('resolveOAuthUser (account linking ADR-016/017)', () => {
  it('identity đã tồn tại → cùng user, refresh name/avatar và verify email', async () => {
    const db = createAuthDb();
    const id = crypto.randomUUID();
    await db.batch([
      db.prepare("INSERT INTO users (id, primary_auth_key, email, name, avatar_url, onboarded) VALUES (?, 'google:sub-g1', 'shared@example.com', 'Old Name', NULL, 1)").bind(id),
      db.prepare("INSERT INTO auth_identities (provider, subject, user_id) VALUES ('google', 'sub-g1', ?)").bind(id),
      db.prepare("INSERT INTO user_emails (email, user_id) VALUES ('shared@example.com', ?)").bind(id),
    ]);

    const row = await resolveOAuthUser(db, GOOGLE);
    expect(row?.id).toBe(id);

    const user = await db.prepare('SELECT name, avatar_url FROM users WHERE id = ?').bind(id).first<{ name: string | null; avatar_url: string | null }>();
    expect(user).toMatchObject({ name: 'Google User', avatar_url: GOOGLE.avatarUrl });
    const email = await db.prepare('SELECT verified_at FROM user_emails WHERE email = ?').bind('shared@example.com').first<{ verified_at: string | null }>();
    expect(email?.verified_at).not.toBeNull();
  });

  it('email provider đã xác minh trùng user khác → link identity vào user đó (ADR-016 AC4)', async () => {
    const db = createAuthDb();
    const passwordUserId = crypto.randomUUID();
    await db.batch([
      db.prepare("INSERT INTO users (id, primary_auth_key, email, name, password_hash, onboarded) VALUES (?, 'email:shared@example.com', 'shared@example.com', 'Password User', 'pbkdf2-sha256$1$a$b', 1)").bind(passwordUserId),
      db.prepare("INSERT INTO user_emails (email, user_id, verified_at) VALUES ('shared@example.com', ?, datetime('now'))").bind(passwordUserId),
    ]);

    const row = await resolveOAuthUser(db, { ...GOOGLE, provider: 'github', subject: 'gh-42' });
    expect(row?.id).toBe(passwordUserId);
    expect(row?.onboarded).toBe(1);

    const identity = await db.prepare("SELECT user_id FROM auth_identities WHERE provider = 'github' AND subject = 'gh-42'").first<{ user_id: string }>();
    expect(identity?.user_id).toBe(passwordUserId);
  });

  // F02 (audit run-2): pre-hijack — kẻ gian /register trước bằng email nạn nhân (unverified),
  // chờ nạn nhân đăng nhập OAuth lần đầu thì session rơi vào tài khoản của kẻ gian.
  it('email CHƯA verify (đăng ký trước) → link đúng chủ nhưng password của kẻ đăng ký bị xóa', async () => {
    const db = createAuthDb();
    const attackerId = crypto.randomUUID();
    await db.batch([
      db.prepare("INSERT INTO users (id, primary_auth_key, email, name, password_hash, onboarded) VALUES (?, 'email:shared@example.com', 'shared@example.com', 'Attacker', 'pbkdf2-sha256$1$a$b', 1)").bind(attackerId),
      // verified_at NULL — đúng như /register tạo cho email bất kỳ
      db.prepare("INSERT INTO user_emails (email, user_id) VALUES ('shared@example.com', ?)").bind(attackerId),
    ]);

    const row = await resolveOAuthUser(db, GOOGLE);
    expect(row?.id).toBe(attackerId); // link vào đúng tài khoản của email — chủ thật giờ là người dùng OAuth

    const user = await db.prepare('SELECT password_hash FROM users WHERE id = ?').bind(attackerId).first<{ password_hash: string | null }>();
    expect(user?.password_hash).toBeNull(); // password kẻ gian đã chết
    const email = await db.prepare('SELECT verified_at FROM user_emails WHERE email = ?').bind('shared@example.com').first<{ verified_at: string | null }>();
    expect(email?.verified_at).not.toBeNull();
  });

  it('email ĐÃ verify (chủ thật từng qua OTP) → link nhưng GIỮ NGUYÊN password', async () => {
    const db = createAuthDb();
    const userId = crypto.randomUUID();
    await db.batch([
      db.prepare("INSERT INTO users (id, primary_auth_key, email, name, password_hash, onboarded) VALUES (?, 'email:shared@example.com', 'shared@example.com', 'Real User', 'pbkdf2-sha256$1$a$b', 1)").bind(userId),
      db.prepare("INSERT INTO user_emails (email, user_id, verified_at) VALUES ('shared@example.com', ?, datetime('now'))").bind(userId),
    ]);

    await resolveOAuthUser(db, { ...GOOGLE, provider: 'github', subject: 'gh-43' });

    const user = await db.prepare('SELECT password_hash FROM users WHERE id = ?').bind(userId).first<{ password_hash: string | null }>();
    expect(user?.password_hash).toBe('pbkdf2-sha256$1$a$b');
  });

  it('email trùng users.email nhưng không có user_emails (legacy) → từ chối, không nhận hộ', async () => {
    const db = createAuthDb();
    const legacyId = crypto.randomUUID();
    await db.prepare("INSERT INTO users (id, primary_auth_key, email, name, onboarded) VALUES (?, 'google:legacy', 'shared@example.com', 'Legacy', 1)").bind(legacyId).run();

    const row = await resolveOAuthUser(db, { ...GOOGLE, provider: 'github', subject: 'gh-42' });
    expect(row).toBeNull();
    const count = await db.prepare('SELECT COUNT(*) AS n FROM auth_identities WHERE provider = ?').bind('github').first<{ n: number }>();
    expect(count?.n).toBe(0);
  });

  it('hoàn toàn mới → tạo user primary_auth_key "provider:subject", onboarded = 0 (ADR-017)', async () => {
    const db = createAuthDb();
    const row = await resolveOAuthUser(db, { ...GOOGLE, provider: 'github', subject: 'gh-42' });

    expect(row).toEqual({ id: expect.any(String), onboarded: 0 });
    const user = await db.prepare('SELECT primary_auth_key, email FROM users WHERE id = ?').bind(row!.id).first<{ primary_auth_key: string; email: string }>();
    expect(user).toEqual({ primary_auth_key: 'github:gh-42', email: 'shared@example.com' });
    // user mới: email xem như đã xác minh bởi provider
    const email = await db.prepare('SELECT user_id, verified_at FROM user_emails WHERE email = ?').bind('shared@example.com').first<{ user_id: string; verified_at: string | null }>();
    expect(email?.user_id).toBe(row!.id);
    expect(email?.verified_at).not.toBeNull();
  });

  it('profileJson (ADR-040): user mới lưu vào identity, login lại → refresh khi có giá trị mới, giữ khi NULL', async () => {
    const db = createAuthDb();
    const meta = JSON.stringify({ login: 'anhnv', profileUrl: 'https://github.com/anhnv' });
    const row = await resolveOAuthUser(db, { ...GOOGLE, provider: 'github', subject: 'gh-42', profileJson: meta });
    const stored = await db
      .prepare(`SELECT profile_json FROM auth_identities WHERE provider = 'github' AND subject = 'gh-42'`)
      .first<{ profile_json: string | null }>();
    expect(stored?.profile_json).toBe(meta);

    // Login lại: profileJson mới đè giá trị cũ...
    const newer = JSON.stringify({ login: 'anhnv', profileUrl: 'https://github.com/anhnv', location: 'Hà Nội' });
    await resolveOAuthUser(db, { ...GOOGLE, provider: 'github', subject: 'gh-42', profileJson: newer });
    const refreshed = await db
      .prepare(`SELECT profile_json FROM auth_identities WHERE provider = 'github' AND subject = 'gh-42'`)
      .first<{ profile_json: string | null }>();
    expect(refreshed?.profile_json).toBe(newer);

    // ...còn NULL thì giữ nguyên metadata cũ (COALESCE)
    await resolveOAuthUser(db, { ...GOOGLE, provider: 'github', subject: 'gh-42', profileJson: null });
    const kept = await db
      .prepare(`SELECT profile_json FROM auth_identities WHERE provider = 'github' AND subject = 'gh-42'`)
      .first<{ profile_json: string | null }>();
    expect(kept?.profile_json).toBe(newer);
    expect(row?.id).toBeDefined();
  });
});
