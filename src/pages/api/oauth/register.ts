// Đăng ký client OAuth (DCR RFC 7591, ADR-089) — client MCP (connector
// ChatGPT/Claude, Gemini CLI…) tự đăng ký lấy client_id trước khi mở flow
// đăng nhập. Public client: KHÔNG phát client_secret — bảo mật dựa PKCE S256
// + redirect_uri exact-match. Rate limit theo IP vì chưa có danh tính user.
import type { APIRoute } from 'astro';
import { apiError, corsPreflight, parseJsonBody, withCors } from '@/lib/api';
import { allowAuthAttempt } from '@/lib/auth/rate-limit';
import { getEnv } from '@/lib/env';
import { getFeatureFlags } from '@/lib/flags';
import { createOAuthClient } from '@/lib/mcp/oauth-store';

const MAX_REDIRECT_URIS = 5;
const REGISTER_RATE_LIMIT = 20; // lần / 15 phút / IP (ADR-089)

/** redirect_uri chỉ nhận https (ngoại lệ dev: http trên localhost/127.0.0.1). */
function validateRedirectUri(value: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return 'URI không hợp lệ.';
  }
  if (parsed.username || parsed.password || parsed.hash) {
    return 'URI không được chứa thông tin đăng nhập hoặc fragment.';
  }
  const isLocalDev = parsed.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(parsed.hostname);
  if (parsed.protocol !== 'https:' && !isLocalDev) {
    return 'redirect_uri chỉ nhận https (hoặc http cho localhost khi phát triển).';
  }
  return null;
}

export const OPTIONS: APIRoute = () => corsPreflight();

const handlePost: APIRoute = async ({ request, locals }) => {
  const env = getEnv(locals);
  if (!getFeatureFlags(env).mcpEnabled) return apiError(404, 'not_found');
  if (!(await allowAuthAttempt(env.DB, 'oauth-register', request, REGISTER_RATE_LIMIT))) {
    return apiError(429, 'rate_limited', 'Quá nhiều đăng ký từ địa chỉ này — thử lại sau 15 phút.');
  }

  const parsed = await parseJsonBody<{ client_name?: unknown; redirect_uris?: unknown }>(request);
  if (!parsed.ok) return parsed.response;

  const name = typeof parsed.body.client_name === 'string' ? parsed.body.client_name.trim() : '';
  if (name.length > 100) {
    return apiError(400, 'invalid_client_metadata', 'client_name dài tối đa 100 ký tự.');
  }

  const uris = parsed.body.redirect_uris;
  if (!Array.isArray(uris) || uris.length < 1 || uris.length > MAX_REDIRECT_URIS) {
    return apiError(400, 'invalid_redirect_uri', `redirect_uris phải là danh sách 1–${MAX_REDIRECT_URIS} URI.`);
  }
  for (const uri of uris) {
    if (typeof uri !== 'string' || uri.length === 0) {
      return apiError(400, 'invalid_redirect_uri', 'redirect_uris chứa phần tử không phải chuỗi.');
    }
    const err = validateRedirectUri(uri);
    if (err) return apiError(400, 'invalid_redirect_uri', err);
  }

  const clientId = await createOAuthClient(env.DB, name || 'MCP client', uris as string[]);
  return Response.json(
    {
      client_id: clientId,
      client_id_issued_at: Math.floor(Date.now() / 1000),
      client_name: name || 'MCP client',
      redirect_uris: uris,
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    },
    { status: 201 }
  );
};

export const POST: APIRoute = async (ctx) => withCors(await handlePost(ctx));
