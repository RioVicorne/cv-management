import { z } from 'zod';

// Schema kết quả matching CV ↔ job (FDD 3.2) — LLM trả về đúng cấu trúc này,
// ép bằng chatJson (ADR-007). reasons phải là tiếng Việt, 2–4 câu ngắn gọn.
//
// ADR-148 (Phase 1.5): khi user có ngữ cảnh nghề nghiệp, LLM trả THÊM
// levelCompat + skillLevelGaps trong cùng một call — mọi trường mở rộng đều
// optional/default để model cũ/không ngữ cảnh vẫn hợp schema.

export const SKILL_GAP_LEVELS = ['beginner', 'intermediate', 'advanced'] as const;
export type SkillGapLevel = (typeof SKILL_GAP_LEVELS)[number];

export const skillLevelGapSchema = z
  .object({
    skill: z.string().min(1),
    requiredLevel: z.enum(SKILL_GAP_LEVELS),
    currentLevel: z.enum(SKILL_GAP_LEVELS),
  })
  .strict();

export type SkillLevelGap = z.infer<typeof skillLevelGapSchema>;

export const matchDetailsSchema = z
  .object({
    levelCompat: z.number().int().min(0).max(100).optional(),
    skillLevelGaps: z.array(skillLevelGapSchema).max(8).default([]),
  })
  .strict();

export type MatchDetails = z.infer<typeof matchDetailsSchema>;

export const matchResultSchema = z.object({
  score: z.number().int().min(0).max(100),
  matchedSkills: z.array(z.string()),
  missingSkills: z.array(z.string()),
  reasons: z.string(),
  levelCompat: z.number().int().min(0).max(100).optional(),
  // optional (không default): chatJson validate hook nhận input-type — fabrication
  // tự coi undefined là "không có gap"
  skillLevelGaps: z.array(skillLevelGapSchema).max(8).optional(),
});

export type MatchResult = z.infer<typeof matchResultSchema>;

/** Parse an toàn details_json từ D1 — rác/cũ trả null (UI render như không có). */
export function parseMatchDetails(json: string | null | undefined): MatchDetails | null {
  if (!json) return null;
  try {
    const parsed = matchDetailsSchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
