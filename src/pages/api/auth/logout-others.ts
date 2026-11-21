import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin } from '@/lib/api';
import { deleteOtherSessionsStmt, requireUser, SESSION_COOKIE } from '@/lib/auth/session';

// POST /api/auth/logout-others (ADR-293): xoá mọi phiên KHÁC, giữ phiên hiện tại.
// Thế chân năng lực "thu hồi mọi phiên khác" vốn chỉ có qua đổi mật khẩu (ADR-034)
// — không còn mật khẩu nên panel Phiên đăng nhập gọi endpoint này trực tiếp.
export const POST: APIRoute = async ({ cookies, locals, request, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);
  const stmt = await deleteOtherSessionsStmt(env.DB, user.id, cookies.get(SESSION_COOKIE)?.value);
  await stmt.run();
  return Response.json({ ok: true });
};
