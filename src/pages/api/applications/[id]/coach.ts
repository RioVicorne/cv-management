import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin, parseJsonBody } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { allowUserAction } from '@/lib/auth/rate-limit';
import { guardLlmBudget } from '@/lib/llm/quota';
import { getOwnedParsedProfile } from '@/lib/profiles';
import { getMatchByJob } from '@/lib/matches';
import { FINAL_STEP_LABEL, getApplication, listSteps, seedSteps } from '@/lib/applications';
import { parseStringArray } from '@/lib/json';
import { generateInterviewCoach } from '@/lib/llm/generate-interview-coach';
import { recordUsage, toUsageAttempts } from '@/lib/llm/usage';
import { generateCoachSchema } from '@/lib/schemas/application';
import { coachInputHash, getFreshCoachPrep, saveCoachPrep } from '@/lib/coach';
import { LlmError } from '@/lib/llm/client';
import {
  bumpTicketGen,
  ensureTicket,
  FOLLOWUP_CREDITS_EXHAUSTED_MESSAGE,
  TICKET_GENS_EXHAUSTED_MESSAGE,
  ticketAllowsGen,
} from '@/lib/credits';

// POST /api/applications/:id/coach — sinh CHIẾN LƯỢC PHỎNG VẤN (playbook theo
// từng vòng của quy trình công ty đích — JD nêu rõ thì chép đúng, không thì dự
// kiến theo chuẩn vị trí, ADR-163). Chống bịa ADR-005: cấm URL/ngày tuyệt đối,
// USP chỉ neo kỹ năng ứng viên thật (validate trong generate-interview-coach).
// Cache 7 ngày theo input_hash — cache hit không tốn quota/ngân sách. Lần đầu
// sinh playbook cũng seed application_steps từ các vòng (nếu chưa có lộ trình)
// — một quy trình duy nhất để tick/đặt lịch/ghi Đậu-Rớt. Rate limit như plan.
const COACH_ATTEMPT_LIMIT = 10;
const JD_EXCERPT_CHARS = 3_000;

export const POST: APIRoute = async ({ params, request, locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);

  if (!(await allowUserAction(env.DB, 'llm-coach', user.id, COACH_ATTEMPT_LIMIT))) {
    return apiError(429, 'rate_limited', 'Bạn đã tạo quá nhiều chiến lược trong thời gian ngắn — thử lại sau ít phút.');
  }

  const parsed = await parseJsonBody<{ force?: unknown }>(request);
  if (!parsed.ok) return parsed.response;
  const input = generateCoachSchema.safeParse(parsed.body ?? {});
  if (!input.success) {
    return apiError(400, 'invalid_body', 'Dữ liệu yêu cầu không hợp lệ.', {
      issues: input.error.issues.slice(0, 3),
    });
  }

  const app = await getApplication(env.DB, user.id, params.id!);
  if (!app) return apiError(404, 'application_not_found', 'Không tìm thấy vị trí trên bảng.');

  const jobRow = await env.DB
    .prepare('SELECT title, company, skills_json, description FROM jobs WHERE id = ?')
    .bind(app.jobId)
    .first<{ title: string; company: string | null; skills_json: string; description: string }>();
  if (!jobRow) return apiError(404, 'job_not_found', 'Không tìm thấy việc làm.');

  const [owned, match, steps] = await Promise.all([
    getOwnedParsedProfile(env.DB, user.id, null),
    getMatchByJob(env.DB, user.id, app.jobId),
    listSteps(env.DB, user.id, app.id),
  ]);
  if (!owned.ok) return apiError(owned.status, owned.code, owned.message);
  const { profile } = owned;

  const jdExcerpt = jobRow.description.slice(0, JD_EXCERPT_CHARS);
  const stepLabels = steps.map((s) => s.label).filter((label) => label !== FINAL_STEP_LABEL);
  const inputHash = await coachInputHash({
    jobId: app.jobId,
    jdExcerpt,
    score: match?.score ?? app.score,
    matchedSkills: match?.matchedSkills ?? [],
    missingSkills: match?.missingSkills ?? [],
    profileSkills: profile.skills,
    profileHeadline: profile.headline,
    stepLabels,
  });

  // Cache hit: playbook còn mới + đầu vào chưa đổi → trả ngay, không tốn call.
  if (!input.data.force) {
    const cached = await getFreshCoachPrep(env.DB, app.id, inputHash);
    if (cached) {
      await recordUsage(env.DB, user.id, [], { task: 'coach' });
      return Response.json({ id: cached.id, prep: cached.prep, provider: 'cache', reused: true });
    }
  }

  // ADR-269: bấm công cụ nào trước thì công cụ đó xé vé — chưa có vé cho việc
  // này thì xé ngay (trừ 1 credit việc); hết credit mới chặn kèm CTA nạp.
  const ensure = await ensureTicket(env.DB, user.id, app.jobId);
  if (!ensure.ok) return apiError(429, 'followup_credits_exhausted', FOLLOWUP_CREDITS_EXHAUSTED_MESSAGE);
  const ticket = ensure.ticket;
  if (!(await ticketAllowsGen(env.DB, ticket.id, 'coach'))) {
    return apiError(429, 'ticket_gens_exhausted', TICKET_GENS_EXHAUSTED_MESSAGE);
  }

  const budget = await guardLlmBudget(env.DB, env);
  if (!budget.ok) return apiError(429, budget.code, budget.message);

  let generated: Awaited<ReturnType<typeof generateInterviewCoach>>;
  try {
    generated = await generateInterviewCoach(env, {
      jobTitle: jobRow.title,
      company: jobRow.company,
      jobSkills: parseStringArray(jobRow.skills_json),
      jdExcerpt,
      matchedSkills: match?.matchedSkills ?? [],
      missingSkills: match?.missingSkills ?? [],
      score: match?.score ?? app.score,
      profileHeadline: profile.headline,
      profileSkills: profile.skills,
      existingStepLabels: stepLabels,
      userId: user.id,
    });
  } catch (err) {
    if (err instanceof LlmError) {
      console.error('[coach] LLM thất bại:', err.attempts);
      await recordUsage(env.DB, user.id, toUsageAttempts('coach', err.attempts));
      return apiError(502, 'llm_failed', 'Không tạo được chiến lược phỏng vấn lúc này — AI provider gặp lỗi. Vui lòng thử lại.', {
        detail: err.message,
      });
    }
    throw err;
  }

  await recordUsage(env.DB, user.id, generated.usage);

  const id = await saveCoachPrep(env.DB, app.id, user.id, inputHash, generated.prep, generated.provider);
  await bumpTicketGen(env.DB, ticket.id, 'coach'); // sinh mới thành công mới đếm (ADR-197)

  // Chưa có lộ trình → seed application_steps từ các vòng playbook (label/
  // focus=goal/prep/timelineHint; seedSteps tự thêm bước "Kết quả cuối").
  // List lại steps SAU call LLM (~30s): user có thể đã bấm "Tạo lộ trình" song
  // song trong lúc chờ — tránh seed đúp.
  let stepsSeeded = false;
  const stepsNow = steps.length === 0 ? await listSteps(env.DB, user.id, app.id) : steps;
  if (stepsNow.length === 0) {
    await seedSteps(
      env.DB,
      app.id,
      generated.prep.stages.map((stage) => ({
        label: stage.label,
        focus: stage.goal,
        prep: stage.prep,
        timelineHint: stage.timelineHint,
      }))
    );
    stepsSeeded = true;
  }

  return Response.json({ id, prep: generated.prep, provider: generated.provider, stepsSeeded }, { status: 201 });
};
