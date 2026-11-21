// Xóa passkey quản trị (ADR-306) — YÊU CẦU session admin + same-origin. Cho phép xóa
// passkey cuối cùng: console vẫn vào được bằng OTP email (ADR-300 fallback).

import type { APIRoute } from 'astro';
import { apiError } from '@/lib/api';
import { getEnv } from '@/lib/env';
import { ADMIN_SESSION_COOKIE } from '@/lib/auth/admin-session';
import { adminApiGuard, adminActor } from '@/lib/admin/api';
import { deleteAdminPasskey } from '@/lib/auth/admin-passkey';
import { writeAdminAudit } from '@/lib/admin/audit';

export const DELETE: APIRoute = async ({ locals, request, url, params, cookies }) => {
  const env = getEnv(locals);
  const guard = await adminApiGuard(env, cookies.get(ADMIN_SESSION_COOKIE)?.value, request, url);
  if (guard) return guard;

  const id = String(params.id ?? '');
  if (!id || id.length > 512) return apiError(400, 'invalid_input', 'Passkey không hợp lệ.');
  const deleted = await deleteAdminPasskey(env.DB, id);
  if (!deleted) return apiError(404, 'not_found', 'Passkey không tồn tại.');
  await writeAdminAudit(env.DB, {
    actor: adminActor(env),
    action: 'admin_passkey_remove',
    result: 'ok',
    meta: { credential: id.slice(0, 24) },
  }).catch(() => {});
  return Response.json({ ok: true });
};
