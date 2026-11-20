import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin, parseJsonBody } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { allowUserAction } from '@/lib/auth/rate-limit';
import { guardLlmBudget } from '@/lib/llm/quota';
import { getOwnedParsedProfile } from '@/lib/profiles';
import { getMatchByJob } from '@/lib/matches';
import {
  clearSteps,
  getApplication,
  listSteps,
  seedSteps,
} from '@/lib/applications';
import { parseStringArray } from '@/lib/json';
import { generateInterviewPlan } from '@/lib/llm/generate-interview-plan';
import { recordUsage, toUsageAttempts } from '@/lib/llm/usage';
import { generatePlanSchema } from '@/lib/schemas/application';
import { LlmError } from '@/lib/llm/client';
import {
  bumpTicketGen,
  ensureTicket,
  FOLLOWUP_CREDITS_EXHAUSTED_MESSAGE,
  TICKET_GENS_EXHAUSTED_MESSAGE,
  ticketAllowsGen,
} from '@/lib/credits';

// POST /api/applications/:id/plan — sinh LỘ TRÌNH ỨNG TUYỂN bằng AI (góc nhìn
// người đi phỏng vấn: từng vòng, nội dung, việc chuẩn bị, khung thời gian tương
// đối — chống bịa theo ADR-005). Seed lazy lần đầu; force chỉ khi chưa có bước
// hoàn thành. Rate limit như tailor (tier bulk nhưng vẫn tốn 1 call LLM).
const PLAN_ATTEMPT_LIMIT = 10;
const JD_EXCERPT_CHARS = 1200;

export const POST: APIRoute = async ({ params, request, locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);

  if (!(await allowUserAction(env.DB, 'llm-plan', user.id, PLAN_ATTEMPT_LIMIT))) {
    return apiError(429, 'rate_limited', 'Bạn đã tạo quá nhiều lộ trình trong thời gian ngắn — thử lại sau ít phút.');
  }

  const parsed = await parseJsonBody<{ force?: unknown }>(request);
  if (!parsed.ok) return parsed.response;
  const input = generatePlanSchema.safeParse(parsed.body ?? {});
  if (!input.success) {
    return apiError(400, 'invalid_body', 'Dữ liệu yêu cầu không hợp lệ.', {
      issues: input.error.issues.slice(0, 3),
    });
  }

  const app = await getApplication(env.DB, user.id, params.id!);
  if (!app) return apiError(404, 'application_not_found', 'Không tìm thấy vị trí trên bảng.');

  const existing = await listSteps(env.DB, user.id, app.id);
  if (existing.length > 0) {
    if (!input.data.force) {
      return apiError(400, 'plan_exists', 'Vị trí này đã có lộ trình — kéo xuống để xem.');
    }
    if (existing.some((s) => s.state === 'done')) {
      return apiError(400, 'plan_locked', 'Lộ trình đã có bước hoàn thành — không tạo lại được, xóa bước thủ công nếu cần.');
    }
  }

  // ADR-269: bấm công cụ nào trước thì công cụ đó xé vé — chưa có vé cho việc
  // này thì xé ngay (trừ 1 credit việc); hết credit mới chặn kèm CTA nạp.
  const ensure = await ensureTicket(env.DB, user.id, app.jobId);
  if (!ensure.ok) return apiError(429, 'followup_credits_exhausted', FOLLOWUP_CREDITS_EXHAUSTED_MESSAGE);
  const ticket = ensure.ticket;
  if (!(await ticketAllowsGen(env.DB, ticket.id, 'plan'))) {
    return apiError(429, 'ticket_gens_exhausted', TICKET_GENS_EXHAUSTED_MESSAGE);
  }

  // F29 (ADR-213): plan là route thứ 3 thiếu guardLlmBudget (coach có sẵn)
  const budget = await guardLlmBudget(env.DB, env);
  if (!budget.ok) return apiError(429, budget.code, budget.message);

  const owned = await getOwnedParsedProfile(env.DB, user.id, null);
  if (!owned.ok) return apiError(owned.status, owned.code, owned.message);
  const { profile } = owned;

  const jobRow = await env.DB
    .prepare('SELECT title, company, skills_json, description FROM jobs WHERE id = ?')
    .bind(app.jobId)
    .first<{ title: string; company: string | null; skills_json: string; description: string }>();
  if (!jobRow) return apiError(404, 'job_not_found', 'Không tìm thấy việc làm.');

  const match = await getMatchByJob(env.DB, user.id, app.jobId);

  let generated: Awaited<ReturnType<typeof generateInterviewPlan>>;
  try {
    generated = await generateInterviewPlan(env, {
      jobTitle: jobRow.title,
      company: jobRow.company,
      jobSkills: parseStringArray(jobRow.skills_json),
      jdExcerpt: jobRow.description.slice(0, JD_EXCERPT_CHARS),
      matchedSkills: match?.matchedSkills ?? [],
      missingSkills: match?.missingSkills ?? [],
      score: match?.score ?? app.score,
      profileHeadline: profile.headline,
      profileSkills: profile.skills,
    });
  } catch (err) {
    if (err instanceof LlmError) {
      console.error('[plan] LLM thất bại:', err.attempts);
      await recordUsage(env.DB, user.id, toUsageAttempts('plan', err.attempts));
      return apiError(502, 'llm_failed', 'Không tạo được lộ trình lúc này — AI provider gặp lỗi. Vui lòng thử lại.', {
        detail: err.message,
      });
    }
    throw err;
  }

  await recordUsage(env.DB, user.id, generated.usage);

  if (existing.length > 0) await clearSteps(env.DB, user.id, app.id);
  await seedSteps(env.DB, app.id, generated.plan.stages);
  await bumpTicketGen(env.DB, ticket.id, 'plan'); // sinh mới thành công mới đếm (ADR-197)

  const steps = await listSteps(env.DB, user.id, app.id);
  return Response.json({ steps, provider: generated.provider }, { status: 201 });
};
