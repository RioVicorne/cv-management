import { describe, expect, it } from 'vitest';
import {
  EMPLOYMENT_FREELANCE_RE,
  classifyEmploymentType,
  guessCategoryFromText,
  mapRemotiveCategory,
  mapRemotiveJobType,
} from './category';

// ADR-181: phân loại employment_type + category — regex dùng chung với
// migration 0020 (LIKE lệch nhẹ chấp nhận, TS phải chuẩn ranh giới từ \b).

describe('classifyEmploymentType', () => {
  it('"Contract Manager" / "Contracts Specialist" / "Subcontracting Analyst" → full_time (không khớp %contract% trơn)', () => {
    expect(classifyEmploymentType('Contract Manager')).toBe('full_time');
    expect(classifyEmploymentType('Contracts Specialist')).toBe('full_time');
    expect(classifyEmploymentType('Subcontracting Analyst')).toBe('full_time');
  });

  it('"Contract Role - React Dev" / "Senior Contractor" / "Contract basis" → contract', () => {
    expect(classifyEmploymentType('Contract Role - React Dev')).toBe('contract');
    expect(classifyEmploymentType('Senior Contractor')).toBe('contract');
    expect(classifyEmploymentType('Join us on a contract basis')).toBe('contract');
    expect(classifyEmploymentType('Contract work for fintech')).toBe('contract');
    expect(classifyEmploymentType('Contract position open')).toBe('contract');
  });

  it('"Freelance Designer" / "Freelancer" → freelance', () => {
    expect(classifyEmploymentType('Freelance Designer')).toBe('freelance');
    expect(classifyEmploymentType('Freelancer needed for brand refresh')).toBe('freelance');
  });

  it('title thường → full_time; regex export khớp cùng logic', () => {
    expect(classifyEmploymentType('Head of Technology')).toBe('full_time');
    expect(EMPLOYMENT_FREELANCE_RE.test('Freelance Copywriter')).toBe(true);
    expect(EMPLOYMENT_FREELANCE_RE.test('Contract Manager')).toBe(false);
  });
});

describe('mapRemotiveJobType', () => {
  it('map đủ 4 giá trị chuẩn của Remotive API', () => {
    expect(mapRemotiveJobType('freelance')).toBe('freelance');
    expect(mapRemotiveJobType('full_time')).toBe('full_time');
    expect(mapRemotiveJobType('part_time')).toBe('part_time');
    expect(mapRemotiveJobType('part-time')).toBe('part_time');
    expect(mapRemotiveJobType('contract')).toBe('contract');
  });

  it('giá trị lạ / rỗng / thiếu → full_time', () => {
    expect(mapRemotiveJobType('gig_something')).toBe('full_time');
    expect(mapRemotiveJobType('')).toBe('full_time');
    expect(mapRemotiveJobType(undefined)).toBe('full_time');
  });
});

describe('mapRemotiveCategory', () => {
  it('map các category Remotive chuẩn', () => {
    expect(mapRemotiveCategory('Software Development')).toBe('software');
    expect(mapRemotiveCategory('Customer Service')).toBe('support');
    expect(mapRemotiveCategory('Artificial Intelligence')).toBe('ai_data');
    expect(mapRemotiveCategory('Finance & Legal')).toBe('finance');
    expect(mapRemotiveCategory('Design')).toBe('design');
    expect(mapRemotiveCategory('All Other Remote')).toBe('other');
  });

  it('category lạ → other (không đoán lại từ text)', () => {
    expect(mapRemotiveCategory('Quantum Physics')).toBe('other');
    expect(mapRemotiveCategory(undefined)).toBe('other');
  });
});

describe('guessCategoryFromText — ranh giới từ \\b (ADR-181)', () => {
  it('"build" không khớp "ui", "guide" không khớp "dev" (substring bị chặn)', () => {
    expect(guessCategoryFromText('Build Manager')).toBeUndefined();
    expect(guessCategoryFromText('Advanced Guide to Sales')).toBe('sales');
  });

  it('"loads" chứa "ads" nhưng không khớp marketing (\\bads\\b)', () => {
    expect(guessCategoryFromText('Downloads Manager')).toBeUndefined();
  });

  it('từ nguyên vẹn vẫn khớp', () => {
    expect(guessCategoryFromText('UI Designer')).toBe('design');
    expect(guessCategoryFromText('DevOps Engineer')).toBe('software');
    expect(guessCategoryFromText('Google Ads specialist')).toBe('marketing');
  });

  it('thứ tự ưu tiên: ai_data trước software — "AI engineer" là ai_data', () => {
    expect(guessCategoryFromText('AI engineer')).toBe('ai_data');
    expect(guessCategoryFromText('Software Engineer, AI Coding Tasks')).toBe('ai_data');
  });

  it('không khớp gì → undefined (caller/normalize quyết định fallback)', () => {
    expect(guessCategoryFromText('Graduate Transport Planner')).toBeUndefined();
  });
});
