import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin, parseJsonBody } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { deleteBoardColumn, renameBoardColumn } from '@/lib/applications';
import { renameBoardColumnSchema } from '@/lib/schemas/application';

// ADR-080: đổi tên / xóa cột kanban (xóa chỉ khi cột trống, luôn giữ ≥1 cột).
export const PATCH: APIRoute = async ({ params, request, locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');

  const parsedBody = await parseJsonBody<unknown>(request);
  if (!parsedBody.ok) return parsedBody.response;
  const input = renameBoardColumnSchema.safeParse(parsedBody.body);
  if (!input.success) {
    return apiError(400, 'invalid_body', input.error.issues[0]?.message ?? 'Tên cột không hợp lệ.');
  }

  const env = getEnv(locals);
  const result = await renameBoardColumn(env.DB, user.id, params.id!, input.data.label);
  if (!result.ok) return apiError(result.status, result.code, result.message);
  return Response.json({ ok: true, id: result.id });
};

export const DELETE: APIRoute = async ({ params, request, locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');

  const env = getEnv(locals);
  const result = await deleteBoardColumn(env.DB, user.id, params.id!);
  if (!result.ok) return apiError(result.status, result.code, result.message);
  return Response.json({ ok: true, id: result.id });
};
