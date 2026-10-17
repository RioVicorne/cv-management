// Prefilter matching (FDD 3.1) — chấm điểm overlap token CV↔job thuần JS
// để chọn top-N job ứng viên TRƯỚC khi gọi LLM (AGENTS.md constraint #3: kiểm soát chi phí).
// Không phụ thuộc DB/LLM nên hàm scoreJob test được độc lập.

import type { CVProfile } from '@/lib/schemas/profile';

/** Row job tối thiểu cần cho prefilter + LLM matching (từ bảng jobs). */
export interface CandidateJob {
  id: string;
  title: string;
  skills_json: string;
  description: string;
}

export interface PrefilterOptions {
  /** Số job ứng viên trả về để gửi LLM (≤ 25/lần chạy — giới hạn chi phí). */
  limit?: number;
  /** Số job mới nhất lấy từ D1 làm pool chấm điểm. */
  poolSize?: number;
}

// Token giữ nguyên dấu chấm/+/# bên trong để "node.js", "c++", "c#" không vỡ;
// \p{L}\p{N} với flag u bao luôn ký tự tiếng Việt có dấu.
const TOKEN_SPLIT = /[^\p{L}\p{N}+#.]+/u;

/** Tách text thành token thường hóa (lowercase), bỏ token quá ngắn (<2 ký tự). */
export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(TOKEN_SPLIT)
    .map((t) => t.replace(/^[.+#]+|[.+#]+$/g, ''))
    .filter((t) => t.length >= 2);
}

/** skills_json trong D1 là JSON array — parse an toàn, hỏng thì coi như rỗng. */
function parseSkillsJson(skillsJson: string): string[] {
  try {
    const parsed: unknown = JSON.parse(skillsJson);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((s): s is string => typeof s === 'string');
  } catch {
    return [];
  }
}

/**
 * Điểm overlap 0–100: tỷ lệ token của profile (skills + keywords) xuất hiện trong
 * token của job (title + skills + description). Case-insensitive.
 * Profile trống → 0 (không có gì để đối chiếu).
 */
export function scoreJob(
  profileSkills: string[],
  profileKeywords: string[],
  job: { title: string; skillsJson: string; description: string }
): number {
  const profileTokens = new Set<string>([
    ...profileSkills.flatMap((s) => tokenize(s)),
    ...tokenize(profileKeywords.join(' ')),
  ]);
  if (profileTokens.size === 0) return 0;

  const jobTokens = new Set<string>([
    ...tokenize(job.title),
    ...parseSkillsJson(job.skillsJson).flatMap((s) => tokenize(s)),
    ...tokenize(job.description),
  ]);

  let overlap = 0;
  for (const token of profileTokens) {
    if (jobTokens.has(token)) overlap++;
  }
  return Math.round((overlap / profileTokens.size) * 100);
}

/**
 * Chọn job ứng viên cho 1 profile: lấy job active (expired_at IS NULL) mới nhất
 * theo fetched_at DESC giới hạn poolSize, chấm điểm overlap, trả về top `limit`
 * job điểm cao nhất (mới hơn xếp trước khi bằng điểm — sort ổn định giữ thứ tự fetch).
 */
export async function selectCandidateJobs(
  db: D1Database,
  profile: CVProfile,
  options: PrefilterOptions = {}
): Promise<CandidateJob[]> {
  const { limit = 25, poolSize = 200 } = options;

  const { results } = await db
    .prepare(
      `SELECT id, title, skills_json, description
       FROM jobs
       WHERE expired_at IS NULL
       ORDER BY fetched_at DESC
       LIMIT ?`
    )
    .bind(poolSize)
    .all<CandidateJob>();

  // profile → skills + headline + summary (FDD 3.1: keyword/skills trước khi gọi LLM)
  const scored = results.map((job) => ({
    job,
    score: scoreJob(profile.skills, [profile.headline, profile.summary], {
      title: job.title,
      skillsJson: job.skills_json,
      description: job.description,
    }),
  }));
  scored.sort((a, b) => b.score - a.score);

  return scored.slice(0, limit).map((s) => s.job);
}
