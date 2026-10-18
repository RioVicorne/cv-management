import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin, parseJsonBody } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { deleteWalletItem, updateWalletItem } from '@/lib/wallet';

// US-17 (ADR-041): sửa/xóa mục ví theo id. Ownership (WHERE user_id) nằm trong
// service — user khác không thấy sự tồn tại của mục (404 chung).
export const PATCH: APIRoute = async ({ params, request, locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);

  const parsedBody = await parseJsonBody<{ data?: unknown }>(request);
  if (!parsedBody.ok) return parsedBody.response;

  const result = await updateWalletItem(env.DB, user.id, params.id!, parsedBody.body.data);
  if (!result.ok) {
    return apiError(result.status, result.code, result.message, result.issues ? { issues: result.issues } : undefined);
  }
  return Response.json({ ok: true, id: result.id });
};

export const DELETE: APIRoute = async ({ params, request, locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);

  const result = await deleteWalletItem(env.DB, user.id, params.id!);
  if (!result.ok) {
    return apiError(result.status, result.code, result.message);
  }
  return Response.json({ ok: true, id: result.id });
};
