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
import { allowUserAction } from '@/lib/auth/rate-limit';
import { recordUsage } from '@/lib/llm/usage';
import { guardLlmBudget, llmLimits } from '@/lib/llm/quota';
import { getFeatureFlags } from '@/lib/flags';
import { getOccupationSkillNames, getPrimaryContext } from '@/lib/careers';
import { getWalletBundle } from '@/lib/wallet';
import { consumeMatchCreditOrFirstRun, getMatchCredits, refundMatchCredit, CREDITS_EXHAUSTED_MESSAGE } from '@/lib/credits';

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

  // Audit LLM: burst theo user (mọi lối vào — kể cả gọi API trực tiếp/MCP dùng
  // bucket chung 'llm-match'); auto-run dashboard cũng ăn quota này.
  if (!(await allowUserAction(env.DB, 'llm-match', user.id, llmLimits(env).match15m))) {
    return apiError(429, 'rate_limited', 'Bạn đã chạy đối chiếu quá nhiều lần trong 15 phút — vui lòng thử lại sau ít phút.');
  }
  const budget = await guardLlmBudget(env.DB, env);
  if (!budget.ok) return apiError(429, budget.code, budget.message);

  // body optional { profileId } — thiếu/không parse được thì dùng active profile
  const parsed = await parseJsonBody<{ profileId?: unknown }>(request);
  const profileIdRaw = parsed.ok ? parsed.body.profileId : undefined;
  const requestedProfileId = typeof profileIdRaw === 'string' && profileIdRaw.length > 0 ? profileIdRaw : null;

  const owned = await getOwnedParsedProfile(env.DB, user.id, requestedProfileId);
  if (!owned.ok) return apiError(owned.status, owned.code, owned.message);
  const { profileId, profile } = owned;

  // ADR-189 + F19 (ADR-212): tiêu credit TRƯỚC khi chạy — 1 statement atomic gộp
  // điều kiện lượt-đầu-miễn-phí, chặn TOCTOU 2 request song song (web×MCP) cùng
  // đọc "còn 1 credit" rồi cùng chạy free. Run-3 REG2: consume ĐẶT SAU các bước
  // validate rẻ (parse body, ownership profile) — trước đây đặt trước nên các
  // early-exit 400 ở trên làm MẤT credit đã trừ mà không hoàn.
  const entitlement = await consumeMatchCreditOrFirstRun(env.DB, user.id);
  if (!entitlement.ok) {
    return apiError(429, 'credits_exhausted', CREDITS_EXHAUSTED_MESSAGE);
  }

  // Run-3 REG2: mọi exception sau khi đã trừ credit (D1 lỗi ở prefilter/upsert,
  // LLM throw ngoài contract...) đều hoàn credit rồi mới trả lỗi — hết đường
  // "mất credit không chạy gì".
  try {
  // ADR-148 (Phase 1.5): có ngữ cảnh nghề → prefilter boost theo kỹ năng của
  // nghề + prompt nhận level tự khai (chiết giảm theo tier evidence).
  let careerContext: CareerPromptContext | undefined;
  let prefilterSkills = profile.skills;
  let bundleCache: Awaited<ReturnType<typeof getWalletBundle>> | null = null;
  const loadBundle = async () => {
    bundleCache ??= await getWalletBundle(env.DB, user.id);
    return bundleCache;
  };
  if (getFeatureFlags(env).careerIntelEnabled) {
    const context = await getPrimaryContext(env.DB, user.id);
    if (context) {
      const [bundle, occupationSkillNames] = await Promise.all([
        loadBundle(),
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

  // ADR-188: onboarding hỏi "loại hình việc quan tâm" (basic_info.jobInterest) —
  // lọc pool prefilter theo employment_type của job (ADR-181); 'any'/chưa chọn → không lọc.
  const interest = (await loadBundle()).basicInfo?.data.jobInterest ?? null;
  const employmentType = interest === 'freelance' || interest === 'full_time' ? interest : null;

  // FDD 3.1: prefilter trước khi gọi LLM (AGENTS.md constraint #3)
  const candidates = await selectCandidateJobs(env.DB, { ...profile, skills: prefilterSkills }, { limit: MAX_JOBS_PER_RUN, employmentType });

  // Bỏ qua job đã match trong 7 ngày qua
  const recentJobIds = await filterRecentlyMatched(env.DB, profileId, candidates.map((c) => c.id));
  const toMatch = candidates.filter((c) => !recentJobIds.has(c.id));
  const { matches, failed, usage } = await matchProfileToJobs(env, profile, toMatch, careerContext, user.id);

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

  await recordUsage(env.DB, user.id, usage); // mọi attempt (kể cả job fail) — tiền thật

  // ADR-189 + F19 (ADR-212): credit đã trừ trước. Hoàn lại khi đã tiêu credit
  // thật nhưng run không chấm được việc mới nào (toàn cache — TTL reuse, hoặc
  // LLM hỏng hết) — giữ nguyên semantics cũ "không chấm việc thì không tốn".
  if (entitlement.usedCredit && !(toMatch.length > 0 && matches.length > 0)) {
    await refundMatchCredit(env.DB, user.id);
  }
  const creditsLeft = await getMatchCredits(env.DB, user.id);

  // skipped = job đã match gần đây; failed = job bị bỏ qua do LLM lỗi
  const skipped = candidates.length - toMatch.length;
  return Response.json({
    processed: candidates.length,
    updated,
    skipped,
    failed,
    provider: matches[0]?.provider ?? null,
    creditsLeft,
    durationMs: Date.now() - startedAt,
  });
  } catch (err) {
    if (entitlement.usedCredit) {
      await refundMatchCredit(env.DB, user.id).catch(() => {});
    }
    console.error('[match] run failed after credit consumed:', err);
    return apiError(503, 'internal', 'Không chạy được lần đối chiếu này — lượt AI tìm việc đã được hoàn lại. Vui lòng thử lại.');
  }
};
