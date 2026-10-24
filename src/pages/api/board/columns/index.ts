import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin, parseJsonBody } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { createBoardColumn, reorderBoardColumns } from '@/lib/applications';
import { createBoardColumnSchema, reorderBoardColumnsSchema } from '@/lib/schemas/application';

// ADR-080: cột kanban tự định nghĩa (kiểu Trello). POST = thêm cột,
// PUT = sắp xếp lại toàn bộ cột sau khi kéo header.
export const POST: APIRoute = async ({ request, locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');

  const parsedBody = await parseJsonBody<unknown>(request);
  if (!parsedBody.ok) return parsedBody.response;
  const input = createBoardColumnSchema.safeParse(parsedBody.body);
  if (!input.success) {
    return apiError(400, 'invalid_body', input.error.issues[0]?.message ?? 'Tên cột không hợp lệ.');
  }

  const env = getEnv(locals);
  const result = await createBoardColumn(env.DB, user.id, input.data.label);
  if (!result.ok) return apiError(result.status, result.code, result.message);
  return Response.json({ ok: true, id: result.id });
};

export const PUT: APIRoute = async ({ request, locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');

  const parsedBody = await parseJsonBody<unknown>(request);
  if (!parsedBody.ok) return parsedBody.response;
  const input = reorderBoardColumnsSchema.safeParse(parsedBody.body);
  if (!input.success) {
    return apiError(400, 'invalid_body', 'Danh sách sắp xếp cột không hợp lệ.');
  }

  const env = getEnv(locals);
  const result = await reorderBoardColumns(env.DB, user.id, input.data.order);
  if (!result.ok) return apiError(result.status, result.code, result.message);
  return Response.json({ ok: true });
};
