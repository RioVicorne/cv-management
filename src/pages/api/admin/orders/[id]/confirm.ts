// POST /api/admin/orders/:id/confirm — admin duyệt tay đơn pending/mismatch
// (ADR-198): tiền đã về nhưng lệch điều kiện đối soát tự động (sai số tiền /
// nội dung không trích được mã). adminApiGuard + writeAdminAudit như lock user.

import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError } from '@/lib/api';
import { ADMIN_SESSION_COOKIE } from '@/lib/auth/admin-session';
import { adminActor, adminApiGuard } from '@/lib/admin/api';
import { writeAdminAudit } from '@/lib/admin/audit';
import { manualConfirm } from '@/lib/billing/orders';

export const POST: APIRoute = async ({ params, request, locals, cookies, url }) => {
  const env = getEnv(locals);
  const guard = await adminApiGuard(env, cookies.get(ADMIN_SESSION_COOKIE)?.value, request, url);
  if (guard) return guard;

  const result = await manualConfirm(env.DB, params.id ?? '', adminActor(env));
  // F14 (ADR-216, audit run-2): dò/thử đơn không tồn tại cũng phải để vết —
  // trước đây 404 trả về trước audit nên probe không dấu vết
  if (!result) {
    await writeAdminAudit(env.DB, {
      actor: adminActor(env),
      action: 'order_confirm',
      result: 'error',
      reason: `Không tìm thấy đơn ${params.id ?? ''} (dò hoặc id sai)`,
    }).catch(() => {});
    return apiError(404, 'order_not_found', 'Không tìm thấy đơn.');
  }

  // F14: audit là best-effort theo thiết kế (audit.ts) — lỗi INSERT audit không
  // được 500 hóa route SAU khi tiền/credits đã cộng (trước đây thiếu .catch)
  await writeAdminAudit(env.DB, {
    actor: adminActor(env),
    action: 'order_confirm',
    targetUserId: result.order.userId,
    result: 'ok',
    reason: `Đơn ${result.order.code} → ${result.order.status}${result.credited ? ` (+${result.order.credits} việc)` : ' (đã xử lý trước đó, không cộng)'}`,
  }).catch((err) => console.error('[admin] audit order_confirm failed:', err));

  return Response.json({ status: result.order.status, credited: result.credited });
};
