import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin, parseJsonBody } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import {
  deleteApplication,
  getApplication,
  getBoardColumns,
  listEventsForApplication,
  listSteps,
  moveApplication,
} from '@/lib/applications';
import { getMatchByJob } from '@/lib/matches';
import { getTailoredCvByJob } from '@/lib/tailored';
import { getCoachByApplication } from '@/lib/coach';
import { getRunningJob } from '@/lib/llm-jobs';
import { moveApplicationSchema } from '@/lib/schemas/application';

// Apply-brief (ADR-080 khối Tiến độ): mở thẻ kanban → mọi thứ cần để ứng tuyển
// vị trí này — match AI, CV tailored mới nhất, LỘ TRÌNH từng bước (application_
// steps) + sự kiện lịch đã đặt, và chiến lược phỏng vấn (interview_coach,
// ADR-163). GET session-auth, chỉ đọc → không cần assertSameOrigin (ADR-037).
// Dùng chung từ board lẫn lịch (click sự kiện).
export const GET: APIRoute = async ({ params, locals }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();

  const env = getEnv(locals);
  const app = await getApplication(env.DB, user.id, params.id!);
  if (!app) return apiError(404, 'application_not_found', 'Không tìm thấy vị trí trên bảng.');

  const [match, tailoredCv, steps, events, coach, coachJob, columns] = await Promise.all([
    getMatchByJob(env.DB, user.id, app.jobId),
    getTailoredCvByJob(env.DB, user.id, app.jobId),
    listSteps(env.DB, user.id, app.id),
    listEventsForApplication(env.DB, user.id, app.id),
    getCoachByApplication(env.DB, app.id),
    // ADR-308: lần sinh chiến lược đang chạy (tim đập ở server) — client thấy
    // cái này thì hiện tiếp màn "Đang tạo…" và poll GET /coach thay vì sinh mới.
    getRunningJob(env.DB, app.id, 'coach'),
    // ADR-180: chips chuyển cột trên trang chi tiết (mobile không kéo thẻ được —
    // HTML5 DnD chết trên touch, nút ⇄ đã gỡ ADR-165).
    getBoardColumns(env.DB, user.id),
  ]);

  return Response.json({
    application: {
      id: app.id,
      jobId: app.jobId,
      columnId: app.columnId,
      note: app.note,
      jobTitle: app.jobTitle,
      jobCompany: app.jobCompany,
      jobUrl: app.jobUrl,
      score: app.score,
    },
    columns: columns.map((c) => ({ id: c.id, label: c.label })),
    match,
    tailoredCv,
    steps,
    events,
    coach: coach ? { id: coach.id, prep: coach.prep, provider: coach.provider, createdAt: coach.createdAt } : null,
    coachJob: coachJob
      ? { id: coachJob.id, status: coachJob.status, alive: coachJob.alive, startedAt: coachJob.startedAt }
      : null,
  });
};

// ADR-080: kéo card giữa cột / sắp xếp trong cột / ghi chú (khối Tiến độ).
// Ownership (WHERE user_id) nằm trong service — user khác thấy 404 chung.
export const PATCH: APIRoute = async ({ params, request, locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');

  const parsedBody = await parseJsonBody<unknown>(request);
  if (!parsedBody.ok) return parsedBody.response;
  const input = moveApplicationSchema.safeParse(parsedBody.body);
  if (!input.success) {
    return apiError(400, 'invalid_body', 'Dữ liệu di chuyển không hợp lệ.', {
      issues: input.error.issues.slice(0, 3),
    });
  }

  const env = getEnv(locals);
  const result = await moveApplication(env.DB, user.id, params.id!, input.data);
  if (!result.ok) return apiError(result.status, result.code, result.message);
  return Response.json({ ok: true, id: result.id });
};

// Bỏ khỏi bảng — việc quay lại khối Quyết định nếu còn khớp đối chiếu.
export const DELETE: APIRoute = async ({ params, request, locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');

  const env = getEnv(locals);
  const result = await deleteApplication(env.DB, user.id, params.id!);
  if (!result.ok) return apiError(result.status, result.code, result.message);
  return Response.json({ ok: true, id: result.id });
};
