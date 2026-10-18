import { describe, expect, it } from 'vitest';
import { createSession, getSessionUser, SESSION_COOKIE } from '@/lib/auth/session';
import { POST } from '@/pages/api/auth/logout';
import { createAuthDb, createTestCookies, testEnv, type TestCookies } from '@/testing/d1';

const LOGOUT_URL = 'https://app.example.com/api/auth/logout';

function context(db: D1Database, testCookies: TestCookies, origin?: string) {
  const { cookies } = testCookies;
  return {
    cookies,
    locals: { runtime: { env: { ...testEnv(), DB: db } } },
    request: new Request(LOGOUT_URL, { method: 'POST', headers: origin ? { origin } : {} }),
    url: new URL(LOGOUT_URL),
    redirect: (href: string, status = 302) => new Response(null, { status, headers: { Location: href } }),
  } as unknown as Parameters<typeof POST>[0];
}

describe('POST /api/auth/logout (Origin check chống force-logout CSRF)', () => {
  it('origin khớp → xóa session khỏi D1, xóa cookie, redirect /', async () => {
    const db = createAuthDb();
    const testCookies = createTestCookies();
    await db.prepare("INSERT INTO users (id, primary_auth_key, email, onboarded) VALUES ('u-1', 'google:s1', 'a@example.com', 1)").run();
    const sessionId = await createSession(db, 'u-1');
    testCookies.cookies.set(SESSION_COOKIE, sessionId);

    const res = await POST(context(db, testCookies, 'https://app.example.com'));
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/');
    expect(await getSessionUser(db, sessionId)).toBeNull();
    expect(testCookies.store.has(SESSION_COOKIE)).toBe(false);
  });

  it('origin khác → 403, session giữ nguyên', async () => {
    const db = createAuthDb();
    const testCookies = createTestCookies();
    await db.prepare("INSERT INTO users (id, primary_auth_key, email, onboarded) VALUES ('u-1', 'google:s1', 'a@example.com', 1)").run();
    const sessionId = await createSession(db, 'u-1');
    testCookies.cookies.set(SESSION_COOKIE, sessionId);

    const res = await POST(context(db, testCookies, 'https://evil.example'));
    expect(res.status).toBe(403);
    expect(await getSessionUser(db, sessionId)).not.toBeNull();
  });

  it('thiếu Origin (curl…) → 403', async () => {
    const db = createAuthDb();
    const testCookies = createTestCookies();
    const res = await POST(context(db, testCookies));
    expect(res.status).toBe(403);
  });
});
