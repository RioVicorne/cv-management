import { describe, expect, it } from 'vitest';
import { matchResultViolations, tailoredCvViolations } from './fabrication';
import type { CVProfile } from '@/lib/schemas/profile';
import type { MatchResult } from '@/lib/schemas/match';
import type { TailoredCV } from '@/lib/schemas/tailored';

const profile: CVProfile = {
  fullName: 'An Nguyen',
  headline: '',
  summary: '',
  skills: ['React', 'Node.js', 'TypeScript', 'Quản lý dự án'],
  experiences: [],
  education: [],
  projects: [],
  certifications: [],
  languages: [],
};

const baseMatch: MatchResult = { score: 70, matchedSkills: [], missingSkills: [], reasons: 'ok' };
const baseCv = {
  contact: { fullName: 'An Nguyen' },
  headline: 'h',
  summary: 's',
  coreSkills: [],
  experiences: [],
  education: [],
  projects: [],
  certifications: [],
  languages: [],
} as TailoredCV;

describe('matchResultViolations', () => {
  it('matchedSkills rỗng → không vi phạm', () => {
    expect(matchResultViolations(baseMatch, profile)).toEqual([]);
  });

  it('nhận kỹ năng profile verbatim và không phân biệt hoa/thường', () => {
    expect(matchResultViolations({ ...baseMatch, matchedSkills: ['react', 'NODE.JS'] }, profile)).toEqual([]);
  });

  it('nhận cách gọi của JD khớp mờ với profile (React.js ≈ React)', () => {
    expect(matchResultViolations({ ...baseMatch, matchedSkills: ['React.js', 'TypeScript '] }, profile)).toEqual([]);
  });

  it('kỹ năng profile không có → vi phạm', () => {
    const violations = matchResultViolations({ ...baseMatch, matchedSkills: ['Kubernetes'] }, profile);
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain('Kubernetes');
  });

  it('profile không có kỹ năng nào → mọi kỹ năng tuyên bố đều vi phạm', () => {
    const empty = { ...profile, skills: [] };
    const violations = matchResultViolations({ ...baseMatch, matchedSkills: ['React'] }, empty);
    expect(violations).toHaveLength(1);
  });
});

describe('tailoredCvViolations', () => {
  it('coreSkills ⊆ profile.skills → không vi phạm', () => {
    expect(tailoredCvViolations({ ...baseCv, coreSkills: ['React', 'TypeScript'] }, profile)).toEqual([]);
  });

  it('coreSkills nhét kỹ năng profile không có → vi phạm (kỹ năng thiếu chỉ được ở gapNote)', () => {
    const violations = tailoredCvViolations({ ...baseCv, coreSkills: ['React', 'Docker'] }, profile);
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain('Docker');
  });

  it('gapNote chứa gì cũng không thuộc phạm vi check này', () => {
    const cv = { ...baseCv, gapNote: 'Bạn chưa có Docker và Kubernetes' };
    expect(tailoredCvViolations(cv, profile)).toEqual([]);
  });
});
