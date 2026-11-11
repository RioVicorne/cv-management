// Thu hồi token MCP (ADR-064) — soft revoke, token chết ngay ở request kế tiếp.
// ADR-219: ?purge=1 → xóa hẳn row, chỉ dành cho token ĐÃ CHẾT (hết hạn/thu hồi).

import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { getFeatureFlags } from '@/lib/flags';
import { deleteMcpToken, revokeMcpToken } from '@/lib/mcp/tokens';

export const DELETE: APIRoute = async ({ request, locals, url, params }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);
  if (!getFeatureFlags(env).mcpEnabled) return apiError(404, 'not_found');

  const id = params.id;
  if (!id) return apiError(400, 'invalid_id', 'Thiếu id token.');

  if (url.searchParams.get('purge') === '1') {
    const ok = await deleteMcpToken(env.DB, user.id, id);
    if (!ok) return apiError(409, 'token_still_active', 'Token còn hiệu lực — thu hồi trước khi xóa hẳn.');
    return Response.json({ ok: true });
  }

  const ok = await revokeMcpToken(env.DB, user.id, id);
  if (!ok) return apiError(404, 'token_not_found', 'Không tìm thấy token (hoặc đã thu hồi trước đó).');
  return Response.json({ ok: true });
};
