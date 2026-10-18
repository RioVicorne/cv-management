import { describe, expect, it } from 'vitest';
import { createSession, deleteSession, getSessionUser, newSessionId, sessionCookieOptions, SESSION_COOKIE } from '@/lib/auth/session';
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
    const sessionId = await createSession(db, USER_ID);
    const user = await getSessionUser(db, sessionId);
    expect(user).toEqual({
      id: USER_ID,
      email: 'a@example.com',
      name: 'An',
      avatarUrl: null,
      onboarded: true,
    });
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
    const sessionId = await createSession(db, USER_ID);
    await deleteSession(db, sessionId);
    expect(await getSessionUser(db, sessionId)).toBeNull();
    // xóa session không tồn tại không ném lỗi
    await deleteSession(db, undefined);
    await deleteSession(db, 'khong-ton-tai');
  });

  it('cookie options: httpOnly + lax, chỉ bật secure khi không phải local', () => {
    const local = sessionCookieOptions(testEnv({ ENVIRONMENT: 'local' }));
    expect(local).toMatchObject({ path: '/', httpOnly: true, sameSite: 'lax', secure: false });

    const prod = sessionCookieOptions(testEnv({ ENVIRONMENT: 'production' }));
    expect(prod.secure).toBe(true);
    expect(SESSION_COOKIE).toBe('cvm_session');
  });
});
