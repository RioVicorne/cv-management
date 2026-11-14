// POST /api/orders — tạo đơn mua gói việc (ADR-198). Session + SameOrigin như
// mọi route mutating (ADR-037). BILLING_ENABLED=false → 503 billing_disabled
// (giá chưa được owner duyệt — pricing.md giữ draft). Tận dụng đơn pending
// cùng gói (không đẻ đơn rác); đơn mới có mã memo 'VNH'+5 và TTL 5 phút (ADR-230).

import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin, parseJsonBody } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { billingEnabled, getPack } from '@/lib/billing/packs';
import { createOrder } from '@/lib/billing/orders';

export const POST: APIRoute = async ({ request, locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);

  if (!billingEnabled(env)) {
    return apiError(503, 'billing_disabled', 'Mua gói việc chưa mở — đang hoàn tất, quay lại sau nhé.');
  }

  const parsed = await parseJsonBody<{ packId?: unknown }>(request);
  if (!parsed.ok) return parsed.response;
  const packId = parsed.body.packId;
  if (typeof packId !== 'string') {
    return apiError(400, 'missing_packId', 'Cần packId (string).');
  }
  const pack = getPack(env, packId);
  if (!pack) return apiError(404, 'pack_not_found', 'Không tìm thấy gói việc này.');

  const result = await createOrder(env.DB, user.id, pack);
  if (!result.ok) {
    return apiError(429, 'too_many_pending', 'Bạn có quá nhiều đơn chưa thanh toán — hoàn tất hoặc đợi chúng tự hết hạn sau vài phút.');
  }

  return Response.json(
    {
      code: result.order.code,
      packId: result.order.packId,
      credits: result.order.credits,
      amountVnd: result.order.amountVnd,
      status: result.order.status,
      expiresAt: result.order.expiresAt,
      reused: result.reused,
      // ADR-229: /upgrade (ADR-235) là trang chọn gói — checkout tách trang riêng
      checkoutUrl: `/checkout/${result.order.code}`,
    },
    { status: result.reused ? 200 : 201 }
  );
};
