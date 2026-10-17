import { describe, expect, it } from 'vitest';
import { matchResultSchema } from './match';

// Biên score 0–100 do LLM trả về — sai kiểu/biên thì chatJson phải từ chối (FDD 3.2)

const VALID = {
  score: 85,
  matchedSkills: ['React', 'TypeScript'],
  missingSkills: ['GraphQL'],
  reasons: 'Ứng viên khớp mạnh về frontend. Thiếu kinh nghiệm GraphQL cho API layer.',
};

describe('matchResultSchema', () => {
  it('chấp nhận kết quả hợp lệ', () => {
    const parsed = matchResultSchema.parse(VALID);
    expect(parsed.score).toBe(85);
    expect(parsed.matchedSkills).toHaveLength(2);
  });

  it('chấp nhận biên 0 và 100', () => {
    expect(matchResultSchema.parse({ ...VALID, score: 0 }).score).toBe(0);
    expect(matchResultSchema.parse({ ...VALID, score: 100 }).score).toBe(100);
  });

  it.each([-1, 101, 50.5, '85', null])('từ chối score không hợp lệ: %p', (score) => {
    expect(matchResultSchema.safeParse({ ...VALID, score }).success).toBe(false);
  });

  it('từ chối matchedSkills/missingSkills sai kiểu', () => {
    expect(matchResultSchema.safeParse({ ...VALID, matchedSkills: 'React' }).success).toBe(false);
    expect(matchResultSchema.safeParse({ ...VALID, missingSkills: [123] }).success).toBe(false);
  });

  it('từ chối khi thiếu reasons (không có giá trị mặc định)', () => {
    const { reasons: _reasons, ...withoutReasons } = VALID;
    expect(matchResultSchema.safeParse(withoutReasons).success).toBe(false);
  });

  it('chấp nhận mảng skills rỗng', () => {
    const parsed = matchResultSchema.parse({ ...VALID, matchedSkills: [], missingSkills: [] });
    expect(parsed.matchedSkills).toEqual([]);
    expect(parsed.missingSkills).toEqual([]);
  });
});
