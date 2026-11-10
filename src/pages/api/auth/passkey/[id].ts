import type { APIRoute } from 'astro';
import { apiError, apiUnauthorized, assertSameOrigin, parseJsonBody } from '@/lib/api';
import { getEnv } from '@/lib/env';
import { requireUser } from '@/lib/auth/session';
import { deletePasskey, userHasPasskey } from '@/lib/auth/passkey';
import { verifyStepUp } from '@/lib/auth/stepup';

// Xóa passkey (ADR-059) — WHERE user_id trong service bảo đảm chỉ xóa được passkey
// của chính mình. [id] là credential ID base64url.
// F03 (ADR-211, audit run-2): xóa passkey là thay đổi tập authenticator — phải
// step-up bằng một passkey còn lại, kẻ cầm session bị cắp không tự tháo được
// lớp bước-đôi rồi mint token MCP (gate mint điều kiện trên userHasPasskey).
export const DELETE: APIRoute = async ({ locals, request, url, params }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);
  const id = params.id;
  if (!id || id.length > 512) return apiError(400, 'invalid_input', 'Passkey không hợp lệ.');

  // Luôn có ít nhất passkey đang xóa → luôn yêu cầu step-up assertion.
  // Body rỗng/sai định dạng cũng coi là thiếu step-up (403), không phải 400.
  if (await userHasPasskey(env.DB, user.id)) {
    const parsed = await parseJsonBody<{ stepup?: unknown }>(request);
    const stepup = parsed.ok ? parsed.body.stepup : null;
    if (!(await verifyStepUp(env.DB, request, url, user.id, stepup))) {
      return apiError(403, 'passkey_required', 'Xóa passkey cần xác minh bằng một passkey còn lại.');
    }
  }

  const deleted = await deletePasskey(env.DB, user.id, id);
  if (!deleted) return apiError(404, 'not_found', 'Không tìm thấy passkey.');
  return Response.json({ ok: true });
};
