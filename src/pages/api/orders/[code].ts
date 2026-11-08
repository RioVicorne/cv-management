// GET /api/orders/:code — trạng thái đơn của chính user (ADR-198). requireUser
// + ownership (đơn của user khác → 404 như không tồn tại). Checkout island poll
// endpoint này ~4s để tự chuyển màn "đã thanh toán" khi SePay webhook về.
// GET không đụng SameOrigin (không nhạy CSRF — như api/applications).

import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { expireStaleOrders, getOrderForUser } from '@/lib/billing/orders';

export const GET: APIRoute = async ({ params, locals }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  const env = getEnv(locals);

  await expireStaleOrders(env.DB);
  const order = await getOrderForUser(env.DB, user.id, params.code ?? '');
  if (!order) return apiError(404, 'order_not_found', 'Không tìm thấy đơn này.');

  return Response.json({
    code: order.code,
    packId: order.packId,
    credits: order.credits,
    amountVnd: order.amountVnd,
    status: order.status,
    paidAt: order.paidAt,
    expiresAt: order.expiresAt,
  });
};
