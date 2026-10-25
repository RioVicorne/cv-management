// Approve/deny consent OAuth (ADR-089) — nhận form từ trang /mcp/connect,
// validate lại TOÀN BỘ tham số (không tin hidden field), phát authorization
// code (hash, TTL 60s, single-use) rồi 302 về redirect_uri đã đăng ký.
// assertSameOrigin chặn cross-site form đánh cắp consent; PKCE chặn code injection.
import type { APIRoute } from 'astro';
import { apiError, apiUnauthorized, assertSameOrigin } from '@/lib/api';
import { allowUserAction } from '@/lib/auth/rate-limit';
import { requireUser } from '@/lib/auth/session';
import { getEnv } from '@/lib/env';
import { getFeatureFlags } from '@/lib/flags';
import { createOAuthCode } from '@/lib/mcp/oauth-store';
import { validateAuthorizeParams, type AuthorizeRequestFields } from '@/lib/mcp/authorize-params';
import { READ_SCOPES, RUN_MATCH_SCOPE } from '@/lib/mcp/tokens';

const AUTHORIZE_RATE_LIMIT = 30; // lần / 15 phút / user (ADR-089)

async function readBody(request: Request): Promise<Record<string, string>> {
  const contentType = request.headers.get('content-type') ?? '';
  try {
    if (contentType.includes('application/json')) {
      return (await request.json()) as Record<string, string>;
    }
    const form = await request.formData();
    const out: Record<string, string> = {};
    for (const [key, value] of form.entries()) out[key] = typeof value === 'string' ? value : value.name;
    return out;
  } catch {
    return {};
  }
}

function redirectWith(uri: string, params: Record<string, string>): Response {
  const target = new URL(uri);
  for (const [key, value] of Object.entries(params)) target.searchParams.set(key, value);
  return Response.redirect(target.toString(), 302);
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
    const denyParams: Record<string, string> = { error: 'access_denied' };
    if (result.state) denyParams.state = result.state;
    return redirectWith(result.redirectUri, denyParams);
  }

  // Scope giữ đúng mô hình ADR-064: mặc định chỉ đọc; match:run chỉ khi user tick.
  const allowRunMatch = body.allow_run_match === 'on' || body.allow_run_match === 'true';
  const scopes = allowRunMatch ? [...READ_SCOPES, RUN_MATCH_SCOPE] : [...READ_SCOPES];

  const code = await createOAuthCode(env.DB, {
    clientId: result.client.id,
    userId: user.id,
    scopes,
    redirectUri: result.redirectUri,
    codeChallenge: result.codeChallenge,
  });
  const approveParams: Record<string, string> = { code };
  if (result.state) approveParams.state = result.state;
  return redirectWith(result.redirectUri, approveParams);
};
