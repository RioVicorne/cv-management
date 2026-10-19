import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin, parseJsonBody } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { deleteWalletItem, moveWalletItem, updateWalletItem } from '@/lib/wallet';

// US-17 (ADR-041): sửa/xóa mục ví theo id. Ownership (WHERE user_id) nằm trong
// service — user khác không thấy sự tồn tại của mục (404 chung).
// PATCH nhận MỘT trong hai body: { data } (sửa nội dung) hoặc { move: 'up'|'down' }
// (đổi thứ tự trong kind — thứ tự chiếu thẳng vào projection và CV tailor).
export const PATCH: APIRoute = async ({ params, request, locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);

  const parsedBody = await parseJsonBody<{ data?: unknown; move?: unknown }>(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;

  if (body.move !== undefined) {
    if (body.data !== undefined) {
      return apiError(400, 'invalid_body', 'Body chỉ chứa `move` HOẶC `data`, không cả hai.');
    }
    if (body.move !== 'up' && body.move !== 'down') {
      return apiError(400, 'invalid_move', "move phải là 'up' hoặc 'down'.");
    }
    const result = await moveWalletItem(env.DB, user.id, params.id!, body.move);
    if (!result.ok) return apiError(result.status, result.code, result.message);
    return Response.json({ ok: true, id: result.id });
  }

  const result = await updateWalletItem(env.DB, user.id, params.id!, body.data);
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
