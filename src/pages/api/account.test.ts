import type { AstroCookies } from 'astro';
import { describe, expect, it } from 'vitest';
import { createAuthDb, testEnv, AUTH_SECRET } from '@/testing/d1';
import { hashPassword } from '@/lib/auth/password';
import { DELETE as deleteAccount } from './account';

// ADR-220 (run-3): xoá tài khoản cần yếu tố xác nhận — passkey step-up khi có
// passkey, mật khẩu khi tài khoản mật khẩu, OAuth-only thì session+same-origin.

const BASE = 'https://app.example.com';

function r2Stub() {
  return {
    async list() {
      return { objects: [], truncated: false };
    },
    async delete() {
      return undefined;
    },
  } as unknown as R2Bucket;
}

function locals(db: D1Database, userId: string): App.Locals {
  return {
    runtime: { env: testEnv({ DB: db, STORAGE: r2Stub(), AUTH_SECRET }) },
    user: { id: userId, email: 'a@example.com', name: 'A', avatarUrl: null, onboarded: true },
  } as unknown as App.Locals;
}

function req(body?: unknown): Request {
  return new Request(`${BASE}/api/account`, {
    method: 'DELETE',
    headers: { 'content-type': 'application/json', origin: BASE },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function seed(db: D1Database, userId: string, passwordHash: string | null): Promise<void> {
  await db
    .prepare('INSERT INTO users (id, primary_auth_key, email, name, password_hash, onboarded) VALUES (?, ?, ?, ?, ?, 1)')
    .bind(userId, `email:${userId}@x`, `${userId}@x`, 'A', passwordHash)
    .run();
  await db.prepare("INSERT INTO user_emails (email, user_id, verified_at) VALUES (?, ?, datetime('now'))").bind(`${userId}@x`, userId).run();
}

describe('DELETE /api/account — cổng xác nhận (ADR-220)', () => {
  it('tài khoản mật khẩu: thiếu/sai mật khẩu → 403 confirmation_required (method=password); đúng mật khẩu → xoá', async () => {
    const db = createAuthDb();
    await seed(db, 'u-pw', await hashPassword('mat-khau-manh'));

    const no = await deleteAccount({ locals: locals(db, 'u-pw'), request: req(), url: new URL(`${BASE}/api/account`), cookies: cookieJar() } as unknown as Parameters<typeof deleteAccount>[0]);
    expect(no.status).toBe(403);
    await expect(no.json()).resolves.toMatchObject({ error: 'confirmation_required', method: 'password' });

    const wrong = await deleteAccount({ locals: locals(db, 'u-pw'), request: req({ password: 'sai-roi' }), url: new URL(`${BASE}/api/account`), cookies: cookieJar() } as unknown as Parameters<typeof deleteAccount>[0]);
    expect(wrong.status).toBe(403);

    const ok = await deleteAccount({ locals: locals(db, 'u-pw'), request: req({ password: 'mat-khau-manh' }), url: new URL(`${BASE}/api/account`), cookies: cookieJar() } as unknown as Parameters<typeof deleteAccount>[0]);
    expect(ok.status).toBe(200);
    const left = await db.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>();
    expect(left?.n).toBe(0); // FK cascade dọn user_emails
  });

  it('tài khoản có passkey: thiếu step-up → 403 method=passkey; assertion rác → vẫn 403, KHÔNG xoá', async () => {
    const db = createAuthDb();
    await seed(db, 'u-pk', null);
    await db.prepare("INSERT INTO passkey_credentials (id, user_id, public_key, counter, device_type, backed_up) VALUES ('pk-1', 'u-pk', 'AAAA', 0, 'singleDevice', 0)").run();

    for (const body of [undefined, { stepup: { id: 'pk-1', rác: true } }]) {
      const res = await deleteAccount({ locals: locals(db, 'u-pk'), request: req(body), url: new URL(`${BASE}/api/account`), cookies: cookieJar() } as unknown as Parameters<typeof deleteAccount>[0]);
      expect(res.status).toBe(403);
      await expect(res.json()).resolves.toMatchObject({ error: 'confirmation_required', method: 'passkey' });
    }
    const left = await db.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>();
    expect(left?.n).toBe(1);
  });

  it('tài khoản OAuth-only (không passkey, không mật khẩu): session + same-origin đủ → xoá', async () => {
    const db = createAuthDb();
    await seed(db, 'u-oauth', null);
    const res = await deleteAccount({ locals: locals(db, 'u-oauth'), request: req(), url: new URL(`${BASE}/api/account`), cookies: cookieJar() } as unknown as Parameters<typeof deleteAccount>[0]);
    expect(res.status).toBe(200);
  });
});

// AstroCookies stub tối giản — route chỉ cookies.delete(SESSION_COOKIE)
function cookieJar() {
  return {
    delete(_name: string, _opts?: unknown) {
      return undefined;
    },
    get(_name: string) {
      return undefined;
    },
  } as unknown as AstroCookies;
}
