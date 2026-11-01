import { describe, expect, it } from 'vitest';
import { SYSTEM_PROMPT as EXTRACT_PROMPT } from './extract-profile';
import { SYSTEM_PROMPT as MATCH_PROMPT } from './match-jobs';
import { SYSTEM_PROMPT as ROADMAP_PROMPT } from './generate-roadmap';
import { SYSTEM_PROMPT as COACH_PROMPT } from './generate-interview-coach';
import { TAILOR_SYSTEM_PROMPT as TAILOR_PROMPT } from './tailor-cv';
import { cvProfileSchema } from '@/lib/schemas/profile';
import { matchResultSchema } from '@/lib/schemas/match';
import { roadmapSchema } from '@/lib/schemas/roadmap';
import { tailoredCvSchema } from '@/lib/schemas/tailored';
import { interviewCoachSchema } from '@/lib/schemas/application';

// Guard chống drift prompt ↔ schema: nếu prompt thiếu tên trường nào của schema,
// LLM sẽ tự đoán tên trường và gây schema mismatch (lỗi thật 2026-10-17 với
// provider custom ADR-011: trả `name` thay vì `fullName`, `description` dạng
// mảng thay vì string — vì prompt cũ không đính kèm schema).

/** Prompt phải chứa mọi tên trường top-level của schema (kể cả trường có .default). */
function expectPromptCovers(prompt: string, schema: { shape: Record<string, unknown> }) {
  for (const key of Object.keys(schema.shape)) {
    expect(prompt).toContain(key);
  }
}

describe('prompt LLM nêu đủ tên trường của schema tương ứng', () => {
  it('extract-profile ↔ cvProfileSchema (kể cả trường lồng nhau)', () => {
    expectPromptCovers(EXTRACT_PROMPT, cvProfileSchema);
    for (const key of [
      'company',
      'title',
      'start',
      'end',
      'current',
      'description',
      'highlights', // experiences[]
      'school',
      'degree',
      'field', // education[]
      'url',
      'tech', // projects[]
      'issuer',
      'year', // certifications[]
      'level', // languages[]
    ]) {
      expect(EXTRACT_PROMPT).toContain(key);
    }
  });

  it('match-jobs ↔ matchResultSchema', () => {
    expectPromptCovers(MATCH_PROMPT, matchResultSchema);
  });

  it('generate-roadmap ↔ roadmapSchema (kể cả roadmapStepSchema)', () => {
    expectPromptCovers(ROADMAP_PROMPT, roadmapSchema);
    for (const key of [
      'order',
      'skill',
      'priority',
      'title',
      'why',
      'resourceType',
      'resourceHint',
      'estimatedHours',
    ]) {
      expect(ROADMAP_PROMPT).toContain(key);
    }
  });

  it('tailor-cv ↔ tailoredCvSchema (kể cả contact/experiences...)', () => {
    expectPromptCovers(TAILOR_PROMPT, tailoredCvSchema);
    for (const key of [
      'fullName',
      'email',
      'phone',
      'location',
      'website', // contact
      'company',
      'period',
      'highlights', // experiences[]
      'school',
      'degree', // education[]
      'tech', // projects[]
      'issuer',
      'year', // certifications[]
      'level', // languages[]
      'gapNote',
    ]) {
      expect(TAILOR_PROMPT).toContain(key);
    }
  });

  it('generate-interview-coach ↔ interviewCoachSchema (kể cả stage/question/star)', () => {
    expectPromptCovers(COACH_PROMPT, interviewCoachSchema);
    for (const key of [
      'label',
      'timelineHint',
      'goal',
      'winStrategy',
      'prep', // stages[]
      'question',
      'kind',
      'star',
      'situation',
      'task',
      'action',
      'result',
      'tip', // questions[]
      'hiringManagerProfile',
      'valueProps',
      'evidenceSkills', // blueprint
      'why', // reverseQuestions[]
    ]) {
      expect(COACH_PROMPT).toContain(key);
    }
  });
});
