import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin, parseJsonBody } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { deleteStep, setStepOutcome, updateStep } from '@/lib/applications';
import { updateStepSchema } from '@/lib/schemas/application';

// PATCH /api/steps/:id — tick hoàn thành / hoàn tác / đổi tên / chốt kết quả
// (outcome → tự chuyển thẻ sang cột Thư mời/Đã đóng, trả movedToColumnLabel).
export const PATCH: APIRoute = async ({ params, request, locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');

  const parsedBody = await parseJsonBody<unknown>(request);
  if (!parsedBody.ok) return parsedBody.response;
  const input = updateStepSchema.safeParse(parsedBody.body);
  if (!input.success) {
    return apiError(400, 'invalid_body', 'Dữ liệu bước không hợp lệ.', {
      issues: input.error.issues.slice(0, 3),
    });
  }

  const env = getEnv(locals);
  const result = input.data.outcome
    ? await setStepOutcome(env.DB, user.id, params.id!, input.data.outcome)
    : await updateStep(env.DB, user.id, params.id!, input.data);
  if (!result.ok) return apiError(result.status, result.code, result.message);
  return Response.json({
    ok: true,
    step: result.step ?? null,
    movedToColumnLabel: result.movedToColumnLabel ?? null,
  });
};

// DELETE /api/steps/:id — xóa một bước khỏi lộ trình.
export const DELETE: APIRoute = async ({ params, request, locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');

  const env = getEnv(locals);
  const result = await deleteStep(env.DB, user.id, params.id!);
  if (!result.ok) return apiError(result.status, result.code, result.message);
  return Response.json({ ok: true, id: result.id });
};
