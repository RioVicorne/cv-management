import type { APIRoute } from 'astro';
import { apiError, apiUnauthorized, assertSameOrigin } from '@/lib/api';
import { getEnv } from '@/lib/env';
import { requireUser } from '@/lib/auth/session';
import { deletePasskey } from '@/lib/auth/passkey';

// Xóa passkey (ADR-059) — WHERE user_id trong service bảo đảm chỉ xóa được passkey
// của chính mình. [id] là credential ID base64url.
export const DELETE: APIRoute = async ({ locals, request, url, params }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const id = params.id;
  if (!id || id.length > 512) return apiError(400, 'invalid_input', 'Passkey không hợp lệ.');

  const deleted = await deletePasskey(getEnv(locals).DB, user.id, id);
  if (!deleted) return apiError(404, 'not_found', 'Không tìm thấy passkey.');
  return Response.json({ ok: true });
};
