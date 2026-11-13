// POST /api/orders/:code/cancel (ADR-232) — user hủy đơn CHỈ khi còn pending,
// đúng user của đơn. Mutating route: session + assertSameOrigin (ADR-037).

import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { cancelPendingOrder, getOrderForUser } from '@/lib/billing/orders';

export const POST: APIRoute = async ({ params, request, locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);

  const code = (params.code ?? '').trim().toUpperCase();
  if (!code) return apiError(400, 'missing_code', 'Thiếu mã đơn.');

  const cancelled = await cancelPendingOrder(env.DB, user.id, code);
  if (cancelled) {
    return Response.json({ status: 'cancelled' }, { status: 200 });
  }
  // Không hủy được: hoặc đơn không tồn tại / của user khác, hoặc đã rời
  // pending (paid/expired/mismatch/cancelled) — trả trạng thái thật.
  const order = await getOrderForUser(env.DB, user.id, code);
  if (!order) return apiError(404, 'order_not_found', 'Không tìm thấy đơn này.');
  return Response.json(
    { status: order.status, message: 'Đơn không còn chờ thanh toán nên không hủy được.' },
    { status: 409 },
  );
};
