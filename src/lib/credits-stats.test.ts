import { describe, expect, it } from 'vitest';
import { createAuthDb } from '@/testing/d1';
import {
  estimateDaysLeft,
  getCreditsOverview,
  getUsagePeriodStats,
  hasAccountActivity,
  resolveUsagePeriod,
} from './credits-stats';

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

// ADR-353: kỳ xem lượt dùng + gom theo ngày giờ Việt Nam + ước tính ngày còn đủ.

describe('credits-stats usage period (ADR-353)', () => {
  // 25/11 18:30 UTC = 26/11 01:30 giờ Việt Nam
  const NOW = new Date('2026-11-25T18:30:00Z');

  it('resolveUsagePeriod: mốc theo giờ Việt Nam, giá trị lạ về "Tháng này"', () => {
    expect(resolveUsagePeriod('month', NOW)).toMatchObject({
      label: 'Tháng này',
      phrase: 'tháng này',
      since: '2026-11-01',
      until: '2026-11-26',
    });
    expect(resolveUsagePeriod('7d', NOW)).toMatchObject({
      label: '7 ngày',
      phrase: '7 ngày qua',
      since: '2026-11-20',
      until: '2026-11-26',
    });
    expect(resolveUsagePeriod('30d', NOW)).toMatchObject({ since: '2026-10-28', until: '2026-11-26' });
    expect(resolveUsagePeriod('khong-ro', NOW).id).toBe('month');
    expect(resolveUsagePeriod(['7d'], NOW).id).toBe('month');
    expect(resolveUsagePeriod(undefined, NOW).id).toBe('month');
    // 7 ngày lùi từ ngày 2/12 phải chạm sang tháng 11
    expect(resolveUsagePeriod('7d', new Date('2026-12-01T18:30:00Z'))).toMatchObject({
      since: '2026-11-26',
      until: '2026-12-02',
    });
  });

  it('getUsagePeriodStats: gom theo ngày giờ Việt Nam, đủ mọi ngày của kỳ, bỏ cache + lỗi', async () => {
    const db = createAuthDb();
    await seedUser(db);
    const insert = (id: string, task: string, cacheHit: number, status: string, createdAt: string) =>
      db
        .prepare(
          "INSERT INTO llm_usage (id, user_id, task, provider, status, cache_hit, created_at) VALUES (?, ?, ?, 'gemini', ?, ?, ?)",
        )
        .bind(id, USER, task, status, cacheHit, createdAt)
        .run();
    await insert('d-1', 'match', 0, 'ok', '2026-11-25 16:59:00'); // 23:59 ngày 25/11 VN
    await insert('d-2', 'match', 0, 'ok', '2026-11-25 17:00:00'); // 00:00 ngày 26/11 VN
    await insert('d-3', 'match', 0, 'ok', '2026-11-25 18:30:00'); // 01:30 ngày 26/11 VN
    await insert('d-4', 'coach', 0, 'ok', '2026-11-25 18:30:00');
    await insert('d-5', 'match', 1, 'ok', '2026-11-25 18:30:00'); // cache — không đếm
    await insert('d-6', 'match', 0, 'timeout', '2026-11-25 18:30:00'); // lỗi — không đếm
    await insert('d-7', 'match', 0, 'ok', '2026-11-19 10:00:00'); // 19/11 — ngoài 7 ngày qua

    const stats = await getUsagePeriodStats(db, USER, resolveUsagePeriod('7d', NOW));

    expect(stats.days.map((d) => d.label)).toEqual(['20/11', '21/11', '22/11', '23/11', '24/11', '25/11', '26/11']);
    expect(stats.days.map((d) => d.runs)).toEqual([0, 0, 0, 0, 0, 1, 3]); // 26/11: 2 lượt match + 1 lượt coach
    expect(stats.total).toBe(4);
    expect(stats.max).toBe(3);
    expect(stats.byTask).toEqual([
      { task: 'match', runs: 3 }, // d-1 + d-2 + d-3 (bỏ d-5 cache, d-6 lỗi, d-7 ngoài kỳ)
      { task: 'coach', runs: 1 },
    ]);
  });

  it('getUsagePeriodStats: user chưa chạy AI → kỳ trống, total 0', async () => {
    const db = createAuthDb();
    const stats = await getUsagePeriodStats(db, 'chua-chay', resolveUsagePeriod('month', NOW));
    expect(stats.total).toBe(0);
    expect(stats.byTask).toEqual([]);
    expect(stats.days).toHaveLength(26);
    expect(stats.days.every((d) => d.runs === 0)).toBe(true);
  });

  it('estimateDaysLeft: chia số Job cho nhịp mỗi ngày; chưa có dữ liệu → null; hết Job → 0', () => {
    expect(estimateDaysLeft(19, 33, 25)).toBeCloseTo(14.39, 1);
    expect(estimateDaysLeft(0, 33, 25)).toBe(0);
    expect(estimateDaysLeft(-2, 33, 25)).toBe(0);
    expect(estimateDaysLeft(19, 0, 25)).toBeNull();
    expect(estimateDaysLeft(19, 33, 0)).toBeNull();
  });

  it('hasAccountActivity: chỉ true khi đã chạy AI thành công hoặc đã có đơn mua', async () => {
    const db = createAuthDb();
    await db.prepare("INSERT INTO users (id, primary_auth_key, email, name, onboarded, match_credits) VALUES (?, 'google:cs2', ?, 'Binh', 1, 3)").bind(USER, `${USER}@example.com`).run();
    const insert = (id: string, cacheHit: number, status: string) =>
      db
        .prepare("INSERT INTO llm_usage (id, user_id, task, provider, status, cache_hit, created_at) VALUES (?, ?, 'match', 'gemini', ?, ?, datetime('now', '-40 days'))")
        .bind(id, USER, status, cacheHit)
        .run();

    expect(await hasAccountActivity(db, USER)).toBe(false); // tài khoản mới
    await insert('a-1', 1, 'ok'); // cache — không tính
    await insert('a-2', 0, 'timeout'); // lỗi — không tính
    expect(await hasAccountActivity(db, USER)).toBe(false);
    await insert('a-3', 0, 'ok'); // tháng trước vẫn tính
    expect(await hasAccountActivity(db, USER)).toBe(true);
  });

  it('hasAccountActivity: chỉ có đơn mua (chưa chạy AI) cũng là đã bắt đầu dùng', async () => {
    const db = createAuthDb();
    await db.prepare("INSERT INTO users (id, primary_auth_key, email, name, onboarded, match_credits) VALUES (?, 'google:cs3', ?, 'Chi', 1, 10)").bind(USER, `${USER}@example.com`).run();
    expect(await hasAccountActivity(db, USER)).toBe(false);
    await db.prepare("INSERT INTO orders (id, code, user_id, pack_id, credits, amount_vnd, status) VALUES ('o-act', 'VNA3', ?, 'pack_10', 10, 99000, 'paid')").bind(USER).run();
    expect(await hasAccountActivity(db, USER)).toBe(true);
  });
});
