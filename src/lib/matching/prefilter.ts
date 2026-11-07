// Prefilter matching (FDD 3.1) — chấm điểm overlap token CV↔job thuần JS
// để chọn top-N job ứng viên TRƯỚC khi gọi LLM (AGENTS.md constraint #3: kiểm soát chi phí).
// Không phụ thuộc DB/LLM nên hàm scoreJob test được độc lập.

import type { CVProfile } from '@/lib/schemas/profile';
import { parseStringArray } from '@/lib/json';

/** Job ứng viên đã qua chuẩn bị cho prefilter + LLM matching — skills đã parse sẵn
 *  (tầng LLM không đụng tên cột/JSON của D1). */
export interface CandidateJob {
  id: string;
  title: string;
  skills: string[];
  description: string;
}

export interface PrefilterOptions {
  /** Số job ứng viên trả về để gửi LLM (≤ 25/lần chạy — giới hạn chi phí). */
  limit?: number;
  /** Số job mới nhất lấy từ D1 làm pool chấm điểm. */
  poolSize?: number;
  /** Chỉ lấy job loại hình này (ADR-188: lựa chọn từ onboarding, cột
   * employment_type ADR-181) — null/undefined = không lọc. */
  employmentType?: 'freelance' | 'full_time' | null;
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

/** skills_json trong D1 là JSON array — parse qua helper chung, hỏng thì coi như rỗng. */

/**
 * Điểm overlap 0–100: tỷ lệ token của profile (skills + keywords) xuất hiện trong
 * token của job (title + skills + description). Case-insensitive.
 * Profile trống → 0 (không có gì để đối chiếu).
 */
export function scoreJob(
  profileSkills: string[],
  profileKeywords: string[],
  job: { title: string; skills: string[]; description: string }
): number {
  const profileTokens = new Set<string>([
    ...profileSkills.flatMap((s) => tokenize(s)),
    ...tokenize(profileKeywords.join(' ')),
  ]);
  if (profileTokens.size === 0) return 0;

  const jobTokens = new Set<string>([
    ...tokenize(job.title),
    ...job.skills.flatMap((s) => tokenize(s)),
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
  const { limit = 25, poolSize = 200, employmentType = null } = options;

  // Điều kiện dựng theo chuỗi (không `? IS NULL OR`) để giữ được index
  // idx_jobs_employment(employment_type, expired_at, fetched_at DESC).
  const { results } = await db
    .prepare(
      `SELECT id, title, skills_json, description
       FROM jobs
       WHERE expired_at IS NULL${employmentType ? ' AND employment_type = ?' : ''}
       ORDER BY fetched_at DESC
       LIMIT ?`
    )
    .bind(...(employmentType ? [employmentType, poolSize] : [poolSize]))
    .all<{ id: string; title: string; skills_json: string; description: string }>();

  // profile → skills + headline + summary (FDD 3.1: keyword/skills trước khi gọi LLM)
  const scored = results.map((row) => {
    const job: CandidateJob = {
      id: row.id,
      title: row.title,
      skills: parseStringArray(row.skills_json),
      description: row.description,
    };
    return {
      job,
      score: scoreJob(profile.skills, [profile.headline, profile.summary], job),
    };
  });
  scored.sort((a, b) => b.score - a.score);

  return scored.slice(0, limit).map((s) => s.job);
}
