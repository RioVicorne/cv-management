import { describe, expect, it } from 'vitest';
import { createAuthDb } from '@/testing/d1';
import { getFreshRoadmap, getOwnedLatestRoadmap, saveRoadmap } from './roadmaps';
import type { Roadmap } from '@/lib/schemas/roadmap';

// CODE-003 (audit run-4): service roadmaps từng không có file test riêng (một
// phần được phủ qua profiles.test.ts) — file này phủ đủ vòng TTL/ownership/rác.

const USER = 'u-road-1';
const OTHER = 'u-road-2';

const ROADMAP: Roadmap = {
  summary: 'Bù React trong 2 tuần',
  totalHours: 12,
  steps: [
    {
      order: 1,
      skill: 'React',
      priority: 'bat_buoc',
      title: 'Hook cơ bản',
      why: 'JD yêu cầu',
      resourceType: 'khoa_hoc',
      resourceHint: 'khoa React co ban tren Udemy',
      estimatedHours: 6,
    },
  ],
};

async function seedUsers(db: D1Database): Promise<void> {
  for (const [id, key] of [
    [USER, 'google:r1'],
    [OTHER, 'google:r2'],
  ] as const) {
    await db
      .prepare("INSERT INTO users (id, primary_auth_key, email, name, onboarded) VALUES (?, ?, ?, 'An', 1)")
      .bind(id, key, `${id}@example.com`)
      .run();
  }
}

async function seedMatch(db: D1Database, matchId: string, userId: string): Promise<string> {
  const profileId = `p-${matchId}`;
  const jobId = `j-${matchId}`;
  await db
    .prepare("INSERT INTO profiles (id, user_id, raw_text, structured_json) VALUES (?, ?, 'raw', ?)")
    .bind(profileId, userId, JSON.stringify({ fullName: 'An', skills: ['React'] }))
    .run();
  await db
    .prepare("INSERT INTO jobs (id, source, external_id, title, url, description) VALUES (?, 'remoteok', ?, 'React dev', 'https://example.com/j', 'React')")
    .bind(jobId, `ext-${jobId}`)
    .run();
  await db
    .prepare('INSERT INTO matches (id, profile_id, job_id, score, reasons) VALUES (?, ?, ?, 80, \'khớp\')')
    .bind(matchId, profileId, jobId)
    .run();
  return profileId;
}

describe('roadmaps service', () => {
  it('saveRoadmap → getFreshRoadmap trả đúng roadmap trong TTL', async () => {
    const db = createAuthDb();
    await seedUsers(db);
    await seedMatch(db, 'm-1', USER);
    await saveRoadmap(db, 'm-1', ROADMAP);

    const fresh = await getFreshRoadmap(db, 'm-1');
    expect(fresh).not.toBeNull();
    expect(fresh!.roadmap.summary).toBe('Bù React trong 2 tuần');
    expect(fresh!.roadmap.steps[0]!.skill).toBe('React');
  });

  it('getFreshRoadmap: hết hạn TTL → null (đè created_at cũ bằng bản mới nhất)', async () => {
    const db = createAuthDb();
    await seedUsers(db);
    await seedMatch(db, 'm-2', USER);
    const id = await saveRoadmap(db, 'm-2', ROADMAP);
    await db.prepare("UPDATE roadmaps SET created_at = datetime('now', '-30 days') WHERE id = ?").bind(id).run();

    expect(await getFreshRoadmap(db, 'm-2')).toBeNull();
    // TTL lớn hơn thì vẫn đọc được
    expect(await getFreshRoadmap(db, 'm-2', 60)).not.toBeNull();
  });

  it('getFreshRoadmap: plan_json rác → null, không throw', async () => {
    const db = createAuthDb();
    await seedUsers(db);
    await seedMatch(db, 'm-3', USER);
    await db
      .prepare("INSERT INTO roadmaps (id, match_id, plan_json) VALUES ('rj-1', 'm-3', 'not-json')")
      .run();
    expect(await getFreshRoadmap(db, 'm-3')).toBeNull();
  });

  it('getOwnedLatestRoadmap: đúng chủ sở hữu lấy được, user khác → null', async () => {
    const db = createAuthDb();
    await seedUsers(db);
    await seedMatch(db, 'm-4', USER);
    await saveRoadmap(db, 'm-4', ROADMAP);

    const owned = await getOwnedLatestRoadmap(db, USER, 'm-4');
    expect(owned).not.toBeNull();
    expect(owned!.roadmap.totalHours).toBe(12);
    expect(await getOwnedLatestRoadmap(db, OTHER, 'm-4')).toBeNull();
  });

  it('getOwnedLatestRoadmap: bản mới nhất thắng (latest-wins)', async () => {
    const db = createAuthDb();
    await seedUsers(db);
    await seedMatch(db, 'm-5', USER);
    await saveRoadmap(db, 'm-5', ROADMAP);
    await db.prepare("UPDATE roadmaps SET created_at = datetime('now', '-2 days')").run();
    const newer: Roadmap = { ...ROADMAP, summary: 'Bản mới hơn' };
    await saveRoadmap(db, 'm-5', newer);

    const latest = await getOwnedLatestRoadmap(db, USER, 'm-5');
    expect(latest!.roadmap.summary).toBe('Bản mới hơn');
  });
});
