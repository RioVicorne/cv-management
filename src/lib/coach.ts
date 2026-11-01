// Service tầng interview_coach (D1) — cache playbook chiến lược phỏng vấn
// (ADR-163) theo pattern roadmaps: append-only, latest-wins. Cache hit khi
// còn mới hơn TTL 7 ngày VÀ khớp input_hash (JD/đối chiếu/profile/label vòng
// đổi → hash đổi → sinh lại). Đọc lại luôn parse zod — dữ liệu rác trả null.

import { sha256Hex } from '@/lib/auth/codec';
import { interviewCoachSchema, type InterviewCoachPrep } from '@/lib/schemas/application';

export const COACH_TTL_DAYS = 7;
/** Bump khi đổi prompt/schema làm playbook cũ không còn tương thích. */
export const COACH_CACHE_VERSION = 'v1';

export interface CoachPrepRow {
  id: string;
  prep: InterviewCoachPrep;
  provider: string | null;
  createdAt: string;
}

export function parseCoachPrep(json: string): InterviewCoachPrep | null {
  try {
    const result = interviewCoachSchema.safeParse(JSON.parse(json));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

/** Cache key: mọi đầu vào ảnh hưởng nội dung playbook — đổi cái nào cũng sinh lại. */
export async function coachInputHash(parts: {
  jobId: string;
  jdExcerpt: string;
  score: number | null;
  matchedSkills: string[];
  missingSkills: string[];
  profileSkills: string[];
  profileHeadline: string;
  stepLabels: string[];
}): Promise<string> {
  const payload = JSON.stringify([
    COACH_CACHE_VERSION,
    parts.jobId,
    parts.jdExcerpt,
    parts.score,
    [...parts.matchedSkills].sort(),
    [...parts.missingSkills].sort(),
    [...parts.profileSkills].sort(),
    parts.profileHeadline,
    parts.stepLabels,
  ]);
  return sha256Hex(payload);
}

/** Playbook còn mới (≤ttlDays) + đúng input_hash hiện tại — null nếu hết hạn/hỏng/changes. */
export async function getFreshCoachPrep(
  db: D1Database,
  applicationId: string,
  inputHash: string,
  ttlDays: number = COACH_TTL_DAYS
): Promise<CoachPrepRow | null> {
  const row = await db
    .prepare(
      `SELECT id, content_json, llm_provider, created_at FROM interview_coach
       WHERE application_id = ? AND input_hash = ? AND created_at > datetime('now', '-' || ? || ' days')
       ORDER BY created_at DESC LIMIT 1`
    )
    .bind(applicationId, inputHash, ttlDays)
    .first<{ id: string; content_json: string; llm_provider: string | null; created_at: string }>();
  if (!row) return null;
  const prep = parseCoachPrep(row.content_json);
  return prep ? { id: row.id, prep, provider: row.llm_provider, createdAt: row.created_at } : null;
}

/** Playbook mới nhất của application (GET apply-brief) — không quan tâm hash/TTL. */
export async function getCoachByApplication(db: D1Database, applicationId: string): Promise<CoachPrepRow | null> {
  const row = await db
    .prepare(
      `SELECT id, content_json, llm_provider, created_at FROM interview_coach
       WHERE application_id = ? ORDER BY created_at DESC LIMIT 1`
    )
    .bind(applicationId)
    .first<{ id: string; content_json: string; llm_provider: string | null; created_at: string }>();
  if (!row) return null;
  const prep = parseCoachPrep(row.content_json);
  return prep ? { id: row.id, prep, provider: row.llm_provider, createdAt: row.created_at } : null;
}

export async function saveCoachPrep(
  db: D1Database,
  applicationId: string,
  userId: string,
  inputHash: string,
  prep: InterviewCoachPrep,
  provider: string
): Promise<string> {
  const id = crypto.randomUUID();
  await db
    .prepare('INSERT INTO interview_coach (id, application_id, user_id, input_hash, content_json, llm_provider) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, applicationId, userId, inputHash, JSON.stringify(prep), provider)
    .run();
  return id;
}
