import { describe, expect, it } from 'vitest';
import { createAuthDb } from '@/testing/d1';
import { getCreditsOverview } from './credits-stats';

// CODE-003 (audit run-4): composition layer /credits — balances (truyền sẵn
// hoặc đọc users), vé còn hạn, orders pending-trước, usage tháng loại cache_hit
// và bản lỗi.

const USER = 'u-cred-1';

async function seedUser(db: D1Database): Promise<void> {
  await db
    .prepare(
      "INSERT INTO users (id, primary_auth_key, email, name, onboarded, match_credits, followup_credits) VALUES (?, 'google:cs1', ?, 'An', 1, 17, 3)",
    )
    .bind(USER, `${USER}@example.com`)
    .run();
}

async function seedJob(db: D1Database, jobId: string): Promise<void> {
  await db
    .prepare("INSERT INTO jobs (id, source, external_id, title, url, description) VALUES (?, 'remoteok', ?, 'React dev', 'https://example.com/j', 'React')")
    .bind(jobId, `ext-${jobId}`)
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
  it('getCreditsOverview: ghép balances + tickets + orders + usage', async () => {
    const db = createAuthDb();
    await seedUser(db);
    await seedJob(db, 'j-cs-1');
    await seedUsage(db);

    // Vé: 1 còn hạn + 1 hết hạn (khác job — bảng UNIQUE(user_id, job_id))
    await db
      .prepare("INSERT INTO followup_tickets (id, user_id, job_id, expires_at) VALUES ('tk-1', ?, 'j-cs-1', datetime('now', '+10 days'))")
      .bind(USER)
      .run();
    await seedJob(db, 'j-cs-2');
    await db
      .prepare("INSERT INTO followup_tickets (id, user_id, job_id, expires_at) VALUES ('tk-2', ?, 'j-cs-2', datetime('now', '-1 days'))")
      .bind(USER)
      .run();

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

    expect(overview.balances).toEqual({ matchCredits: 17, followupCredits: 3 });
    expect(overview.tickets.map((t) => t.id)).toEqual(['tk-1']); // chỉ vé còn hạn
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

    const withArg = await getCreditsOverview(db, USER, { matchCredits: 5, followupCredits: 0 });
    expect(withArg.balances.matchCredits).toBe(5);

    const stranger = await getCreditsOverview(db, 'khong-ton-tai');
    expect(stranger.balances).toEqual({ matchCredits: 0, followupCredits: 0 });
    expect(stranger.orders).toEqual([]);
    expect(stranger.tickets).toEqual([]);
  });
});
