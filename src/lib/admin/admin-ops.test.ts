// Tests cho admin service layer (ADR-153): audit log, lock/unlock/revoke sessions,
// guard API admin, aggregates llm_usage. D1 stub chạy SQL thật trên node:sqlite
// nạp từ chain migrations (src/testing/d1.ts) nên CHECK/DEFAULT của migration
// 0018 đều có hiệu lực.
import { describe, expect, it } from 'vitest';
import { createAuthDb, testEnv } from '@/testing/d1';
import { createAdminSession } from '@/lib/auth/admin-session';
import { adminApiGuard } from '@/lib/admin/api';
import {
  listAdminAudit,
  writeAdminAudit,
  REASON_MAX_LENGTH,
  type AdminAuditRow,
} from '@/lib/admin/audit';
import { getUserStatus, lockUser, revokeUserSessions, unlockUser } from '@/lib/admin/users';
import {
  aiUsageByModel,
  aiUsageRecentErrors,
  aiUsageTopUsers,
  aiUsageTotals,
} from '@/lib/admin/usage';

const USER_ID = 'user-a';

async function seedUser(db: D1Database, id = USER_ID, email = 'a@example.com'): Promise<void> {
  await db
    .prepare("INSERT INTO users (id, primary_auth_key, email, name, onboarded) VALUES (?, 'google:sub-a', ?, 'A', 1)")
    .bind(id, email)
    .run();
}

describe('admin audit log (ADR-153)', () => {
  it('ghi + đọc lại theo thời gian giảm dần, đủ trường', async () => {
    const db = createAuthDb();
    // dòng cũ trực tiếp (created_at tùy ý) để xác minh thứ tự DESC — writeAdminAudit
    // luôn ghi "now" nên 2 dòng cùng giây sẽ hòa theo tiebreak id, không so được
    await db
      .prepare(
        `INSERT INTO admin_audit_logs (id, actor, action, target_user_id, result, created_at)
         VALUES ('old-row', 'op', 'user_unlock', 'u-old', 'ok', '2000-01-01 00:00:00')`
      )
      .run();
    await writeAdminAudit(db, { actor: 'op', action: 'user_lock', targetUserId: USER_ID, result: 'ok', reason: 'vi phạm', meta: { sessions: 0 } });
    await writeAdminAudit(db, { actor: 'op', action: 'admin_login', result: 'ok' });
    const page = await listAdminAudit(db, {}, 1, 25);
    expect(page.total).toBe(3);
    expect(page.rows.map((r) => r.action)).toContain('admin_login');
    expect(page.rows.map((r) => r.action)).toContain('user_lock');
    expect(page.rows[page.rows.length - 1].id).toBe('old-row'); // cũ nhất xuống cuối
    const lockRow = page.rows.find((r) => r.action === 'user_lock') as AdminAuditRow;
    expect(lockRow.actor).toBe('op');
    expect(lockRow.target_user_id).toBe(USER_ID);
    expect(lockRow.reason).toBe('vi phạm');
    expect(JSON.parse(lockRow.meta_json!)).toEqual({ sessions: 0 });
  });

  it('lọc theo action / result / targetUserId + phân trang', async () => {
    const db = createAuthDb();
    await writeAdminAudit(db, { actor: 'op', action: 'user_lock', targetUserId: 'u1', result: 'ok' });
    await writeAdminAudit(db, { actor: 'op', action: 'user_unlock', targetUserId: 'u2', result: 'ok' });
    await writeAdminAudit(db, { actor: 'op', action: 'user_lock', targetUserId: 'u3', result: 'error' });

    expect((await listAdminAudit(db, { action: 'user_lock' }, 1, 25)).total).toBe(2);
    expect((await listAdminAudit(db, { result: 'error' }, 1, 25)).total).toBe(1);
    expect((await listAdminAudit(db, { targetUserId: 'u2' }, 1, 25)).total).toBe(1);
    const paged = await listAdminAudit(db, {}, 2, 2);
    expect(paged.rows).toHaveLength(1); // 3 dòng, pageSize 2 → trang 2 còn 1
  });

  it('reason dài bị cắt về REASON_MAX_LENGTH, meta rỗng không ghi', async () => {
    const db = createAuthDb();
    await writeAdminAudit(db, { actor: 'op', action: 'user_lock', result: 'ok', reason: 'x'.repeat(500), meta: {} });
    const page = await listAdminAudit(db, {}, 1, 25);
    expect(page.rows[0].reason?.length).toBe(REASON_MAX_LENGTH);
    expect(page.rows[0].meta_json).toBeNull();
  });
});

describe('lock/unlock + revoke sessions (ADR-153)', () => {
  it('lock → status locked + locked_at; lock lại là no-op; unlock trả về active', async () => {
    const db = createAuthDb();
    await seedUser(db);
    expect(await getUserStatus(db, USER_ID)).toBe('active');

    expect(await lockUser(db, USER_ID)).toBe(true);
    expect(await getUserStatus(db, USER_ID)).toBe('locked');
    const lockedAt = (await db.prepare('SELECT locked_at FROM users WHERE id = ?').bind(USER_ID).first<{ locked_at: string | null }>())?.locked_at;
    expect(lockedAt).not.toBeNull();

    expect(await lockUser(db, USER_ID)).toBe(false); // đã locked — no-op
    expect(await unlockUser(db, USER_ID)).toBe(true);
    expect(await getUserStatus(db, USER_ID)).toBe('active');
    expect(await unlockUser(db, USER_ID)).toBe(false); // đã active — no-op
  });

  it('user không tồn tại → getUserStatus null, thao tác no-op false', async () => {
    const db = createAuthDb();
    expect(await getUserStatus(db, 'khong-ton-tai')).toBeNull();
    expect(await lockUser(db, 'khong-ton-tai')).toBe(false);
    expect(await unlockUser(db, 'khong-ton-tai')).toBe(false);
  });

  it('revokeUserSessions xóa toàn bộ phiên của user, trả số dòng, lần sau = 0', async () => {
    const db = createAuthDb();
    await seedUser(db);
    await db
      .prepare("INSERT INTO sessions (id, user_id, expires_at) VALUES ('hash-1', ?, '2099-01-01 00:00:00Z')")
      .bind(USER_ID)
      .run();
    await db
      .prepare("INSERT INTO sessions (id, user_id, expires_at) VALUES ('hash-2', ?, '2099-01-01 00:00:00Z')")
      .bind(USER_ID)
      .run();
    expect(await revokeUserSessions(db, USER_ID)).toBe(2);
    expect(await revokeUserSessions(db, USER_ID)).toBe(0);
  });
});

describe('adminApiGuard (ADR-153 + ADR-037)', () => {
  const secret = 'test-secret-0123456789abcdef0123456789abcdef';

  async function post(url: string, origin: string | null): Promise<{ request: Request; url: URL }> {
    return {
      request: new Request(url, { method: 'POST', headers: origin ? { origin } : {} }),
      url: new URL(url),
    };
  }

  it('thiếu cookie / cookie sai → 401 envelope unauthorized', async () => {
    const env = testEnv({ AUTH_SECRET: secret });
    const { request, url } = await post('https://app.example.com/api/admin/users/x/lock', 'https://app.example.com');
    const noCookie = await adminApiGuard(env, undefined, request, url);
    expect(noCookie?.status).toBe(401);
    const badCookie = await adminApiGuard(env, 'garbage.token', request, url);
    expect(badCookie?.status).toBe(401);
  });

  it('cookie đúng + cùng origin → cho qua (null)', async () => {
    const env = testEnv({ AUTH_SECRET: secret });
    const token = await createAdminSession(secret);
    const { request, url } = await post('https://app.example.com/api/admin/users/x/lock', 'https://app.example.com');
    expect(await adminApiGuard(env, token, request, url)).toBeNull();
  });

  it('cookie đúng nhưng origin khác → 403 origin_mismatch', async () => {
    const env = testEnv({ AUTH_SECRET: secret });
    const token = await createAdminSession(secret);
    const { request, url } = await post('https://app.example.com/api/admin/users/x/lock', 'https://evil.example');
    const res = await adminApiGuard(env, token, request, url);
    expect(res?.status).toBe(403);
    const body = (await res!.json()) as { error: string };
    expect(body.error).toBe('origin_mismatch');
  });
});

describe('llm_usage aggregates cho /admin/ai-usage (ADR-153)', () => {
  async function seedUsage(db: D1Database): Promise<void> {
    await seedUser(db, USER_ID, 'a@example.com');
    await db
      .prepare(
        `INSERT INTO llm_usage (id, user_id, task, provider, model, tokens_in, tokens_out, estimated, status, duration_ms)
         VALUES ('u1', ?, 'match', 'bulk-custom', 'gemini-2.5-flash', 1000, 500, 0, 'ok', 120)`
      )
      .bind(USER_ID)
      .run();
    await db
      .prepare(
        `INSERT INTO llm_usage (id, user_id, task, provider, model, tokens_in, tokens_out, estimated, status, duration_ms)
         VALUES ('u2', ?, 'match', 'bulk-custom', 'gemini-2.5-flash', 2000, 1000, 1, 'http_error', 300)`
      )
      .bind(USER_ID)
      .run();
    await db
      .prepare(
        `INSERT INTO llm_usage (id, user_id, task, provider, model, tokens_in, tokens_out, estimated, status, cache_hit)
         VALUES ('u3', ?, 'tailor', 'cache', NULL, 0, 0, 0, 'ok', 1)`
      )
      .bind(USER_ID)
      .run();
  }

  it('aiUsageTotals: attempts bỏ cache-hit, okRate, token, estimated, cacheHits', async () => {
    const db = createAuthDb();
    await seedUsage(db);
    const totals = await aiUsageTotals(db);
    expect(totals.attempts).toBe(2); // 2 attempt thật, dòng cache không tính
    expect(totals.okAttempts).toBe(1);
    expect(totals.okRate).toBe(50);
    expect(totals.tokensIn).toBe(3000);
    expect(totals.tokensOut).toBe(1500);
    expect(totals.estimatedAttempts).toBe(1);
    expect(totals.cacheHits).toBe(1);
    expect(totals.avgDurationMs).toBe(210);
  });

  it('aiUsageByModel: chi phí ước tính = token × MODEL_PRICES, loại cache-hit', async () => {
    const db = createAuthDb();
    await seedUsage(db);
    const rows = await aiUsageByModel(db);
    // cả 2 attempt đều gemini-2.5-flash (0.15/0.60 USD/1M) — http_error vẫn tính tiền thật
    // 3000 in + 1500 out → 0.00045 + 0.0009 = 0.00135
    expect(rows).toHaveLength(1);
    expect(rows[0].model).toBe('gemini-2.5-flash');
    expect(rows[0].n).toBe(2);
    expect(rows[0].costUsd).toBeCloseTo(0.00135, 6);
    expect(rows[0].estimatedShare).toBe(50);
  });

  it('aiUsageTopUsers + aiUsageRecentErrors join users lấy email', async () => {
    const db = createAuthDb();
    await seedUsage(db);
    const top = await aiUsageTopUsers(db, 8);
    expect(top).toHaveLength(1);
    expect(top[0].email).toBe('a@example.com');
    expect(top[0].n).toBe(2);

    const errors = await aiUsageRecentErrors(db, 10);
    expect(errors).toHaveLength(1);
    expect(errors[0].status).toBe('http_error');
    expect(errors[0].model).toBe('gemini-2.5-flash');
  });

  it('bảng rỗng: totals 0/okRate null, các list rỗng — không throw', async () => {
    const db = createAuthDb();
    const totals = await aiUsageTotals(db);
    expect(totals.attempts).toBe(0);
    expect(totals.okRate).toBeNull();
    expect(await aiUsageByModel(db)).toEqual([]);
    expect(await aiUsageTopUsers(db)).toEqual([]);
    expect(await aiUsageRecentErrors(db)).toEqual([]);
  });
});
