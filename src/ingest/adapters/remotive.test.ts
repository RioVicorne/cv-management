import { describe, expect, it } from 'vitest';
import { mapRemotiveJob, parseSalaryRange } from './remotive';

// Fixture JSON thuần theo cấu trúc { jobs: [...] } của
// https://remotive.com/api/remote-jobs?limit=50
const FIXTURE_JOBS = {
  jobs: [
    {
      id: 123456,
      url: 'https://remotive.com/remote-jobs/software-dev/senior-react-engineer',
      title: 'Senior React Engineer',
      company_name: 'Gamma Corp',
      category: 'Software Development',
      tags: ['react', 'node.js'],
      description: '<p>Join our <strong>remote</strong> team &amp; build dashboards.</p>',
      publication_date: '2026-09-30T10:00:00Z',
      candidate_required_location: 'Vietnam',
      salary: 'Salary: $1,000 - $2,500/month',
    },
    {
      id: '789',
      url: 'https://remotive.com/remote-jobs/qa/manual-qa-engineer',
      title: 'Manual QA Engineer',
      company_name: 'Delta LLC',
      description: '<p>Testing web apps.</p>',
      tags: [],
      publication_date: '2026-10-05T08:30:00Z',
      candidate_required_location: 'Worldwide',
      salary: '',
      category: 'Customer Service',
      job_type: 'full_time',
    },
    {
      id: 99001,
      url: 'https://remotive.com/remote-jobs/writing/freelance-copywriter',
      title: 'Freelance Copywriter',
      company_name: 'Echo Media',
      description: '<p>Write articles.</p>',
      tags: ['copywriting'],
      category: 'Writing',
      job_type: 'freelance',
      publication_date: '2026-10-06T08:00:00Z',
      candidate_required_location: 'Worldwide',
      salary: '',
    },
  ],
};

describe('mapRemotiveJob', () => {
  it('map đủ trường từ job đầy đủ', () => {
    const job = mapRemotiveJob(FIXTURE_JOBS.jobs[0]);
    expect(job.source).toBe('remotive');
    expect(job.externalId).toBe('123456');
    expect(job.title).toBe('Senior React Engineer');
    expect(job.company).toBe('Gamma Corp');
    expect(job.url).toBe('https://remotive.com/remote-jobs/software-dev/senior-react-engineer');
    expect(job.description).toBe('<p>Join our <strong>remote</strong> team &amp; build dashboards.</p>'); // raw — normalize lo convert (ADR-052)
    expect(job.skills).toEqual(['react', 'node.js']);
    expect(job.location).toBe('Vietnam');
    expect(job.remote).toBe(true);
    expect(job.postedAt).toBe('2026-09-30T10:00:00.000Z');
  });

  it('parse lương dạng chuỗi sang budgetMin/budgetMax (USD)', () => {
    const job = mapRemotiveJob(FIXTURE_JOBS.jobs[0]);
    expect(job.budgetMin).toBe(1000);
    expect(job.budgetMax).toBe(2500);
    expect(job.currency).toBe('USD');
  });

  it('job không khai báo lương → không set budget', () => {
    const job = mapRemotiveJob(FIXTURE_JOBS.jobs[1]);
    expect(job.budgetMin).toBeUndefined();
    expect(job.budgetMax).toBeUndefined();
    expect(job.currency).toBeUndefined();
    expect(job.externalId).toBe('789');
  });

  it('employmentType + category map thẳng từ job_type/category của API (ADR-181)', () => {
    const full = mapRemotiveJob(FIXTURE_JOBS.jobs[0]);
    // jobs[0] khai báo category nhưng KHÔNG có job_type → employmentType undefined
    // (COALESCE giữ giá trị cũ), category lấy từ API
    expect(full.employmentType).toBeUndefined();
    expect(full.category).toBe('software');
    const qa = mapRemotiveJob(FIXTURE_JOBS.jobs[1]);
    expect(qa.employmentType).toBe('full_time');
    expect(qa.category).toBe('support');
    const freelance = mapRemotiveJob(FIXTURE_JOBS.jobs[2]);
    expect(freelance.employmentType).toBe('freelance');
    expect(freelance.category).toBe('writing');
  });

  it('job_type/category giá trị lạ → full_time/other', () => {
    const weird = mapRemotiveJob({ ...FIXTURE_JOBS.jobs[1], job_type: 'gig_something', category: 'Quantum Physics' });
    expect(weird.employmentType).toBe('full_time');
    expect(weird.category).toBe('other');
  });
});

describe('parseSalaryRange', () => {
  it('hiểu hậu tố k và dấu phẩy hàng nghìn', () => {
    expect(parseSalaryRange('$1.5k - $3k')).toEqual({ min: 1500, max: 3000 });
    expect(parseSalaryRange('$1,000 - $2,000/month')).toEqual({ min: 1000, max: 2000 });
  });

  it('1 số → chỉ có min; không số → rỗng', () => {
    expect(parseSalaryRange('Around $5k')).toEqual({ min: 5000 });
    expect(parseSalaryRange('Thương lượng')).toEqual({});
    expect(parseSalaryRange(undefined)).toEqual({});
  });

  // ADR-054: định dạng số EU từng bị parse sai 10–1000×
  it('dot hàng nghìn kiểu EU: €45.000 - €55.000 → 45000–55000 (không phải 45–55)', () => {
    expect(parseSalaryRange('€45.000 - €55.000')).toEqual({ min: 45000, max: 55000 });
    expect(parseSalaryRange('45.000')).toEqual({ min: 45000 });
  });

  it('comma thập phân kiểu EU + hậu tố k: 2,5k → 2500 (không phải 25000)', () => {
    expect(parseSalaryRange('2,5k EUR - 3k EUR/month')).toEqual({ min: 2500, max: 3000 });
  });

  it('token năm và 401k không bị lấy làm lương', () => {
    expect(parseSalaryRange('2026 comp: $90k')).toEqual({ min: 90000 });
    expect(parseSalaryRange('$120k + 401k matching')).toEqual({ min: 120000 });
  });

  it('hai loại separator: "1.234,56" (EU) và "1,234.56" (US) đều ra đúng số', () => {
    expect(parseSalaryRange('1.234,56 EUR')).toEqual({ min: 1234.56 });
    expect(parseSalaryRange('$1,234.56')).toEqual({ min: 1234.56 });
  });

  it('min/max nhập ngược vẫn sắp đúng (Math.min/max giữ nguyên)', () => {
    expect(parseSalaryRange('$3k - $1.5k')).toEqual({ min: 1500, max: 3000 });
  });
});
