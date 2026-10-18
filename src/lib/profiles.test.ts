import { describe, expect, it } from 'vitest';
import { createAuthDb } from '@/testing/d1';
import { getActiveProfileId, getOwnedParsedProfile, getOwnedProfile } from './profiles';
import { filterRecentlyMatched, upsertMatches } from './matches';
import { getFreshRoadmap, getOwnedLatestRoadmap, saveRoadmap } from './roadmaps';
import type { Roadmap } from '@/lib/schemas/roadmap';

const USER = 'u-1';
const OTHER = 'u-2';

async function seedUsers(db: D1Database): Promise<void> {
  for (const [id, key] of [
    [USER, 'google:a'],
    [OTHER, 'google:b'],
  ] as const) {
    await db
      .prepare("INSERT INTO users (id, primary_auth_key, email, name, onboarded) VALUES (?, ?, ?, 'An', 1)")
      .bind(id, key, `${id}@example.com`)
      .run();
  }
}

async function seedProfile(db: D1Database, profileId: string, userId: string): Promise<void> {
  await db
    .prepare("INSERT INTO profiles (id, user_id, raw_text, structured_json) VALUES (?, ?, 'raw', ?)")
    .bind(profileId, userId, JSON.stringify({ fullName: 'An', skills: ['React'] }))
    .run();
}

async function seedJobAndMatch(db: D1Database, jobId: string, profileId: string): Promise<void> {
  await db
    .prepare("INSERT INTO jobs (id, source, external_id, title, url, description) VALUES (?, 'remoteok', ?, 'React dev', 'https://example.com/job', 'React work')")
    .bind(jobId, `ext-${jobId}`)
    .run();
  await db
    .prepare("INSERT INTO matches (id, profile_id, job_id, score, reasons) VALUES (?, ?, ?, 80, 'khớp')")
    .bind(`m-${jobId}`, profileId, jobId)
    .run();
}

describe('profiles service', () => {
  it('getActiveProfileId: null khi chưa đặt, trả id khi đã đặt', async () => {
    const db = createAuthDb();
    await seedUsers(db);
    expect(await getActiveProfileId(db, USER)).toBeNull();
    await seedProfile(db, 'p-1', USER);
    await db.prepare('UPDATE users SET active_profile_id = ? WHERE id = ?').bind('p-1', USER).run();
    expect(await getActiveProfileId(db, USER)).toBe('p-1');
  });

  it('getOwnedParsedProfile: resolve active → owner check → parse, đủ 3 nhánh lỗi', async () => {
    const db = createAuthDb();
    await seedUsers(db);

    const noProfile = await getOwnedParsedProfile(db, USER, null);
    expect(noProfile).toMatchObject({ ok: false, status: 400, code: 'no_profile' });

    await seedProfile(db, 'p-1', USER);
    await db.prepare('UPDATE users SET active_profile_id = ? WHERE id = ?').bind('p-1', USER).run();

    // profile của user khác → 404 (không lộ sự tồn tại)
    const foreign = await getOwnedParsedProfile(db, OTHER, 'p-1');
    expect(foreign).toMatchObject({ ok: false, status: 404, code: 'profile_not_found' });

    // structured_json hỏng → 422
    await db.prepare("UPDATE profiles SET structured_json = '{hỏng}' WHERE id = 'p-1'").run();
    const broken = await getOwnedParsedProfile(db, USER, 'p-1');
    expect(broken).toMatchObject({ ok: false, status: 422, code: 'profile_invalid' });

    // happy path: thiếu profileId → tự resolve active
    await db
      .prepare("UPDATE profiles SET structured_json = ? WHERE id = 'p-1'")
      .bind(JSON.stringify({ fullName: 'An', skills: ['React'] }))
      .run();
    const ok = await getOwnedParsedProfile(db, USER, null);
    expect(ok).toMatchObject({ ok: true, profileId: 'p-1' });
    if (ok.ok) expect(ok.profile.skills).toEqual(['React']);
  });

  it('getOwnedProfile báo active đúng và chặn user khác', async () => {
    const db = createAuthDb();
    await seedUsers(db);
    await seedProfile(db, 'p-1', USER);
    await db.prepare('UPDATE users SET active_profile_id = ? WHERE id = ?').bind('p-1', USER).run();
    expect(await getOwnedProfile(db, USER, 'p-1')).toEqual({ file_key: null, active: true });
    expect(await getOwnedProfile(db, OTHER, 'p-1')).toBeNull();
  });
});

describe('matches service', () => {
  it('upsertMatches ghi cả loạt trong một batch và update khi trùng (profile_id, job_id)', async () => {
    const db = createAuthDb();
    await seedUsers(db);
    await seedProfile(db, 'p-1', USER);
    await seedJobAndMatch(db, 'j-1', 'p-1');
    // j-2 có job nhưng chưa từng match — nhánh INSERT của upsert
    await db
      .prepare("INSERT INTO jobs (id, source, external_id, title, url, description) VALUES ('j-2', 'remoteok', 'ext-j-2', 'Dev ops', 'https://example.com/j2', 'Docker')")
      .run();

    const updated = await upsertMatches(db, 'p-1', [
      { jobId: 'j-1', score: 95, matchedSkills: ['React'], missingSkills: [], reasons: 'cập nhật', provider: 'gemini/m' },
      { jobId: 'j-2', score: 40, matchedSkills: [], missingSkills: ['Docker'], reasons: 'thiếu', provider: 'gemini/m' },
    ]);
    expect(updated).toBe(2);

    const rows = await db.prepare('SELECT score, reasons FROM matches ORDER BY score DESC').all<{ score: number; reasons: string }>();
    expect(rows.results).toHaveLength(2);
    expect(rows.results[0]).toMatchObject({ score: 95, reasons: 'cập nhật' });
  });

  it('filterRecentlyMatched trả đúng tập job đã match gần đây', async () => {
    const db = createAuthDb();
    await seedUsers(db);
    await seedProfile(db, 'p-1', USER);
    await seedJobAndMatch(db, 'j-1', 'p-1');
    // match cũ hơn TTL → không nằm trong tập
    await db.prepare("UPDATE matches SET created_at = '2000-01-01 00:00:00' WHERE job_id = 'j-1'").run();
    await seedJobAndMatch(db, 'j-2', 'p-1');

    const recent = await filterRecentlyMatched(db, 'p-1', ['j-1', 'j-2', 'j-3']);
    expect(recent.has('j-1')).toBe(false);
    expect(recent.has('j-2')).toBe(true);
    expect(await filterRecentlyMatched(db, 'p-1', [])).toEqual(new Set());
  });
});

describe('roadmaps service', () => {
  const ROADMAP: Roadmap = { summary: 'học React', totalHours: 10, steps: [] };

  it('saveRoadmap → getFreshRoadmap (cache hit) và getOwnedLatestRoadmap theo user', async () => {
    const db = createAuthDb();
    await seedUsers(db);
    await seedProfile(db, 'p-1', USER);
    await seedJobAndMatch(db, 'j-1', 'p-1');

    const id = await saveRoadmap(db, 'm-j-1', ROADMAP);
    const fresh = await getFreshRoadmap(db, 'm-j-1');
    expect(fresh?.id).toBe(id);
    expect(fresh?.roadmap.summary).toBe('học React');

    const owned = await getOwnedLatestRoadmap(db, USER, 'm-j-1');
    expect(owned?.roadmap.totalHours).toBe(10);
    // user khác sở hữu profile khác → không thấy
    expect(await getOwnedLatestRoadmap(db, OTHER, 'm-j-1')).toBeNull();
  });

  it('roadmap cũ hơn TTL → getFreshRoadmap trả null', async () => {
    const db = createAuthDb();
    await seedUsers(db);
    await seedProfile(db, 'p-1', USER);
    await seedJobAndMatch(db, 'j-1', 'p-1');
    await saveRoadmap(db, 'm-j-1', ROADMAP);
    await db.prepare("UPDATE roadmaps SET created_at = '2000-01-01 00:00:00'").run();
    expect(await getFreshRoadmap(db, 'm-j-1')).toBeNull();
  });
});
