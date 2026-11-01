// POST /api/admin/users/[id]/lock (ADR-153): khóa tài khoản — mọi phiên hiện có
// chết ngay (getSessionUser chỉ nhận user active), đăng nhập lại + PAT MCP bị
// chặn. Guard backend cookie cvm_admin + same-origin; ghi audit log cả ok/error.

import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, parseJsonBody } from '@/lib/api';
import { ADMIN_SESSION_COOKIE } from '@/lib/auth/admin-session';
import { adminApiGuard, adminActor } from '@/lib/admin/api';
import { writeAdminAudit } from '@/lib/admin/audit';
import { getUserStatus, lockUser } from '@/lib/admin/users';

export const POST: APIRoute = async ({ params, request, url, cookies, locals }) => {
  const env = getEnv(locals);
  const guard = await adminApiGuard(env, cookies.get(ADMIN_SESSION_COOKIE)?.value, request, url);
  if (guard) return guard;
  if (!params.id) return apiError(400, 'invalid_input', 'Thiếu id tài khoản.');

  const parsed = await parseJsonBody<{ reason?: unknown }>(request);
  if (!parsed.ok) return parsed.response;
  const reason = typeof parsed.body.reason === 'string' ? parsed.body.reason : undefined;

  const status = await getUserStatus(env.DB, params.id);
  if (status === null) return apiError(404, 'user_not_found', 'Tài khoản không tồn tại.');
  if (status === 'locked') return Response.json({ changed: false, status: 'locked' });

  const actor = adminActor(env);
  try {
    const changed = await lockUser(env.DB, params.id);
    await writeAdminAudit(env.DB, {
      actor,
      action: 'user_lock',
      targetUserId: params.id,
      result: 'ok',
      reason: reason ?? null,
    });
    return Response.json({ changed, status: 'locked' });
  } catch (err) {
    console.error('[admin] lockUser failed:', err);
    await writeAdminAudit(env.DB, {
      actor,
      action: 'user_lock',
      targetUserId: params.id,
      result: 'error',
      reason: reason ?? null,
    });
    return apiError(500, 'lock_failed', 'Không khóa được tài khoản. Hãy thử lại.');
  }
};
