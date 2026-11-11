// Dọn hàng loạt token MCP đã hết hạn của user (ADR-219) — hard delete mọi row
// expires_at <= now; token đã thu hồi (chưa hết hạn tự nhiên) KHÔNG thuộc đợt
// dọn này để giữ vết lịch sử, muốn xóa vĩnh viễn phải chọn tay từng hàng.

import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { allowUserAction } from '@/lib/auth/rate-limit';
import { getFeatureFlags } from '@/lib/flags';
import { deleteExpiredMcpTokens } from '@/lib/mcp/tokens';

export const POST: APIRoute = async ({ request, locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);
  if (!getFeatureFlags(env).mcpEnabled) return apiError(404, 'not_found');

  if (!(await allowUserAction(env.DB, 'mcp-token-cleanup', user.id, 10))) {
    return apiError(429, 'rate_limited', 'Đã dọn quá nhiều lần trong 15 phút — thử lại sau.');
  }

  const deleted = await deleteExpiredMcpTokens(env.DB, user.id);
  return Response.json({ ok: true, deleted });
};
