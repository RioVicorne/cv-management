import { describe, expect, it } from 'vitest';
import { mapRemoteOkJob } from './remoteok';
import type { NormalizedJob } from '../types';

// Fixture JSON thuần theo cấu trúc thật của https://remoteok.com/api
// (phần tử đầu là metadata/license — fetch bỏ qua, test mapping chỉ nhận object job).
const FIXTURE_JOB_FULL = {
  slug: 'senior-frontend-engineer-168700',
  id: '168700',
  position: 'Senior Frontend Engineer',
  company: 'Acme Inc',
  location: 'Worldwide',
  tags: ['react', 'typescript', 'css'],
  description: '<p>Build <b>fast</b> interfaces &amp; ship weekly.</p>\n<script>track()</script>',
  date: '2026-10-01T00:00:00Z',
  salary_min: 80000,
  salary_max: 120000,
  url: 'https://remoteok.com/remote-jobs/168700',
};

const FIXTURE_JOB_MINIMAL = {
  // không có slug → externalId fallback sang id; không có salary/location
  id: 456,
  position: 'Backend Developer',
  company: 'Beta LLC',
  description: '<div>API work</div>',
  url: 'https://remoteok.com/remote-jobs/456',
  tags: [],
};

// ADR-181: employmentType đoán từ title (regex \b), category đoán từ tags+title
const FIXTURE_JOB_FREELANCE = {
  id: 789,
  position: 'Freelance Designer',
  company: 'Gamma Studio',
  description: '<div>Design work</div>',
  url: 'https://remoteok.com/remote-jobs/789',
  tags: ['design', 'figma'],
};

const FIXTURE_JOB_CONTRACT_MANAGER = {
  id: 890,
  position: 'Contract Manager',
  company: 'Delta Corp',
  description: '<div>Manage contracts</div>',
  url: 'https://remoteok.com/remote-jobs/890',
  tags: ['legal'],
};

describe('mapRemoteOkJob', () => {
  it('map đủ trường từ job đầy đủ', () => {
    const job: NormalizedJob = mapRemoteOkJob(FIXTURE_JOB_FULL);
    expect(job.source).toBe('remoteok');
    expect(job.externalId).toBe('senior-frontend-engineer-168700');
    expect(job.title).toBe('Senior Frontend Engineer');
    expect(job.company).toBe('Acme Inc');
    expect(job.url).toBe('https://remoteok.com/remote-jobs/168700');
    // description trả THÔ — normalize lo htmlToMarkdownLite + truncate (ADR-052)
    expect(job.description).toBe('<p>Build <b>fast</b> interfaces &amp; ship weekly.</p>\n<script>track()</script>');
    expect(job.skills).toEqual(['react', 'typescript', 'css']);
    expect(job.budgetMin).toBe(80000);
    expect(job.budgetMax).toBe(120000);
    expect(job.currency).toBe('USD');
    expect(job.location).toBe('Worldwide');
    expect(job.remote).toBe(true); // RemoteOK là sàn remote
    expect(job.postedAt).toBe('2026-10-01T00:00:00.000Z');
  });

  it('externalId fallback sang id khi thiếu slug', () => {
    const job = mapRemoteOkJob(FIXTURE_JOB_MINIMAL);
    expect(job.externalId).toBe('456');
  });

  it('không set budget/currency khi thiếu salary', () => {
    const job = mapRemoteOkJob(FIXTURE_JOB_MINIMAL);
    expect(job.budgetMin).toBeUndefined();
    expect(job.budgetMax).toBeUndefined();
    expect(job.currency).toBeUndefined();
  });

  it('url fallback dựng từ externalId khi nguồn thiếu url', () => {
    const job = mapRemoteOkJob({ ...FIXTURE_JOB_MINIMAL, url: undefined });
    expect(job.url).toBe('https://remoteok.com/remote-jobs/456');
  });

  it('postedAt undefined khi date sai định dạng', () => {
    const job = mapRemoteOkJob({ ...FIXTURE_JOB_FULL, date: 'khong-phai-ngay' });
    expect(job.postedAt).toBeUndefined();
  });

  it('employmentType: "Freelance Designer" → freelance; "Contract Manager" → full_time; title thường → full_time (ADR-181)', () => {
    expect(mapRemoteOkJob(FIXTURE_JOB_FREELANCE).employmentType).toBe('freelance');
    expect(mapRemoteOkJob(FIXTURE_JOB_CONTRACT_MANAGER).employmentType).toBe('full_time');
    expect(mapRemoteOkJob(FIXTURE_JOB_FULL).employmentType).toBe('full_time');
  });

  it('category: đoán từ tags trước ("design" → design), tags trống → từ title ("Backend Developer"/"Senior Frontend Engineer" → software)', () => {
    expect(mapRemoteOkJob(FIXTURE_JOB_FREELANCE).category).toBe('design');
    expect(mapRemoteOkJob(FIXTURE_JOB_MINIMAL).category).toBe('software');
    expect(mapRemoteOkJob(FIXTURE_JOB_FULL).category).toBe('software'); // "frontend" khớp \bfrontend\b
  });
});
