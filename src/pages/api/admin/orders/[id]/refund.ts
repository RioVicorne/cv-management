// POST /api/admin/orders/:id/refund — admin hoàn tiền đơn đã paid (ADR-299):
// chuyển đơn sang 'refunded' + trừ lại credit đã cộng trong 1 transaction
// (refundOrder). Bắt buộc lý do (owner rule: admin adjustment phải ghi rõ lý
// do); chính sách KHÔNG âm số dư — user hết credit thì chặn trừ khi force
// (xử lý ngoại lệ có chủ đích). adminApiGuard + writeAdminAudit như confirm.

import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, parseJsonBody } from '@/lib/api';
import { ADMIN_SESSION_COOKIE } from '@/lib/auth/admin-session';
import { adminActor, adminApiGuard } from '@/lib/admin/api';
import { writeAdminAudit } from '@/lib/admin/audit';
import { refundOrder } from '@/lib/billing/orders';

const REASON_MIN = 3;
const REASON_MAX = 280;

export const POST: APIRoute = async ({ params, request, locals, cookies, url }) => {
  const env = getEnv(locals);
  const guard = await adminApiGuard(env, cookies.get(ADMIN_SESSION_COOKIE)?.value, request, url);
  if (guard) return guard;

  const parsed = await parseJsonBody<{ reason?: unknown; force?: unknown }>(request);
  if (!parsed.ok) return parsed.response;
  const reason = typeof parsed.body.reason === 'string' ? parsed.body.reason.trim() : '';
  const force = parsed.body.force === true;
  if (reason.length < REASON_MIN || reason.length > REASON_MAX) {
    return apiError(400, 'invalid_reason', `Lý do hoàn tiền bắt buộc (${REASON_MIN}–${REASON_MAX} ký tự) — ghi vào nhật ký quản trị.`);
  }

  const result = await refundOrder(env.DB, params.id ?? '', adminActor(env), reason, force);
  // F14 (ADR-216): dò/thử đơn không tồn tại cũng phải để vết
  if (!result.ok && result.code === 'not_found') {
    await writeAdminAudit(env.DB, {
      actor: adminActor(env),
      action: 'order_refund',
      result: 'error',
      reason: `Không tìm thấy đơn ${params.id ?? ''} (dò hoặc id sai)`,
    }).catch(() => {});
    return apiError(404, 'order_not_found', 'Không tìm thấy đơn.');
  }
  if (!result.ok && result.code === 'not_refundable') {
    return apiError(409, 'not_refundable', `Đơn đang ở trạng thái "${result.order.status}" — chỉ hoàn được đơn đã thanh toán (paid).`);
  }
  if (!result.ok && result.code === 'insufficient_credits') {
    return apiError(422, 'insufficient_credits', `Người mua chỉ còn ${result.available}/${result.order.credits} credit — không trừ đủ để hoàn. Dùng "trừ tối đa phần còn lại" nếu chủ động xử lý ngoại lệ.`);
  }

  const r = result; // ok
  // Audit best-effort theo thiết kế (audit.ts) — lỗi INSERT audit không được
  // 500 hóa route SAU khi credit đã trừ.
  await writeAdminAudit(env.DB, {
    actor: adminActor(env),
    action: 'order_refund',
    targetUserId: r.order.userId,
    result: 'ok',
    reason: `Đơn ${r.order.code} → refunded, trừ ${r.deducted}/${r.requested} credit. Lý do: ${reason}`,
  }).catch((err) => console.error('[admin] audit order_refund failed:', err));

  if (r.deductFailed) {
    console.error(`[admin] refund đơn ${r.order.code}: đơn đã refunded nhưng TRỪ CREDIT THẤT BẠI (số dư đổi giữa chừng) — cần xử lý lại.`);
  }

  return Response.json({
    status: r.order.status,
    deducted: r.deducted,
    requested: r.requested,
    deductFailed: r.deductFailed === true,
  });
};
