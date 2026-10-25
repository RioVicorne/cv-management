// Validate tham số authorization endpoint /mcp/connect (ADR-089) — dùng chung
// cho trang consent (GET) và API approve (POST) để hai đầu không lệch nhau.
// Quan trọng: client_id/redirect_uri/code_challenge sai → UNSAFE (tuyệt đối
// không redirect về redirect_uri — chống open redirect); các lỗi khác khi
// client+redirect đã hợp lệ → cho phép redirect kèm error chuẩn RFC 6749.

import { getOAuthClient, type OAuthClientInfo } from './oauth-store';

export interface AuthorizeRequestFields {
  response_type?: string;
  client_id?: string;
  redirect_uri?: string;
  code_challenge?: string;
  code_challenge_method?: string;
  state?: string;
}

export type AuthorizeValidation =
  | { ok: true; client: OAuthClientInfo; redirectUri: string; codeChallenge: string; state: string }
  | { ok: false; safeRedirectUri: string | null; error: string; description: string };

/** challenge PKCE S256: 43–128 ký tự base64url (RFC 7636 section 4.2). */
function isValidCodeChallenge(challenge: string): boolean {
  return /^[A-Za-z0-9\-_]{43,128}$/.test(challenge);
}

export async function validateAuthorizeParams(
  db: D1Database,
  fields: AuthorizeRequestFields
): Promise<AuthorizeValidation> {
  const clientId = (fields.client_id ?? '').trim();
  const redirectUri = (fields.redirect_uri ?? '').trim();
  const challenge = (fields.code_challenge ?? '').trim();

  // Lớp UNSAFE — không redirect về phía nào ngoài trang lỗi của mình.
  if (!clientId || !redirectUri || !challenge) {
    return { ok: false, safeRedirectUri: null, error: 'invalid_request', description: 'Thiếu tham số bắt buộc.' };
  }
  const client = await getOAuthClient(db, clientId);
  if (!client) {
    return { ok: false, safeRedirectUri: null, error: 'invalid_request', description: 'Ứng dụng chưa được đăng ký.' };
  }
  if (!client.redirectUris.includes(redirectUri)) {
    return { ok: false, safeRedirectUri: null, error: 'invalid_request', description: 'redirect_uri chưa đăng ký.' };
  }

  // Từ đây client + redirect đã tin được — lỗi còn lại trả qua redirect.
  if (fields.response_type !== 'code') {
    return { ok: false, safeRedirectUri: redirectUri, error: 'unsupported_response_type', description: 'Chỉ hỗ trợ response_type=code.' };
  }
  if (fields.code_challenge_method !== 'S256') {
    return { ok: false, safeRedirectUri: redirectUri, error: 'invalid_request', description: 'Chỉ hỗ trợ code_challenge_method=S256.' };
  }
  if (!isValidCodeChallenge(challenge)) {
    return { ok: false, safeRedirectUri: redirectUri, error: 'invalid_request', description: 'code_challenge không hợp lệ.' };
  }

  return { ok: true, client, redirectUri, codeChallenge: challenge, state: fields.state ?? '' };
}
