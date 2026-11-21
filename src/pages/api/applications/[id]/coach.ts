import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin, parseJsonBody } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { allowUserAction } from '@/lib/auth/rate-limit';
import { guardLlmBudget } from '@/lib/llm/quota';
import { getOwnedParsedProfile } from '@/lib/profiles';
import { getMatchByJob } from '@/lib/matches';
import { FINAL_STEP_LABEL, getApplication, listSteps } from '@/lib/applications';
import { parseStringArray } from '@/lib/json';
import { coachInputHash, getFreshCoachPrep, runCoachJob } from '@/lib/coach';
import { abandonDeadJobs, claimJob, getJobById, getLatestJob, releaseJob, type LlmJobRow } from '@/lib/llm-jobs';
import { recordUsage } from '@/lib/llm/usage';
import { generateCoachSchema } from '@/lib/schemas/application';
import { consumeCreditForJob, CREDITS_EXHAUSTED_MESSAGE } from '@/lib/credits';

// POST /api/applications/:id/coach — sinh CHIẾN LƯỢC PHỎNG VẤN (playbook theo
// từng vòng của quy trình công ty đích — JD nêu rõ thì chép đúng, không thì dự
// kiến theo chuẩn vị trí, ADR-163). Chống bịa ADR-005: cấm URL/ngày tuyệt đối,
// USP chỉ neo kỹ năng ứng viên thật (validate trong generate-interview-coach).
// Cache 7 ngày theo input_hash — cache hit không tốn quota/ngân sách. Lần đầu
// sinh playbook cũng seed application_steps từ các vòng (nếu chưa có lộ trình)
// — một quy trình duy nhất để tick/đặt lịch/ghi Đậu-Rớt. Rate limit như plan.
//
// ADR-308: lần sinh chạy trong job llm_jobs (tim đập 5s/lần) — client tải lại
// trang giữa chừng vẫn theo dõi được job cũ (GET /coach), không trừ credit lần
// 2; job chết (runtime huỷ invocation sau khi client rời) được chốt + hoàn
// credit qua đúng một batch. Luồng POST: cache còn mới → trả ngay; job chạy
// rồi → 202 pending (không charge, không gọi LLM); chết → chốt + hoàn rồi nhận
// job mới. `release:true` = client thấy tim ngưng, chỉ chốt + hoàn, không sinh.
const COACH_ATTEMPT_LIMIT = 10;
const JD_EXCERPT_CHARS = 3_000;

/** Bản view job cho client (status + alive để client dừng vòng poll đúng). */
function jobView(job: LlmJobRow | null) {
  return job ? { id: job.id, status: job.status, alive: job.alive, startedAt: job.startedAt, error: job.error } : null;
}

// GET /api/applications/:id/coach — trạng thái lần sinh mới nhất (ADR-308):
// client vừa load trang vừa poll endpoint này mỗi 2.5s tới khi done/failed.
// THUẦN ĐỌC (ADR-037): mọi ghi/chốt job nằm ở POST same-origin.
export const GET: APIRoute = async ({ params, locals }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();

  const env = getEnv(locals);
  const app = await getApplication(env.DB, user.id, params.id!);
  if (!app) return apiError(404, 'application_not_found', 'Không tìm thấy vị trí trên bảng.');

  const job = await getLatestJob(env.DB, app.id, 'coach');
  return Response.json({ job: jobView(job) });
};

export const POST: APIRoute = async ({ params, request, locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);

  if (!(await allowUserAction(env.DB, 'llm-coach', user.id, COACH_ATTEMPT_LIMIT))) {
    return apiError(429, 'rate_limited', 'Bạn đã tạo quá nhiều chiến lược trong thời gian ngắn — thử lại sau ít phút.');
  }

  const parsed = await parseJsonBody<{ force?: unknown; release?: unknown }>(request);
  if (!parsed.ok) return parsed.response;
  const input = generateCoachSchema.safeParse(parsed.body ?? {});
  if (!input.success) {
    return apiError(400, 'invalid_body', 'Dữ liệu yêu cầu không hợp lệ.', {
      issues: input.error.issues.slice(0, 3),
    });
  }

  const app = await getApplication(env.DB, user.id, params.id!);
  if (!app) return apiError(404, 'application_not_found', 'Không tìm thấy vị trí trên bảng.');

  // ADR-308: client quan sát thấy job chết (tim ngưng — thường do trang đã tải
  // lại giữa chừng) → chỉ chốt + hoàn credit, không sinh mới, không tốn gì.
  if (input.data.release) {
    await abandonDeadJobs(env.DB, { applicationId: app.id, task: 'coach' });
    const job = await getLatestJob(env.DB, app.id, 'coach');
    return Response.json({ job: jobView(job) });
  }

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
      // Cache hit vẫn ghi 1 dòng llm_usage 0-token (giữ nguyên hành vi cũ).
      await recordUsage(env.DB, user.id, [], { task: 'coach' });
      return Response.json({ id: cached.id, prep: cached.prep, provider: 'cache', reused: true });
    }
  }

  const budget = await guardLlmBudget(env.DB, env);
  if (!budget.ok) return apiError(429, budget.code, budget.message);

  // ADR-308: nhận job sinh — job chết từ lần trước bị chốt + hoàn TRƯỚC; còn
  // job sống thì trả 202 pending (không trừ credit lần 2 cho reload/2 tab).
  const claim = await claimJob(env.DB, { applicationId: app.id, userId: user.id, task: 'coach', inputHash });
  if (!claim.claimed || !claim.job) {
    return Response.json({ pending: true, job: jobView(claim.job) }, { status: 202 });
  }
  const job = claim.job;

  // ADR-285: mỗi lần sinh mới trừ 1 credit — SAU cache check + validation rẻ,
  // TRƯỚC LLM; ADR-308: trừ + gắn debit vào job + ghi sổ cái MỘT batch.
  const spend = await consumeCreditForJob(env.DB, user.id, job.id, 'coach');
  if (!spend.ok) {
    const current = await getJobById(env.DB, job.id);
    if (current && current.status === 'running') {
      // Hết credit → chốt job (chưa charge nên không hoàn) + trả 429 như cũ.
      await releaseJob(env.DB, job.id, 'credits_exhausted');
      return apiError(429, 'credits_exhausted', CREDITS_EXHAUSTED_MESSAGE);
    }
    // Job bị chốt chết ngay giữa claim–charge (hiếm): để client theo dõi tiếp.
    return Response.json({ pending: true, job: jobView(current) }, { status: 202 });
  }

  const work = runCoachJob({
    db: env.DB,
    env,
    jobId: job.id,
    applicationId: app.id,
    userId: user.id,
    inputHash,
    hadSteps: steps.length > 0,
    input: {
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
    },
  });
  // ADR-308: client rời giữa chừng (tải lại trang) → runtime giữ invocation
  // tối đa ~30s sau ngắt kết nối — waitUntil để job kịp chạy xong và lưu;
  // không kịp thì tim ngưng → job chết → hoàn credit. Promise wrapper nuốt
  // lỗi vì route đã await `work` bên dưới (không sinh unhandled rejection).
  locals.runtime.ctx.waitUntil(work.then(
    () => undefined,
    () => undefined
  ));

  const outcome = await work;
  if (outcome.ok) {
    return Response.json(
      { id: outcome.id, prep: outcome.prep, provider: outcome.provider, stepsSeeded: outcome.stepsSeeded },
      { status: 201 }
    );
  }
  if (outcome.reason === 'llm_failed') {
    // Credit đã hoàn trong runCoachJob (releaseJob).
    return apiError(502, 'llm_failed', 'Không tạo được chiến lược phỏng vấn lúc này — AI provider gặp lỗi (credit đã hoàn lại). Vui lòng thử lại.', {
      detail: outcome.detail,
    });
  }
  if (outcome.reason === 'superseded') {
    // Job bị chốt chết giữa chừng — kết quả bị bỏ, credit đã hoàn bởi bên chốt.
    return apiError(409, 'job_superseded', 'Lần tạo này bị gián đoạn — credit đã hoàn lại. Vui lòng thử lại.');
  }
  return apiError(500, 'internal_error', 'Không tạo được chiến lược phỏng vấn lúc này (credit đã hoàn lại). Vui lòng thử lại.', {
    detail: outcome.detail,
  });
};
