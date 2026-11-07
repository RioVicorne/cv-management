import { describe, expect, it } from 'vitest';
import { createAuthDb } from '@/testing/d1';
import { upsertJobs } from './normalize';
import type { NormalizedJob } from './types';

// ADR-054: upsertJobs là chokepoint mọi nguồn chảy qua — url ngoài http(s)
// (javascript: từ feed độc hại) phải bị loại trước khi chạm D1.

function job(overrides: Partial<NormalizedJob> = {}): NormalizedJob {
  return {
    source: 'remoteok',
    externalId: 'ext-1',
    title: 'Senior Dev',
    url: 'https://remoteok.com/job/1',
    description: 'Mô tả việc làm',
    skills: [],
    remote: true,
    ...overrides,
  };
}

describe('upsertJobs — guard url http(s) (ADR-054)', () => {
  it('job url javascript: bị bỏ qua, không ghi vào D1', async () => {
    const db = createAuthDb();
    const result = await upsertJobs(db, [job({ url: 'javascript:alert(1)' })]);
    expect(result).toEqual({ fetched: 1, inserted: 0 });
    const row = await db.prepare('SELECT COUNT(*) AS n FROM jobs').first<{ n: number }>();
    expect(row?.n).toBe(0);
  });

  it('job url https hợp lệ vẫn lên D1 bình thường', async () => {
    const db = createAuthDb();
    const result = await upsertJobs(db, [job()]);
    expect(result.inserted).toBe(1);
    const row = await db
      .prepare('SELECT url FROM jobs WHERE source = ? AND external_id = ?')
      .bind('remoteok', 'ext-1')
      .first<{ url: string }>();
    expect(row?.url).toBe('https://remoteok.com/job/1');
  });
});

describe('upsertJobs — COALESCE phân loại (ADR-181)', () => {
  it('upsert lần 2 KHÔNG truyền employmentType/category → giá trị cũ giữ nguyên (không ghi đè NULL)', async () => {
    const db = createAuthDb();
    await upsertJobs(db, [
      job({ employmentType: 'freelance', category: 'design' }),
    ]);
    // lần 2: cùng (source, external_id), KHÔNG có employmentType/category (undefined)
    await upsertJobs(db, [job({ title: 'Freelance Designer (updated)' })]);
    const row = await db
      .prepare('SELECT title, employment_type, category FROM jobs WHERE source = ? AND external_id = ?')
      .bind('remoteok', 'ext-1')
      .first<{ title: string; employment_type: string | null; category: string | null }>();
    expect(row?.title).toBe('Freelance Designer (updated)');
    expect(row?.employment_type).toBe('freelance');
    expect(row?.category).toBe('design');
  });

  it('upsert lần 2 CÓ giá trị mới → ghi đè bình thường', async () => {
    const db = createAuthDb();
    await upsertJobs(db, [job({ employmentType: 'full_time', category: 'software' })]);
    await upsertJobs(db, [job({ employmentType: 'contract', category: 'writing' })]);
    const row = await db
      .prepare('SELECT employment_type, category FROM jobs WHERE source = ? AND external_id = ?')
      .bind('remoteok', 'ext-1')
      .first<{ employment_type: string | null; category: string | null }>();
    expect(row?.employment_type).toBe('contract');
    expect(row?.category).toBe('writing');
  });
});
