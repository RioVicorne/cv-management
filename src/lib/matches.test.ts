import { describe, expect, it } from 'vitest';
import { createAuthDb } from '@/testing/d1';
import { filterRecentlyMatched } from './matches';

// ADR-054: match chỉ "tươi" khi còn trong TTL VÀ profile chưa được rebuild sau
// lần match đó — sửa ví (profiles.updated_at nhích) phải huỷ tư cách tái sử dụng.

const USER = 'u-m';
const PROFILE = 'p-m';

async function seedJob(db: D1Database, jobId: string): Promise<void> {
  await db
    .prepare(
      "INSERT INTO jobs (id, source, external_id, title, url, description) VALUES (?, 'remoteok', ?, 'Dev', 'https://example.com', 'JD')"
    )
    .bind(jobId, jobId)
    .run();
}

async function seedMatch(db: D1Database, jobId: string, createdExpr: string): Promise<void> {
  await seedJob(db, jobId);
  await db
    .prepare(
      `INSERT INTO matches (id, profile_id, job_id, score, created_at)
       VALUES (?, ?, ?, 80, ${createdExpr})`
    )
    .bind(`m-${jobId}`, PROFILE, jobId)
    .run();
}

async function setProfileUpdated(db: D1Database, updatedExpr: string): Promise<void> {
  await db
    .prepare(`UPDATE profiles SET updated_at = ${updatedExpr} WHERE id = ?`)
    .bind(PROFILE)
    .run();
}

async function setup(): Promise<D1Database> {
  const db = createAuthDb();
  await db
    .prepare("INSERT INTO users (id, primary_auth_key, email, name, onboarded) VALUES (?, 'google:x', 'm@example.com', 'M', 1)")
    .bind(USER)
    .run();
  await db
    .prepare("INSERT INTO profiles (id, user_id, raw_text, structured_json) VALUES (?, ?, 'raw', '{}')")
    .bind(PROFILE, USER)
    .run();
  await db.prepare("UPDATE users SET active_profile_id = ? WHERE id = ?").bind(PROFILE, USER).run();
  return db;
}

describe('filterRecentlyMatched (TTL + đối chiếu profiles.updated_at — ADR-054)', () => {
  it('profile chưa đổi → match trong TTL vẫn tươi, được tái sử dụng', async () => {
    const db = await setup();
    await seedMatch(db, 'job-1', "datetime('now', '-2 days')");
    await seedMatch(db, 'job-2', "datetime('now', '-2 days')");
    await setProfileUpdated(db, "datetime('now', '-3 days')"); // sửa TRƯỚC lần match

    const fresh = await filterRecentlyMatched(db, PROFILE, ['job-1', 'job-2', 'job-khac']);
    expect(fresh.has('job-1')).toBe(true);
    expect(fresh.has('job-2')).toBe(true);
    expect(fresh.has('job-khac')).toBe(false); // chưa từng match
  });

  it('sửa ví SAU lần match (updated_at > created_at) → match cũ mất tư cách tươi, sẽ được tính lại', async () => {
    const db = await setup();
    await seedMatch(db, 'job-1', "datetime('now', '-2 days')");
    await setProfileUpdated(db, "datetime('now', '-1 day')"); // rebuild sau match 1 ngày

    const fresh = await filterRecentlyMatched(db, PROFILE, ['job-1']);
    expect(fresh.size).toBe(0);
  });

  it('hết TTL thì dù profile không đổi cũng không tươi', async () => {
    const db = await setup();
    await seedMatch(db, 'job-1', "datetime('now', '-10 days')");
    await setProfileUpdated(db, "datetime('now', '-11 days')");

    const fresh = await filterRecentlyMatched(db, PROFILE, ['job-1']);
    expect(fresh.size).toBe(0);
  });

  it('danh sách rỗng → set rỗng, không chạm DB', async () => {
    const db = await setup();
    const fresh = await filterRecentlyMatched(db, PROFILE, []);
    expect(fresh.size).toBe(0);
  });
});
