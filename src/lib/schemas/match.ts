import { z } from 'zod';

// Schema kết quả matching CV ↔ job (FDD 3.2) — LLM trả về đúng cấu trúc này,
// ép bằng chatJson (ADR-007). reasons phải là tiếng Việt, 2–4 câu ngắn gọn.

export const matchResultSchema = z.object({
  score: z.number().int().min(0).max(100),
  matchedSkills: z.array(z.string()),
  missingSkills: z.array(z.string()),
  reasons: z.string(),
});

export type MatchResult = z.infer<typeof matchResultSchema>;
