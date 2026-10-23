// Thu hồi token MCP (ADR-061) — soft revoke, token chết ngay ở request kế tiếp.

import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { getFeatureFlags } from '@/lib/flags';
import { revokeMcpToken } from '@/lib/mcp/tokens';

export const DELETE: APIRoute = async ({ request, locals, url, params }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);
  if (!getFeatureFlags(env).mcpEnabled) return apiError(404, 'not_found');

  const id = params.id;
  if (!id) return apiError(400, 'invalid_id', 'Thiếu id token.');

  const ok = await revokeMcpToken(env.DB, user.id, id);
  if (!ok) return apiError(404, 'token_not_found', 'Không tìm thấy token (hoặc đã thu hồi trước đó).');
  return Response.json({ ok: true });
};
