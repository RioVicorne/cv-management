import { describe, expect, it, vi } from 'vitest';
import { createSession, deleteOtherSessionsStmt, deleteSession, getSessionUser, newSessionId, sessionCookieOptions, SESSION_COOKIE } from '@/lib/auth/session';
import { sha256Hex } from '@/lib/auth/codec';
import { createAuthDb, testEnv } from '@/testing/d1';

const USER_ID = 'u-123';

async function seedUser(db: D1Database): Promise<void> {
  await db
    .prepare("INSERT INTO users (id, primary_auth_key, email, name, avatar_url, onboarded) VALUES (?, 'google:sub-1', 'a@example.com', 'An', NULL, 1)")
    .bind(USER_ID)
    .run();
}

describe('session D1 (ADR-006/008)', () => {
  it('newSessionId là 64 hex ngẫu nhiên', () => {
    expect(newSessionId()).toMatch(/^[a-f0-9]{64}$/);
    expect(newSessionId()).not.toBe(newSessionId());
  });

  it('createSession → getSessionUser trả đủ fields, onboarded chuyển sang boolean', async () => {
    const db = createAuthDb();
    await seedUser(db);
    const sessionId = (await createSession(db, USER_ID))!;
    const user = await getSessionUser(db, sessionId);
    expect(user).toEqual({
      id: USER_ID,
      email: 'a@example.com',
      name: 'An',
      avatarUrl: null,
      onboarded: true,
      matchCredits: 20, // ADR-189: default từ migration 0021
      followupCredits: 3, // ADR-197: default từ migration 0022
    });
  });

  it('users.name trống → dùng fullName của hồ sơ active (user Google cũ chưa có name)', async () => {
    const db = createAuthDb();
    await seedUser(db);
    await db.prepare('UPDATE users SET name = NULL WHERE id = ?').bind(USER_ID).run();
    await db
      .prepare("INSERT INTO profiles (id, user_id, raw_text, structured_json) VALUES ('p-1', ?, 'cv', ?)")
      .bind(USER_ID, JSON.stringify({ fullName: 'Trần Đình Khoa' }))
      .run();
    await db.prepare("UPDATE users SET active_profile_id = 'p-1' WHERE id = ?").bind(USER_ID).run();
    const sessionId = (await createSession(db, USER_ID))!;
    expect((await getSessionUser(db, sessionId))?.name).toBe('Trần Đình Khoa');
  });

  it('users.name (khác whitespace) ưu tiên hơn fullName hồ sơ', async () => {
    const db = createAuthDb();
    await seedUser(db);
    await db
      .prepare("INSERT INTO profiles (id, user_id, raw_text, structured_json) VALUES ('p-1', ?, 'cv', ?)")
      .bind(USER_ID, JSON.stringify({ fullName: 'Trần Đình Khoa' }))
      .run();
    await db.prepare("UPDATE users SET active_profile_id = 'p-1' WHERE id = ?").bind(USER_ID).run();
    const sessionId = (await createSession(db, USER_ID))!;
    expect((await getSessionUser(db, sessionId))?.name).toBe('An');
  });

  it('D1 chỉ lưu SHA-256 hash của session id — raw id không nằm ở DB (ADR-036)', async () => {
    const db = createAuthDb();
    await seedUser(db);
    const sessionId = (await createSession(db, USER_ID))!;
    const row = await db.prepare('SELECT id FROM sessions').first<{ id: string }>();
    expect(row?.id).toBe(await sha256Hex(sessionId));
    expect(row?.id).not.toBe(sessionId);
  });

  it('deleteOtherSessionsStmt giữ session hiện tại, xóa nốt mọi session khác (ADR-034)', async () => {
    const db = createAuthDb();
    await seedUser(db);
    const keep = (await createSession(db, USER_ID))!;
    const other = (await createSession(db, USER_ID))!;
    await db.batch([await deleteOtherSessionsStmt(db, USER_ID, keep)]);
    expect(await getSessionUser(db, keep)).not.toBeNull();
    expect(await getSessionUser(db, other)).toBeNull();
    // cookie thiếu (undefined) → hash của '' không khớp session nào → xóa hết
    const fresh = (await createSession(db, USER_ID))!;
    await db.batch([await deleteOtherSessionsStmt(db, USER_ID, undefined)]);
    expect(await getSessionUser(db, fresh)).toBeNull();
  });

  it('user bị khóa: createSession từ chối + phiên hiện có chết ngay (ADR-153)', async () => {
    const db = createAuthDb();
    await seedUser(db);
    const sessionId = (await createSession(db, USER_ID))!;
    expect(await getSessionUser(db, sessionId)).not.toBeNull();

    await db.prepare("UPDATE users SET status = 'locked' WHERE id = ?").bind(USER_ID).run();
    // phiên cũ chết ở request kế tiếp — phủ toàn bộ trang + API session
    expect(await getSessionUser(db, sessionId)).toBeNull();
    // đăng nhập mới (mọi call site) bị từ chối tại createSession
    expect(await createSession(db, USER_ID)).toBeNull();

    await db.prepare("UPDATE users SET status = 'active' WHERE id = ?").bind(USER_ID).run();
    expect(await createSession(db, USER_ID)).not.toBeNull();
  });

  it('session hết hạn → null (format expires_at là YYYY-MM-DD HH:MM:SSZ)', async () => {
    const db = createAuthDb();
    await seedUser(db);
    await db
      .prepare("INSERT INTO sessions (id, user_id, expires_at) VALUES ('expired', ?, '2000-01-01 00:00:00Z')")
      .bind(USER_ID)
      .run();
    expect(await getSessionUser(db, 'expired')).toBeNull();
  });

  it('sessionId thiếu/không tồn tại → null', async () => {
    const db = createAuthDb();
    await seedUser(db);
    expect(await getSessionUser(db, undefined)).toBeNull();
    expect(await getSessionUser(db, 'khong-ton-tai')).toBeNull();
  });

  it('deleteSession xóa vĩnh viễn khỏi D1', async () => {
    const db = createAuthDb();
    await seedUser(db);
    const sessionId = (await createSession(db, USER_ID))!;
    await deleteSession(db, sessionId);
    expect(await getSessionUser(db, sessionId)).toBeNull();
    // xóa session không tồn tại không ném lỗi
    await deleteSession(db, undefined);
    await deleteSession(db, 'khong-ton-tai');
  });

  it('cookie options: httpOnly + lax; secure tắt hẳn khi dev (localhost/tunnel http), bật khi build thật + không local', () => {
    const local = sessionCookieOptions(testEnv({ ENVIRONMENT: 'local' }));
    expect(local).toMatchObject({ path: '/', httpOnly: true, sameSite: 'lax', secure: false });

    // Dev chạy platformProxy env staging (ADR-123): tunnel cloudflared là http
    // thường — cookie Secure bị browser từ chối ngoài localhost → phải tắt.
    const devStaging = sessionCookieOptions(testEnv({ ENVIRONMENT: 'staging' }));
    expect(devStaging.secure).toBe(false);
    expect(SESSION_COOKIE).toBe('cvm_session');

    // Build thật (DEV=false) + production → Secure bật như cũ.
    vi.stubEnv('DEV', false);
    try {
      const prod = sessionCookieOptions(testEnv({ ENVIRONMENT: 'production' }));
      expect(prod.secure).toBe(true);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
