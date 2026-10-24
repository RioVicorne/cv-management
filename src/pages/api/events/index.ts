import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin, parseJsonBody } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { createEvent } from '@/lib/applications';
import { createEventSchema } from '@/lib/schemas/application';

// ADR-080: thêm sự kiện lịch ứng tuyển (hạn nộp / phỏng vấn / follow-up / lưu ý),
// gắn vị trí trên bảng hoặc tự do.
export const POST: APIRoute = async ({ request, locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');

  const parsedBody = await parseJsonBody<unknown>(request);
  if (!parsedBody.ok) return parsedBody.response;
  const input = createEventSchema.safeParse(parsedBody.body);
  if (!input.success) {
    return apiError(400, 'invalid_body', input.error.issues[0]?.message ?? 'Dữ liệu sự kiện không hợp lệ.', {
      issues: input.error.issues.slice(0, 3),
    });
  }

  const env = getEnv(locals);
  const result = await createEvent(env.DB, user.id, input.data);
  if (!result.ok) return apiError(result.status, result.code, result.message);
  return Response.json({ ok: true, id: result.id });
};
