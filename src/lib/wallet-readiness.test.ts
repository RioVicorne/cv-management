import { describe, expect, it } from 'vitest';
import { MAX_BATCH_TAILOR, READY_SCORE, walletReadiness } from './wallet-readiness';

const base = {
  fullName: '',
  skills: [] as string[],
  experiences: [],
  education: [],
  projects: [],
};

describe('walletReadiness', () => {
  it('profile null → chưa ready, đủ 3 check đều false', () => {
    const r = walletReadiness(null);
    expect(r.ready).toBe(false);
    expect(r.checks.map((c) => c.id)).toEqual(['basic_info', 'skills', 'background']);
    expect(r.checks.every((c) => !c.done)).toBe(true);
  });

  it('chỉ có tên → chưa ready (thiếu kỹ năng và nền)', () => {
    const r = walletReadiness({ ...base, fullName: 'Nguyễn Văn A' });
    expect(r.ready).toBe(false);
    expect(r.checks.find((c) => c.id === 'basic_info')?.done).toBe(true);
    expect(r.checks.find((c) => c.id === 'skills')?.done).toBe(false);
    expect(r.checks.find((c) => c.id === 'background')?.done).toBe(false);
  });

  it('tên đầy blankspace vẫn tính là chưa có tên', () => {
    const r = walletReadiness({ ...base, fullName: '   ' });
    expect(r.checks.find((c) => c.id === 'basic_info')?.done).toBe(false);
  });

  it('ADR-188: 2 kỹ năng + tên → đã ready (ngưỡng skills hạ còn ≥1)', () => {
    const r = walletReadiness({
      ...base,
      fullName: 'A',
      skills: ['react', 'ts'],
      education: [{ school: 'ĐH', degree: 'Cử nhân' }],
    });
    expect(r.ready).toBe(true);
    expect(r.checks.find((c) => c.id === 'skills')?.detail).toBe('hiện có 2');
  });

  it('tên + đúng 1 kỹ năng, chưa có nền → ready (tối thiểu onboarding)', () => {
    const r = walletReadiness({ ...base, fullName: 'A', skills: ['react'] });
    expect(r.ready).toBe(true);
    expect(r.checks.find((c) => c.id === 'background')?.done).toBe(false);
  });

  it('đủ tên + 3 kỹ năng + 1 dự án → ready', () => {
    const r = walletReadiness({
      ...base,
      fullName: 'A',
      skills: ['react', 'ts', 'css'],
      projects: [{ name: 'App', description: 'Mô tả', tech: [] }],
    });
    expect(r.ready).toBe(true);
    expect(r.checks.every((c) => c.done)).toBe(true);
  });

  it('ADR-188: tên + 3 kỹ năng, CHƯA có nền tảng → vẫn ready (background chỉ là bonus)', () => {
    const r = walletReadiness({
      ...base,
      fullName: 'A',
      skills: ['react', 'ts', 'css'],
    });
    expect(r.ready).toBe(true);
    expect(r.checks.find((c) => c.id === 'background')?.done).toBe(false);
  });

  it('kinh nghiệm hoặc học vấn đều tính là nền', () => {
    const withExp = walletReadiness({
      ...base,
      fullName: 'A',
      skills: ['a', 'b', 'c'],
      experiences: [{ company: 'X', title: 'Dev', current: true, description: '', highlights: [] }],
    });
    const withEdu = walletReadiness({
      ...base,
      fullName: 'A',
      skills: ['a', 'b', 'c'],
      education: [{ school: 'Y', degree: 'Z' }],
    });
    expect(withExp.ready).toBe(true);
    expect(withEdu.ready).toBe(true);
  });
});

describe('hằng số ADR-044', () => {
  it('ngưỡng apply là 70 và cap batch tailor là 8', () => {
    expect(READY_SCORE).toBe(70);
    expect(MAX_BATCH_TAILOR).toBe(8);
  });
});
