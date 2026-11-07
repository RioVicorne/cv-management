import { describe, expect, it } from 'vitest';
import { MAX_SKILLS, mergeSkills, parseYears, validateOnboarding } from './OnboardingBoard';

describe('OnboardingBoard — logic thuần (ADR-188)', () => {
  it('mergeSkills: trim + gộp khoảng trắng, bỏ rỗng, bỏ trùng không phân biệt hoa thường', () => {
    expect(mergeSkills(['React'], ['  node   js ', '', 'react', 'SQL', 'sql'])).toEqual(['React', 'node js', 'SQL']);
  });

  it('mergeSkills: tối đa MAX_SKILLS kỹ năng, tên quá dài bị cắt', () => {
    const many = Array.from({ length: MAX_SKILLS + 5 }, (_, i) => `Skill ${i}`);
    expect(mergeSkills([], many)).toHaveLength(MAX_SKILLS);
    expect(mergeSkills([], ['x'.repeat(100)])[0]).toHaveLength(60);
  });

  it('parseYears: rỗng → undefined, 0–45 → số, ngoài khoảng/không phải số nguyên → null', () => {
    expect(parseYears('')).toBeUndefined();
    expect(parseYears('  ')).toBeUndefined();
    expect(parseYears('0')).toBe(0);
    expect(parseYears(' 45 ')).toBe(45);
    expect(parseYears('46')).toBeNull();
    expect(parseYears('2.5')).toBeNull();
    expect(parseYears('-1')).toBeNull();
    expect(parseYears('abc')).toBeNull();
  });

  it('validateOnboarding: bắt buộc họ tên, vai trò, ≥1 kỹ năng; số năm tùy chọn nhưng phải hợp lệ', () => {
    const ok = { fullName: 'An', role: 'Frontend Developer', skills: ['React'], years: '' };
    expect(validateOnboarding(ok)).toEqual({});
    expect(validateOnboarding({ ...ok, years: '3' })).toEqual({});

    const errors = validateOnboarding({ fullName: '  ', role: '', skills: [], years: '50' });
    expect(Object.keys(errors).sort()).toEqual(['fullName', 'role', 'skills', 'years']);
  });
});
