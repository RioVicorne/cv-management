import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { deleteWalletTailoredCv } from '@/lib/wallet';

// DELETE /api/wallet/cv/:id — xóa 1 CV tối ưu khỏi ví (ADR-341).
// Route riêng theo convention đặt tên (AGENTS.md: /api/cv/* là bảng profiles —
// tailored_cvs đi dưới /api/wallet/*). Job/lộ trình/ứng tuyển giữ nguyên.
export const DELETE: APIRoute = async ({ params, request, locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');

  const env = getEnv(locals);
  const id = (params.id ?? '').trim();
  if (!id) return apiError(400, 'invalid_request', 'Thiếu mã CV.');

  const deleted = await deleteWalletTailoredCv(env.DB, user.id, id);
  if (!deleted) return apiError(404, 'not_found', 'Không tìm thấy CV tối ưu.');

  return Response.json({ ok: true });
};
