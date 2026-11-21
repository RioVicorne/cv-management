// POST /api/jobs/:id/rescore — chấm lại độ phù hợp cho 1 việc (ADR-285).
// Mỗi lần chấm trừ 1 credit (pool credit chung); không sinh được kết quả thì
// hoàn lại. Tái dùng pipeline chấm của batch
// (matchProfileToJobs với 1 job) + upsertMatches — chủ đích bỏ qua TTL 7 ngày
// để trả điểm MỚI sau khi user cập nhật CV/kỹ năng.

import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin, parseJsonBody } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { getOwnedParsedProfile } from '@/lib/profiles';
import { parseStringArray } from '@/lib/json';
import { matchProfileToJobs } from '@/lib/llm/match-jobs';
import { upsertMatches } from '@/lib/matches';
import { recordUsage } from '@/lib/llm/usage';
import { guardLlmBudget } from '@/lib/llm/quota';
import { consumeCredit, refundCredit, CREDITS_EXHAUSTED_MESSAGE } from '@/lib/credits';

export const POST: APIRoute = async ({ params, request, locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);
  const jobId = params.id!;

  const budget = await guardLlmBudget(env.DB, env);
  if (!budget.ok) return apiError(429, budget.code, budget.message);

  // body optional { profileId } — thiếu thì dùng profile active (như /api/match)
  const parsed = await parseJsonBody<{ profileId?: unknown }>(request);
  const profileIdRaw = parsed.ok ? parsed.body.profileId : undefined;
  const requestedProfileId = typeof profileIdRaw === 'string' && profileIdRaw.length > 0 ? profileIdRaw : null;

  const owned = await getOwnedParsedProfile(env.DB, user.id, requestedProfileId);
  if (!owned.ok) return apiError(owned.status, owned.code, owned.message);
  const { profileId, profile } = owned;

  const jobRow = await env.DB
    .prepare('SELECT title, skills_json, description FROM jobs WHERE id = ?')
    .bind(jobId)
    .first<{ title: string; skills_json: string; description: string }>();
  if (!jobRow) return apiError(404, 'job_not_found', 'Không tìm thấy việc làm.');

  // ADR-285: mỗi lần chấm lại trừ 1 credit (atomic) — đặt SAU validation rẻ;
  // không chấm được kết quả nào thì hoàn ở nhánh `!m` bên dưới.
  const spend = await consumeCredit(env.DB, user.id, 'rescore');
  if (!spend.ok) {
    return apiError(429, 'credits_exhausted', CREDITS_EXHAUSTED_MESSAGE);
  }

  const { matches, failed, usage } = await matchProfileToJobs(
    env,
    profile,
    [{ id: jobId, title: jobRow.title, skills: parseStringArray(jobRow.skills_json), description: jobRow.description }],
    undefined,
    user.id
  );
  await recordUsage(env.DB, user.id, usage); // mọi attempt (kể cả fail) — tiền thật

  const m = matches[0];
  if (!m) {
    await refundCredit(env.DB, user.id, { task: 'rescore', relatedTxId: spend.txId }); // ADR-285: không chấm được việc nào → hoàn credit
    return apiError(502, 'llm_failed', 'Không chấm lại được lúc này — AI provider gặp lỗi (credit đã hoàn lại). Vui lòng thử lại.');
  }

  await upsertMatches(env.DB, profileId, [
    {
      jobId,
      score: m.result.score,
      matchedSkills: m.result.matchedSkills,
      missingSkills: m.result.missingSkills,
      reasons: m.result.reasons,
      provider: m.provider,
    },
  ]);
  return Response.json(
    {
      jobId,
      score: m.result.score,
      matchedSkills: m.result.matchedSkills,
      missingSkills: m.result.missingSkills,
      reasons: m.result.reasons,
      provider: m.provider,
    },
    { status: 201 }
  );
};
