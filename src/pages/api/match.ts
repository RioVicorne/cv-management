// FDD 3.1 + 3.2 — chạy matching cho profile active (US-06).
// Prefilter SQL/JS chọn tối đa 25 job → LLM chấm từng job → upsert bảng matches.
// Job đã match trong 7 ngày qua thì bỏ qua (US-06: chạy lại không tạo trùng; AGENTS.md #3).

import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { requireUser } from '@/lib/auth/session';
import { parseCVProfile } from '@/lib/schemas/profile';
import { selectCandidateJobs } from '@/lib/matching/prefilter';
import { matchProfileToJobs } from '@/lib/llm/match-jobs';

// Giới hạn CỨNG số job gửi LLM mỗi lần chạy — không nhận giá trị lớn hơn từ client
const MAX_JOBS_PER_RUN = 25;
// Match còn "tươi" trong 7 ngày → không gọi lại LLM
const MATCH_TTL_DAYS = 7;

export const POST: APIRoute = async ({ request, locals }) => {
  const user = requireUser(locals);
  if (!user) return Response.json({ error: 'unauthorized' }, { status: 401 });

  const env = getEnv(locals);
  const startedAt = Date.now();

  // body optional { profileId } — thiếu/không parse được thì dùng active profile
  let profileId: string | null = null;
  try {
    const body = (await request.json()) as { profileId?: unknown };
    if (typeof body?.profileId === 'string' && body.profileId.length > 0) profileId = body.profileId;
  } catch {
    // body rỗng là hợp lệ
  }

  if (!profileId) {
    const row = await env.DB.prepare('SELECT active_profile_id FROM users WHERE id = ?')
      .bind(user.id)
      .first<{ active_profile_id: string | null }>();
    profileId = row?.active_profile_id ?? null;
    if (!profileId) {
      return Response.json({ error: 'Chưa có CV — upload trước' }, { status: 400 });
    }
  }

  // Owner check: profile phải thuộc user đang đăng nhập
  const profileRow = await env.DB.prepare(
    'SELECT id, structured_json FROM profiles WHERE id = ? AND user_id = ?'
  )
    .bind(profileId, user.id)
    .first<{ id: string; structured_json: string }>();
  if (!profileRow) {
    return Response.json({ error: 'Không tìm thấy profile' }, { status: 404 });
  }

  const profile = parseCVProfile(profileRow.structured_json);
  if (!profile) {
    return Response.json({ error: 'Profile hỏng — hãy upload lại CV' }, { status: 422 });
  }

  // FDD 3.1: prefilter trước khi gọi LLM (AGENTS.md constraint #3)
  const candidates = await selectCandidateJobs(env.DB, profile, { limit: MAX_JOBS_PER_RUN });

  // Bỏ qua job đã match trong 7 ngày qua
  const recentJobIds = new Set<string>();
  if (candidates.length > 0) {
    const placeholders = candidates.map(() => '?').join(',');
    const { results } = await env.DB.prepare(
      `SELECT job_id FROM matches
       WHERE profile_id = ? AND created_at > datetime('now', '-${MATCH_TTL_DAYS} days')
         AND job_id IN (${placeholders})`
    )
      .bind(profileId, ...candidates.map((c) => c.id))
      .all<{ job_id: string }>();
    for (const r of results) recentJobIds.add(r.job_id);
  }

  const toMatch = candidates.filter((c) => !recentJobIds.has(c.id));
  const { matches, failed } = await matchProfileToJobs(env, profile, toMatch);

  // Upsert: UNIQUE(profile_id, job_id) → cập nhật score/skills/reasons + refresh created_at
  let updated = 0;
  for (const m of matches) {
    await env.DB.prepare(
      `INSERT INTO matches (id, profile_id, job_id, score, matched_skills_json, missing_skills_json, reasons, llm_provider, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(profile_id, job_id) DO UPDATE SET
         score = excluded.score,
         matched_skills_json = excluded.matched_skills_json,
         missing_skills_json = excluded.missing_skills_json,
         reasons = excluded.reasons,
         llm_provider = excluded.llm_provider,
         created_at = datetime('now')`
    )
      .bind(
        crypto.randomUUID(),
        profileId,
        m.jobId,
        m.result.score,
        JSON.stringify(m.result.matchedSkills),
        JSON.stringify(m.result.missingSkills),
        m.result.reasons,
        m.provider
      )
      .run();
    updated++;
  }

  // skipped = job đã match gần đây; failed = job bị bỏ qua do LLM lỗi
  const skipped = candidates.length - toMatch.length;
  return Response.json({
    processed: candidates.length,
    updated,
    skipped,
    failed,
    provider: matches[0]?.provider ?? null,
    durationMs: Date.now() - startedAt,
  });
};
