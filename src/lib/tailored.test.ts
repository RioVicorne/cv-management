import { describe, expect, it } from 'vitest';
import { createAuthDb } from '@/testing/d1';
import {
  findReusableTailoredCv,
  getTailoredCvByJob,
  saveTailoredCv,
  unwrapTailoredContent,
} from './tailored';
import type { TailoredCV } from '@/lib/schemas/tailored';

// CODE-003 (audit run-4): service tailored (cache 24h theo input_hash, envelope
// { cv, provider }, lookup theo active profile) — phủ đủ các nhánh.

const USER = 'u-tail-1';
const OTHER = 'u-tail-2';

const CV: TailoredCV = {
  contact: { fullName: 'An Nguyen', email: 'an@example.com' },
  headline: 'Frontend engineer',
  summary: '5 năm React',
  coreSkills: ['React', 'TypeScript'],
  experiences: [],
  education: [],
  projects: [],
  certifications: [],
  languages: [],
};

async function seedUsers(db: D1Database): Promise<void> {
  for (const [id, key] of [
    [USER, 'google:t1'],
    [OTHER, 'google:t2'],
  ] as const) {
    await db
      .prepare("INSERT INTO users (id, primary_auth_key, email, name, onboarded) VALUES (?, ?, ?, 'An', 1)")
      .bind(id, key, `${id}@example.com`)
      .run();
  }
}

async function seedProfile(db: D1Database, profileId: string, userId: string, active: boolean): Promise<void> {
  await db
    .prepare("INSERT INTO profiles (id, user_id, raw_text, structured_json) VALUES (?, ?, 'raw', ?)")
    .bind(profileId, userId, JSON.stringify({ fullName: 'An', skills: ['React'] }))
    .run();
  if (active) {
    await db.prepare('UPDATE users SET active_profile_id = ? WHERE id = ?').bind(profileId, userId).run();
  }
}

async function seedJob(db: D1Database, jobId: string): Promise<void> {
  await db
    .prepare("INSERT INTO jobs (id, source, external_id, title, url, description) VALUES (?, 'remoteok', ?, 'React dev', 'https://example.com/j', 'React')")
    .bind(jobId, `ext-${jobId}`)
    .run();
}

describe('tailored service', () => {
  it('saveTailoredCv → findReusableTailoredCv khớp hash trong 24h', async () => {
    const db = createAuthDb();
    await seedUsers(db);
    await seedProfile(db, 'p-t1', USER, true);
    await seedJob(db, 'j-t1');
    await saveTailoredCv(db, 'p-t1', 'j-t1', CV, 'gemini', 'hash-abc');

    const hit = await findReusableTailoredCv(db, 'p-t1', 'hash-abc');
    expect(hit).not.toBeNull();
    const unwrapped = unwrapTailoredContent(hit!.content_json);
    expect(unwrapped.cv?.headline).toBe('Frontend engineer');
    expect(unwrapped.provider).toBe('gemini');

    expect(await findReusableTailoredCv(db, 'p-t1', 'hash-khac')).toBeNull();
    expect(await findReusableTailoredCv(db, 'p-khac', 'hash-abc')).toBeNull();
  });

  it('findReusableTailoredCv: quá 24h → null', async () => {
    const db = createAuthDb();
    await seedUsers(db);
    await seedProfile(db, 'p-t2', USER, true);
    await seedJob(db, 'j-t2');
    const id = await saveTailoredCv(db, 'p-t2', 'j-t2', CV, 'gemini', 'hash-old');
    await db.prepare("UPDATE tailored_cvs SET created_at = datetime('now', '-2 days') WHERE id = ?").bind(id).run();

    expect(await findReusableTailoredCv(db, 'p-t2', 'hash-old')).toBeNull();
  });

  it('unwrapTailoredContent: fallback bare CV cũ, envelope hỏng schema → cv null', () => {
    const bare = unwrapTailoredContent(JSON.stringify(CV));
    expect(bare.cv?.contact.fullName).toBe('An Nguyen');
    expect(bare.provider).toBeNull();

    const broken = unwrapTailoredContent(JSON.stringify({ cv: { headline: 'thiếu trường' }, provider: 'x' }));
    expect(broken.cv).toBeNull();
    expect(broken.provider).toBe('x');

    expect(unwrapTailoredContent('khong-phai-json')).toEqual({ cv: null, provider: null });
  });

  it('getTailoredCvByJob: chỉ profile ACTIVE của user, bản mới nhất thắng', async () => {
    const db = createAuthDb();
    await seedUsers(db);
    await seedProfile(db, 'p-old', USER, false);
    await seedProfile(db, 'p-active', USER, true);
    await seedJob(db, 'j-t3');
    await saveTailoredCv(db, 'p-old', 'j-t3', CV, 'gemini');
    const latestId = await saveTailoredCv(db, 'p-active', 'j-t3', { ...CV, headline: 'Bản active mới' }, 'groq');

    const got = await getTailoredCvByJob(db, USER, 'j-t3');
    expect(got).not.toBeNull();
    expect(got!.id).toBe(latestId);
    expect(got!.cv?.headline).toBe('Bản active mới');
    expect(got!.provider).toBe('groq');

    // User khác không có profile active gắn job này
    expect(await getTailoredCvByJob(db, OTHER, 'j-t3')).toBeNull();
  });
});
