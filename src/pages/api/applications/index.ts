import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin, parseJsonBody } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { decideMatch } from '@/lib/applications';
import { decideMatchSchema } from '@/lib/schemas/application';

// ADR-080: quyết định ở khối Quyết định — đưa việc lên bảng ứng tuyển
// (shortlist) hoặc bỏ qua (dismiss, hoàn tác bằng cách shortlist lại).
export const POST: APIRoute = async ({ request, locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');

  const parsedBody = await parseJsonBody<unknown>(request);
  if (!parsedBody.ok) return parsedBody.response;
  const input = decideMatchSchema.safeParse(parsedBody.body);
  if (!input.success) {
    return apiError(400, 'invalid_body', 'Dữ liệu quyết định không hợp lệ.', {
      issues: input.error.issues.slice(0, 3),
    });
  }

  const env = getEnv(locals);
  const result = await decideMatch(env.DB, user.id, input.data.jobId, input.data.action);
  if (!result.ok) return apiError(result.status, result.code, result.message);
  return Response.json({ ok: true, action: input.data.action, jobId: input.data.jobId });
};
