// Approve/deny consent OAuth (ADR-089) — nhận form từ trang /mcp/connect,
// validate lại TOÀN BỘ tham số (không tin hidden field), phát authorization
// code (hash, TTL 60s, single-use) rồi 302 về redirect_uri đã đăng ký.
// assertSameOrigin chặn cross-site form đánh cắp consent; PKCE chặn code injection.
// ADR-097: user có passkey thì approve phải kèm assertion step-up (session cookie
// bị cắp không tự kết nối được AI vào tài khoản).
import type { APIRoute } from 'astro';
import { apiError, apiUnauthorized, assertSameOrigin } from '@/lib/api';
import { allowUserAction } from '@/lib/auth/rate-limit';
import { requireUser } from '@/lib/auth/session';
import { userHasPasskey } from '@/lib/auth/passkey';
import { verifyStepUp } from '@/lib/auth/stepup';
import { getEnv } from '@/lib/env';
import { getFeatureFlags } from '@/lib/flags';
import { createOAuthCode } from '@/lib/mcp/oauth-store';
import { validateAuthorizeParams, type AuthorizeRequestFields } from '@/lib/mcp/authorize-params';
import { READ_SCOPES, RUN_MATCH_SCOPE, WALLET_WRITE_SCOPE } from '@/lib/mcp/tokens';

// 120/15p/user: mỗi lần bấm Đồng ý/Từ chối trong popup connector tính 1 lần;
// 30 kiểu cũ quá chặt khi debug kết nối thật (client AI còn tự retry) — ADR-089.
const AUTHORIZE_RATE_LIMIT = 120;

/** Form-encoded → chuỗi; JSON → giữ nguyên giá trị (assertion passkey là object). */
async function readBody(request: Request): Promise<Record<string, unknown>> {
  const contentType = request.headers.get('content-type') ?? '';
  try {
    if (contentType.includes('application/json')) {
      const raw = (await request.json()) as Record<string, unknown>;
      return raw && typeof raw === 'object' ? raw : {};
    }
    const form = await request.formData();
    const out: Record<string, unknown> = {};
    for (const [key, value] of form.entries()) out[key] = typeof value === 'string' ? value : value.name;
    return out;
  } catch {
    return {};
  }
}

function redirectParams(uri: string, params: Record<string, string>): string {
  const target = new URL(uri);
  for (const [key, value] of Object.entries(params)) target.searchParams.set(key, value);
  return target.toString();
}

/** Client island (fetch) không đọc được Location của 302 → trả JSON khi Accept JSON. */
function redirectResponse(request: Request, target: string): Response {
  if ((request.headers.get('accept') ?? '').includes('application/json')) {
    return Response.json({ redirect: target });
  }
  return Response.redirect(target, 302);
}

export const POST: APIRoute = async ({ request, locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);
  if (!getFeatureFlags(env).mcpEnabled) return apiError(404, 'not_found');
  if (!(await allowUserAction(env.DB, 'oauth-authorize', user.id, AUTHORIZE_RATE_LIMIT))) {
    return apiError(429, 'rate_limited', 'Quá nhiều yêu cầu kết nối — thử lại sau 15 phút.');
  }

  const body = await readBody(request);
  const result = await validateAuthorizeParams(env.DB, body as AuthorizeRequestFields);
  if (!result.ok) {
    return apiError(400, 'invalid_request', 'Yêu cầu kết nối không hợp lệ — mở lại từ ứng dụng AI của bạn.');
  }

  if (body.action !== 'approve') {
    const denyParams: Record<string, string> = { error: 'access_denied', iss: url.origin };
    if (result.state) denyParams.state = result.state;
    return redirectResponse(request, redirectParams(result.redirectUri, denyParams));
  }

  // ADR-097: cấp token qua consent cũng là cấp credential — có passkey thì phải
  // chứng minh presence, không khác tạo token tay.
  if (await userHasPasskey(env.DB, user.id)) {
    if (!(await verifyStepUp(env.DB, request, url, user.id, body.passkey))) {
      return apiError(403, 'passkey_required', 'Xác nhận bằng passkey để kết nối.');
    }
  }

  // Scope giữ đúng mô hình ADR-064/099: mặc định chỉ đọc; scope ghi chỉ khi user tick.
  const allowRunMatch = body.allow_run_match === 'on' || body.allow_run_match === 'true';
  const allowWalletWrite = body.allow_wallet_write === 'on' || body.allow_wallet_write === 'true';
  const scopes = [
    ...READ_SCOPES,
    ...(allowWalletWrite ? [WALLET_WRITE_SCOPE] : []),
    ...(allowRunMatch ? [RUN_MATCH_SCOPE] : []),
  ];

  const code = await createOAuthCode(env.DB, {
    clientId: result.client.id,
    userId: user.id,
    scopes,
    redirectUri: result.redirectUri,
    codeChallenge: result.codeChallenge,
  });
  // iss (RFC 9207): client OAuth strict (connector OpenAI/Anthropic/xAI) kiểm tra
  // issuer trong authorization response — thiếu là từ chối ÂM THẦM, không đổi token.
  const approveParams: Record<string, string> = { code, iss: url.origin };
  if (result.state) approveParams.state = result.state;
  return redirectResponse(request, redirectParams(result.redirectUri, approveParams));
};
