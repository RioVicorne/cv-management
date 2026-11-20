import { describe, expect, it } from 'vitest';
import { createAuthDb } from '@/testing/d1';
import { getCreditsOverview } from './credits-stats';

// CODE-003 (audit run-4): composition layer /credits — balances (truyền sẵn
// hoặc đọc users), orders pending-trước, usage tháng loại cache_hit và bản
// lỗi. (ADR-285: bỏ vé việc — chỉ còn MỘT pool credit.)

const USER = 'u-cred-1';

async function seedUser(db: D1Database): Promise<void> {
  await db
    .prepare(
      "INSERT INTO users (id, primary_auth_key, email, name, onboarded, match_credits) VALUES (?, 'google:cs1', ?, 'An', 1, 17)",
    )
    .bind(USER, `${USER}@example.com`)
    .run();
}

async function seedUsage(db: D1Database): Promise<void> {
  const insert = (id: string, task: string, cacheHit: number, status: string, dayOffset = 0) =>
    db
      .prepare(
        "INSERT INTO llm_usage (id, user_id, task, provider, status, cache_hit, created_at) VALUES (?, ?, ?, 'gemini', ?, ?, datetime('now', ?))",
      )
      .bind(id, USER, task, status, cacheHit, `-${dayOffset} days`)
      .run();
  await insert('lu-1', 'match', 0, 'ok');
  await insert('lu-2', 'match', 0, 'ok');
  await insert('lu-3', 'match', 1, 'ok'); // cache hit — không đếm
  await insert('lu-4', 'match', 0, 'schema_error'); // lỗi — không đếm
  await insert('lu-5', 'tailor', 0, 'ok');
  await insert('lu-6', 'match', 0, 'ok', 40); // tháng trước — không đếm
}

describe('credits-stats service', () => {
  it('getCreditsOverview: ghép balances + orders + usage', async () => {
    const db = createAuthDb();
    await seedUser(db);
    await seedUsage(db);

    // Đơn: pending tạo SAU vẫn đứng trước paid
    await db
      .prepare("INSERT INTO orders (id, code, user_id, pack_id, credits, amount_vnd, status) VALUES ('o-1', 'VNA1', ?, 'pack_10', 10, 99000, 'paid')")
      .bind(USER)
      .run();
    await db
      .prepare("INSERT INTO orders (id, code, user_id, pack_id, credits, amount_vnd, status) VALUES ('o-2', 'VNA2', ?, 'pack_25', 25, 199000, 'pending')")
      .bind(USER)
      .run();

    const overview = await getCreditsOverview(db, USER);

    expect(overview.balances).toEqual({ credits: 17 });
    expect(overview.orders.map((o) => o.code)).toEqual(['VNA2', 'VNA1']); // pending trước
    expect(overview.orders[0].amountVnd).toBe(199000);
    const match = overview.monthUsage.find((u) => u.task === 'match');
    const tailor = overview.monthUsage.find((u) => u.task === 'tailor');
    expect(match?.runs).toBe(2); // bỏ cache_hit + lỗi + tháng trước
    expect(tailor?.runs).toBe(1);
  });

  it('getCreditsOverview: balances truyền sẵn thì không đếm lại từ users; user lạ → 0', async () => {
    const db = createAuthDb();
    await seedUser(db);
    await seedUsage(db);

    const withArg = await getCreditsOverview(db, USER, { credits: 5 });
    expect(withArg.balances.credits).toBe(5);

    const stranger = await getCreditsOverview(db, 'khong-ton-tai');
    expect(stranger.balances).toEqual({ credits: 0 });
    expect(stranger.orders).toEqual([]);
  });
});
