// Service tầng matches (D1) — TTL filter + upsert batch + ownership lookup.
// Trước đây match.ts upsert từng row một round-trip và roadmap route tự viết
// ownership JOIN (review P2-1). Upsert dùng db.batch — một round-trip cho cả run.

import { MATCH_TTL_DAYS } from '@/lib/matching/constants';
import { parseStringArray } from '@/lib/json';
import { parseMatchDetails, type MatchDetails } from '@/lib/schemas/match';

export interface OwnedMatchInfo {
  jobId: string;
  missingSkills: string[];
  jobTitle: string;
  jobSkills: string[];
  profile: string; // structured_json thô — route tự parse để báo profile_invalid riêng
}

/**
 * Các job trong `jobIds` đã được match với profile trong `ttlDays` ngày gần nhất
 * VÀ profile chưa đổi kể từ lần match đó (ADR-054: `rebuildActiveProfile` UPDATE
 * in-place nên bắt buộc đối chiếu `profiles.updated_at` — nếu không match cũ được
 * tái dùng vô thời hạn sau mỗi lần user sửa ví). Cùng giây (>=) coi như tươi:
 * rebuild chạy đồng bộ TRƯỚC khi match có thể chạy nên match cùng giây chắc chắn
 * đã dùng profile mới.
 */
export async function filterRecentlyMatched(
  db: D1Database,
  profileId: string,
  jobIds: string[],
  ttlDays: number = MATCH_TTL_DAYS
): Promise<Set<string>> {
  if (jobIds.length === 0) return new Set();
  const placeholders = jobIds.map(() => '?').join(',');
  const { results } = await db
    .prepare(
      `SELECT m.job_id FROM matches m
       JOIN profiles p ON p.id = m.profile_id
       WHERE m.profile_id = ? AND m.created_at > datetime('now', '-' || ? || ' days')
         AND m.created_at >= p.updated_at
         AND m.job_id IN (${placeholders})`
    )
    .bind(profileId, ttlDays, ...jobIds)
    .all<{ job_id: string }>();
  return new Set(results.map((r) => r.job_id));
}

export interface MatchUpsert {
  jobId: string;
  score: number;
  matchedSkills: string[];
  missingSkills: string[];
  reasons: string;
  provider: string | null;
  /** ADR-148: level_compat + skill_level_gaps (trống = match thường). */
  details?: MatchDetails | null;
}

/** Upsert cả loạt match trong MỘT batch (UNIQUE(profile_id, job_id) → refresh score/created_at). */
export async function upsertMatches(db: D1Database, profileId: string, matches: MatchUpsert[]): Promise<number> {
  if (matches.length === 0) return 0;
  const statements = matches.map((m) =>
    db
      .prepare(
        `INSERT INTO matches (id, profile_id, job_id, score, matched_skills_json, missing_skills_json, reasons, llm_provider, details_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(profile_id, job_id) DO UPDATE SET
           score = excluded.score,
           matched_skills_json = excluded.matched_skills_json,
           missing_skills_json = excluded.missing_skills_json,
           reasons = excluded.reasons,
           llm_provider = excluded.llm_provider,
           details_json = excluded.details_json,
           created_at = datetime('now')`
      )
      .bind(
        crypto.randomUUID(),
        profileId,
        m.jobId,
        m.score,
        JSON.stringify(m.matchedSkills),
        JSON.stringify(m.missingSkills),
        m.reasons,
        m.provider,
        JSON.stringify(m.details ?? {})
      )
  );
  await db.batch(statements);
  return matches.length;
}

/** Match thuộc sở hữu user (qua JOIN profiles) kèm ngữ cảnh job/profile cho roadmap. */
export async function getOwnedMatch(db: D1Database, userId: string, matchId: string): Promise<OwnedMatchInfo | null> {
  const row = await db
    .prepare(
      `SELECT m.job_id, m.missing_skills_json,
              j.title AS job_title, j.skills_json AS job_skills_json,
              p.structured_json AS profile_structured_json
       FROM matches m
       JOIN profiles p ON p.id = m.profile_id
       JOIN jobs j ON j.id = m.job_id
       WHERE m.id = ? AND p.user_id = ?`
    )
    .bind(matchId, userId)
    .first<{ job_id: string; missing_skills_json: string; job_title: string; job_skills_json: string; profile_structured_json: string }>();
  if (!row) return null;
  return {
    jobId: row.job_id,
    missingSkills: parseStringArray(row.missing_skills_json),
    jobTitle: row.job_title,
    jobSkills: parseStringArray(row.job_skills_json),
    profile: row.profile_structured_json,
  };
}

export interface JobMatchBrief {
  id: string;
  score: number;
  matchedSkills: string[];
  missingSkills: string[];
  reasons: string;
  details: MatchDetails | null;
}

/**
 * Match mới nhất của user (qua profile ACTIVE) với 1 job — nguồn cho trang
 * /jobs/[id] và apply-brief của thẻ kanban (ADR-080). Trả null khi chưa đối chiếu.
 */
export async function getMatchByJob(db: D1Database, userId: string, jobId: string): Promise<JobMatchBrief | null> {
  const row = await db
    .prepare(
      `SELECT m.id, m.score, m.matched_skills_json, m.missing_skills_json, m.reasons, m.details_json
       FROM matches m
       JOIN profiles p ON p.id = m.profile_id
       JOIN users u ON u.active_profile_id = p.id
       WHERE m.job_id = ? AND u.id = ?
       ORDER BY m.created_at DESC LIMIT 1`
    )
    .bind(jobId, userId)
    .first<{ id: string; score: number; matched_skills_json: string; missing_skills_json: string; reasons: string; details_json: string }>();
  if (!row) return null;
  return {
    id: row.id,
    score: row.score,
    matchedSkills: parseStringArray(row.matched_skills_json),
    missingSkills: parseStringArray(row.missing_skills_json),
    reasons: row.reasons,
    details: parseMatchDetails(row.details_json),
  };
}
