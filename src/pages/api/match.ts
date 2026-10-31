// FDD 3.1 + 3.2 — chạy matching cho profile active (US-06).
// Prefilter SQL/JS chọn tối đa 25 job → LLM chấm từng job → upsert bảng matches.
// Job đã match trong 7 ngày qua VÀ profile chưa đổi từ lần match đó thì bỏ qua
// (US-06: chạy lại không tạo trùng; AGENTS.md #3; ADR-054).

import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin, parseJsonBody } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { getOwnedParsedProfile } from '@/lib/profiles';
import { filterRecentlyMatched, upsertMatches } from '@/lib/matches';
import { selectCandidateJobs } from '@/lib/matching/prefilter';
import { matchProfileToJobs, type CareerPromptContext } from '@/lib/llm/match-jobs';
import { getFeatureFlags } from '@/lib/flags';
import { getOccupationSkillNames, getPrimaryContext } from '@/lib/careers';
import { getWalletBundle } from '@/lib/wallet';

// Giới hạn CỨNG số job gửi LLM mỗi lần chạy — không nhận giá trị lớn hơn từ client
// 10 việc/lần: gói Free Workers cap 50 subrequest/invocation — mỗi việc 1 lượt LLM
// (kèm rotate provider khi fail) nên 25 việc chắc chắn vỡ trần ("Too many subrequests").
const MAX_JOBS_PER_RUN = 10;

export const POST: APIRoute = async ({ request, locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');

  const env = getEnv(locals);
  const startedAt = Date.now();

  // body optional { profileId } — thiếu/không parse được thì dùng active profile
  const parsed = await parseJsonBody<{ profileId?: unknown }>(request);
  const profileIdRaw = parsed.ok ? parsed.body.profileId : undefined;
  const requestedProfileId = typeof profileIdRaw === 'string' && profileIdRaw.length > 0 ? profileIdRaw : null;

  const owned = await getOwnedParsedProfile(env.DB, user.id, requestedProfileId);
  if (!owned.ok) return apiError(owned.status, owned.code, owned.message);
  const { profileId, profile } = owned;

  // ADR-148 (Phase 1.5): có ngữ cảnh nghề → prefilter boost theo kỹ năng của
  // nghề + prompt nhận level tự khai (chiết giảm theo tier evidence).
  let careerContext: CareerPromptContext | undefined;
  let prefilterSkills = profile.skills;
  if (getFeatureFlags(env).careerIntelEnabled) {
    const context = await getPrimaryContext(env.DB, user.id);
    if (context) {
      const [bundle, occupationSkillNames] = await Promise.all([
        getWalletBundle(env.DB, user.id),
        getOccupationSkillNames(env.DB, context.occupationId),
      ]);
      const known = new Set(prefilterSkills.map((s) => s.toLowerCase()));
      prefilterSkills = [...prefilterSkills, ...occupationSkillNames.filter((n) => !known.has(n.toLowerCase()))];
      const claims = new Map<string, { name: string; level?: string; confirmed: boolean }>();
      for (const item of bundle.skills) {
        const name = item.data.name.trim();
        if (!name || claims.has(name.toLowerCase())) continue;
        claims.set(name.toLowerCase(), {
          name,
          level: item.data.level,
          confirmed: item.data.source === 'user_confirmed',
        });
      }
      careerContext = {
        occupationName: context.occupationNameVi ?? context.occupationName,
        specializationName: context.specializationName ?? undefined,
        trackName: context.trackNameVi,
        skillClaims: [...claims.values()].slice(0, 30),
      };
    }
  }

  // FDD 3.1: prefilter trước khi gọi LLM (AGENTS.md constraint #3)
  const candidates = await selectCandidateJobs(env.DB, { ...profile, skills: prefilterSkills }, { limit: MAX_JOBS_PER_RUN });

  // Bỏ qua job đã match trong 7 ngày qua
  const recentJobIds = await filterRecentlyMatched(env.DB, profileId, candidates.map((c) => c.id));
  const toMatch = candidates.filter((c) => !recentJobIds.has(c.id));
  const { matches, failed } = await matchProfileToJobs(env, profile, toMatch, careerContext);

  // Upsert cả loạt trong một batch: UNIQUE(profile_id, job_id) → refresh score/created_at
  const updated = await upsertMatches(
    env.DB,
    profileId,
    matches.map((m) => ({
      jobId: m.jobId,
      score: m.result.score,
      matchedSkills: m.result.matchedSkills,
      missingSkills: m.result.missingSkills,
      reasons: m.result.reasons,
      provider: m.provider,
      details:
        careerContext && (m.result.levelCompat !== undefined || (m.result.skillLevelGaps?.length ?? 0) > 0)
          ? { levelCompat: m.result.levelCompat, skillLevelGaps: m.result.skillLevelGaps ?? [] }
          : null,
    }))
  );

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
