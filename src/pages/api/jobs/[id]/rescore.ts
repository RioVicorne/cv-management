// POST /api/jobs/:id/rescore — chấm lại độ phù hợp cho 1 việc (ADR-197, P1 §2).
// Thuộc vé "việc" (ADR-269: chưa có vé thì lần gọi này tự xé vé), KHÔNG trừ
// match credit (ADR-189 giữ nguyên cho batch quét việc). Tái dùng pipeline chấm của batch
// (matchProfileToJobs với 1 job) + upsertMatches — chủ đích bỏ qua TTL 7 ngày
// để trả điểm MỚI sau khi user cập nhật CV/kỹ năng. Mỗi lần chấm thành công
// đếm gen_rescore của vé.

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
import {
  bumpTicketGen,
  ensureTicket,
  FOLLOWUP_CREDITS_EXHAUSTED_MESSAGE,
  TICKET_GENS_EXHAUSTED_MESSAGE,
  ticketAllowsGen,
} from '@/lib/credits';

export const POST: APIRoute = async ({ params, request, locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);
  const jobId = params.id!;

  const budget = await guardLlmBudget(env.DB, env);
  if (!budget.ok) return apiError(429, budget.code, budget.message);

  // ADR-269: bấm công cụ nào trước thì công cụ đó xé vé — chưa có vé cho việc
  // này thì xé ngay (trừ 1 credit việc); hết credit mới chặn kèm CTA nạp.
  const ensure = await ensureTicket(env.DB, user.id, jobId);
  if (!ensure.ok) return apiError(429, 'followup_credits_exhausted', FOLLOWUP_CREDITS_EXHAUSTED_MESSAGE);
  const ticket = ensure.ticket;
  if (!(await ticketAllowsGen(env.DB, ticket.id, 'rescore'))) {
    return apiError(429, 'ticket_gens_exhausted', TICKET_GENS_EXHAUSTED_MESSAGE);
  }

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
    return apiError(502, 'llm_failed', 'Không chấm lại được lúc này — AI provider gặp lỗi. Vui lòng thử lại.');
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
  await bumpTicketGen(env.DB, ticket.id, 'rescore'); // chấm thành công mới đếm (ADR-197)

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
