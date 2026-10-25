// POST /api/oauth/token — token endpoint OAuth 2.1 (ADR-089).
//   grant_type=authorization_code: code + PKCE S256 + redirect_uri → access token
//     cvmpt_ TTL 60 phút + refresh token 30 ngày.
//   grant_type=refresh_token: rotation bắt buộc — dùng lại refresh cũ chết cả chuỗi.
// Công khai (client MCP gọi server-to-server, không session cookie → không cần
// same-origin); bảo mật nằm ở PKCE + code single-use + redirect exact-match.
import type { APIRoute } from 'astro';
import { apiError, corsPreflight, withCors } from '@/lib/api';
import { allowAuthAttempt } from '@/lib/auth/rate-limit';
import { getEnv } from '@/lib/env';
import { getFeatureFlags } from '@/lib/flags';
import { readFormOrJsonBody } from '@/lib/mcp/body';
import {
  ACCESS_TTL_MINUTES,
  consumeOAuthCode,
  getOAuthClient,
  issueOAuthTokens,
  rotateRefreshToken,
  verifyPkce,
} from '@/lib/mcp/oauth-store';

const TOKEN_RATE_LIMIT = 60; // lần / 15 phút / IP (ADR-089)

/** Lỗi RFC 6749 §5.2 — client OAuth đọc `error`, thêm description cho người debug. */
function oauthError(code: string, description: string, status = 400): Response {
  return Response.json({ error: code, error_description: description }, { status });
}

function tokenResponse(accessToken: string, refreshToken: string): Response {
  return Response.json({
    access_token: accessToken,
    token_type: 'Bearer',
    expires_in: ACCESS_TTL_MINUTES * 60,
    refresh_token: refreshToken,
  });
}

export const OPTIONS: APIRoute = () => corsPreflight();

const handlePost: APIRoute = async ({ request, locals }) => {
  const env = getEnv(locals);
  if (!getFeatureFlags(env).mcpEnabled) return apiError(404, 'not_found');
  if (!(await allowAuthAttempt(env.DB, 'oauth-token', request, TOKEN_RATE_LIMIT))) {
    return oauthError('rate_limited', 'Quá nhiều yêu cầu — thử lại sau 15 phút.', 429);
  }

  const body = await readFormOrJsonBody(request);
  const grantType = body.grant_type ?? '';

  if (grantType === 'authorization_code') {
    const clientId = body.client_id ?? '';
    const code = body.code ?? '';
    const redirectUri = body.redirect_uri ?? '';
    const verifier = body.code_verifier ?? '';
    if (!clientId || !code || !redirectUri || !verifier) {
      return oauthError('invalid_request', 'Thiếu grant_type/client_id/code/redirect_uri/code_verifier.');
    }
    const client = await getOAuthClient(env.DB, clientId);
    if (!client) return oauthError('invalid_client', 'Client chưa đăng ký.', 401);

    const consumed = await consumeOAuthCode(env.DB, code, clientId, redirectUri);
    if (!consumed) return oauthError('invalid_grant', 'Code không hợp lệ, hết hạn hoặc đã sử dụng.');
    // Code bị tiêu NGAY CẢ khi PKCE sai — bắt buộc client khởi động flow mới,
    // không cho dò verifier qua nhiều lần đổi.
    if (!(await verifyPkce(verifier, consumed.codeChallenge))) {
      return oauthError('invalid_grant', 'PKCE không khớp.');
    }

    const issued = await issueOAuthTokens(env.DB, {
      clientId,
      userId: consumed.userId,
      scopes: consumed.scopes,
      clientName: client.name,
    });
    return tokenResponse(issued.accessToken, issued.refreshToken);
  }

  if (grantType === 'refresh_token') {
    const clientId = body.client_id ?? '';
    const refreshToken = body.refresh_token ?? '';
    if (!clientId || !refreshToken) {
      return oauthError('invalid_request', 'Thiếu client_id/refresh_token.');
    }
    const issued = await rotateRefreshToken(env.DB, refreshToken, clientId);
    if (!issued) return oauthError('invalid_grant', 'Refresh token không hợp lệ, hết hạn hoặc đã bị thu hồi.');
    return tokenResponse(issued.accessToken, issued.refreshToken);
  }

  return oauthError('unsupported_grant_type', 'Chỉ hỗ trợ authorization_code và refresh_token.');
};

export const POST: APIRoute = async (ctx) => withCors(await handlePost(ctx));
