import type { AstroCookies } from 'astro';
import { describe, expect, it } from 'vitest';
import { createAuthDb, testEnv, AUTH_SECRET } from '@/testing/d1';
import { DELETE as deleteAccount } from './account';

// ADR-220 (run-3): xoá tài khoản cần yếu tố xác nhận — passkey step-up khi có
// passkey; không có passkey thì session + same-origin là tất cả những gì user
// có (ADR-293: bỏ luôn nhánh mật khẩu).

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

async function seed(db: D1Database, userId: string): Promise<void> {
  await db
    .prepare('INSERT INTO users (id, primary_auth_key, email, name, onboarded) VALUES (?, ?, ?, ?, 1)')
    .bind(userId, `email:${userId}@x`, `${userId}@x`, 'A')
    .run();
  await db.prepare("INSERT INTO user_emails (email, user_id, verified_at) VALUES (?, ?, datetime('now'))").bind(`${userId}@x`, userId).run();
}

describe('DELETE /api/account — cổng xác nhận (ADR-220, ADR-293)', () => {
  it('tài khoản có passkey: thiếu step-up → 403 method=passkey; assertion rác → vẫn 403, KHÔNG xoá', async () => {
    const db = createAuthDb();
    await seed(db, 'u-pk');
    await db.prepare("INSERT INTO passkey_credentials (id, user_id, public_key, counter, device_type, backed_up) VALUES ('pk-1', 'u-pk', 'AAAA', 0, 'singleDevice', 0)").run();

    for (const body of [undefined, { stepup: { id: 'pk-1', rác: true } }]) {
      const res = await deleteAccount({ locals: locals(db, 'u-pk'), request: req(body), url: new URL(`${BASE}/api/account`), cookies: cookieJar() } as unknown as Parameters<typeof deleteAccount>[0]);
      expect(res.status).toBe(403);
      await expect(res.json()).resolves.toMatchObject({ error: 'confirmation_required', method: 'passkey' });
    }
    const left = await db.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>();
    expect(left?.n).toBe(1);
  });

  it('không có passkey (ADR-293: không còn nhánh mật khẩu): session + same-origin đủ → xoá', async () => {
    const db = createAuthDb();
    await seed(db, 'u-plain');
    const res = await deleteAccount({ locals: locals(db, 'u-plain'), request: req(), url: new URL(`${BASE}/api/account`), cookies: cookieJar() } as unknown as Parameters<typeof deleteAccount>[0]);
    expect(res.status).toBe(200);
    const left = await db.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>();
    expect(left?.n).toBe(0); // FK cascade dọn user_emails
  });

  // ADR-346: orders giữ lại làm chứng từ nhưng meta_json (nguyên bản tin SePay)
  // phải bị khử nhận dạng — /terms §9 hứa "chứng từ kế toán không kèm thông tin định danh".
  it('ADR-346: orders.meta_json khử nhận dạng khi xoá tài khoản; cột chứng từ giữ nguyên; đơn user khác không bị đụng', async () => {
    const db = createAuthDb();
    await seed(db, 'u-gone');
    await seed(db, 'u-stay');
    const sepayPayload = JSON.stringify({ id: 777, content: 'VNHABCDE01 NGUYEN VAN A 0901234567', transferAmount: 99000 });
    await db.batch([
      db.prepare("INSERT INTO orders (id, code, user_id, pack_id, credits, amount_vnd, status, sepay_txn_id, paid_amount_vnd, paid_at, meta_json) VALUES ('o-gone', 'VNHGONE01', 'u-gone', 'pack_10', 10, 99000, 'paid', '777', 99000, datetime('now'), ?)").bind(sepayPayload),
      db.prepare("INSERT INTO orders (id, code, user_id, pack_id, credits, amount_vnd, status, paid_amount_vnd, paid_at, meta_json) VALUES ('o-stay', 'VNHSTAY01', 'u-stay', 'pack_10', 10, 99000, 'paid', 99000, datetime('now'), ?)").bind(sepayPayload),
    ]);

    const res = await deleteAccount({ locals: locals(db, 'u-gone'), request: req(), url: new URL(`${BASE}/api/account`), cookies: cookieJar() } as unknown as Parameters<typeof deleteAccount>[0]);
    expect(res.status).toBe(200);

    const gone = await db.prepare("SELECT code, status, amount_vnd, sepay_txn_id, paid_amount_vnd, paid_at, meta_json FROM orders WHERE id = 'o-gone'").first<Record<string, unknown>>();
    expect(gone).toMatchObject({ code: 'VNHGONE01', status: 'paid', amount_vnd: 99000, sepay_txn_id: '777', paid_amount_vnd: 99000 });
    expect(gone?.paid_at).toBeTruthy(); // chứng từ kế toán còn đủ để đối soát
    expect(JSON.parse(gone!.meta_json as string)).toEqual({ scrubbed: 'account_deleted', scrubbedAt: expect.any(String) });
    expect(String(gone?.meta_json)).not.toMatch(/NGUYEN VAN A|0901234567|VNHABCDE01/);

    const stay = await db.prepare("SELECT meta_json FROM orders WHERE id = 'o-stay'").first<{ meta_json: string }>();
    expect(stay?.meta_json).toBe(sepayPayload); // WHERE user_id — đơn người khác nguyên vẹn
    const users = await db.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>();
    expect(users?.n).toBe(1);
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
