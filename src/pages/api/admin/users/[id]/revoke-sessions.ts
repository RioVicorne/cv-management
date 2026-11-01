// POST /api/admin/users/[id]/revoke-sessions (ADR-153): thu hồi TOÀN BỘ phiên
// đăng nhập của user (đăng xuất mọi thiết bị). Sessions chỉ lưu hash nên xóa
// dòng là phiên chết ngay. Guard backend cookie cvm_admin + same-origin;
// ghi audit log kèm số phiên đã thu hồi.

import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, parseJsonBody } from '@/lib/api';
import { ADMIN_SESSION_COOKIE } from '@/lib/auth/admin-session';
import { adminApiGuard, adminActor } from '@/lib/admin/api';
import { writeAdminAudit } from '@/lib/admin/audit';
import { getUserStatus, revokeUserSessions } from '@/lib/admin/users';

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

  const actor = adminActor(env);
  try {
    const revoked = await revokeUserSessions(env.DB, params.id);
    await writeAdminAudit(env.DB, {
      actor,
      action: 'user_revoke_sessions',
      targetUserId: params.id,
      result: 'ok',
      reason: reason ?? null,
      meta: { sessions: revoked },
    });
    return Response.json({ revoked });
  } catch (err) {
    console.error('[admin] revokeUserSessions failed:', err);
    await writeAdminAudit(env.DB, {
      actor,
      action: 'user_revoke_sessions',
      targetUserId: params.id,
      result: 'error',
      reason: reason ?? null,
    });
    return apiError(500, 'revoke_failed', 'Không thu hồi được phiên. Hãy thử lại.');
  }
};
