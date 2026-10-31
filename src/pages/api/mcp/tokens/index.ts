// API quản lý token MCP (ADR-064) — sau flag MCP_ENABLED (ADR-053 mục 8).
// GET  : danh sách token của user (không bao giờ trả token raw).
// POST : tạo token mặc định chỉ đọc — token raw hiển thị ĐÚNG 1 lần trong response.
// Giới hạn: tối đa 10 token đang active + rate limit tạo 10 lần/15 phút.

import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin, parseJsonBody } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { allowUserAction } from '@/lib/auth/rate-limit';
import { userHasPasskey } from '@/lib/auth/passkey';
import { verifyStepUp } from '@/lib/auth/stepup';
import { getFeatureFlags } from '@/lib/flags';
import { countActiveMcpTokens, createMcpToken, listMcpTokens, READ_SCOPES, RUN_MATCH_SCOPE, WALLET_WRITE_SCOPE } from '@/lib/mcp/tokens';

const MAX_ACTIVE_TOKENS = 10;

export const GET: APIRoute = async ({ locals }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  const env = getEnv(locals);
  if (!getFeatureFlags(env).mcpEnabled) return apiError(404, 'not_found');

  const tokens = await listMcpTokens(env.DB, user.id);
  // ADR-097: UI cần biết có phải xác thực passkey trước khi tạo token hay không
  const passkeyRequired = await userHasPasskey(env.DB, user.id);
  return Response.json({ tokens, passkeyRequired });
};

export const POST: APIRoute = async ({ request, locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);
  if (!getFeatureFlags(env).mcpEnabled) return apiError(404, 'not_found');

  if (!(await allowUserAction(env.DB, 'mcp-token-create', user.id, 10))) {
    return apiError(429, 'rate_limited', 'Đã tạo quá nhiều token trong 15 phút — thử lại sau.');
  }

  const parsed = await parseJsonBody<{ name?: unknown; allowRunMatch?: unknown; allowWalletWrite?: unknown; passkey?: unknown }>(request);
  if (!parsed.ok) return parsed.response;
  const name = typeof parsed.body.name === 'string' ? parsed.body.name.trim() : '';
  if (name.length < 1 || name.length > 60) {
    return apiError(400, 'invalid_name', 'Tên token dài 1–60 ký tự.');
  }
  const allowRunMatch = parsed.body.allowRunMatch === true;
  const allowWalletWrite = parsed.body.allowWalletWrite === true;

  // ADR-097: user có passkey → bắt buộc xác thực presence trước khi cấp token
  if (await userHasPasskey(env.DB, user.id)) {
    if (!(await verifyStepUp(env.DB, request, url, user.id, parsed.body.passkey))) {
      return apiError(403, 'passkey_required', 'Xác nhận bằng passkey để tạo token.');
    }
  }

  if ((await countActiveMcpTokens(env.DB, user.id)) >= MAX_ACTIVE_TOKENS) {
    return apiError(400, 'too_many_tokens', `Đang có ${MAX_ACTIVE_TOKENS} token active — thu hồi bớt trước khi tạo mới.`);
  }

  // ADR-064/099: mặc định chỉ đọc; scope ghi (match:run, wallet:write) chỉ khi user chủ động tick
  const scopes = [
    ...READ_SCOPES,
    ...(allowWalletWrite ? [WALLET_WRITE_SCOPE] : []),
    ...(allowRunMatch ? [RUN_MATCH_SCOPE] : []),
  ];
  const { id, token } = await createMcpToken(env.DB, user.id, name, scopes);
  return Response.json(
    {
      id,
      name,
      scopes,
      token, // raw — chỉ trả ĐÚNG lần này
    },
    { status: 201 }
  );
};
