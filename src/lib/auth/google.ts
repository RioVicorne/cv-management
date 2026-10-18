// Google OAuth 2.0 (authorization code flow) — tự viết không dùng thư viện (ADR-008):
// arctic đã deprecated; flow đơn giản, chạy trực tiếp trên Workers bằng fetch + Web Crypto.
// id_token nhận trực tiếp từ token endpoint của Google qua HTTPS backchannel
// (confidential client) nên không cần verify chữ ký JWT — chỉ decode payload.

export interface GoogleProfile {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
  picture: string | null;
}

export const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
export const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';

export function buildAuthUrl(options: {
  clientId: string;
  redirectUri: string;
  state: string;
}): string {
  const params = new URLSearchParams({
    client_id: options.clientId,
    redirect_uri: options.redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state: options.state,
    prompt: 'select_account',
  });
  return `${GOOGLE_AUTH_ENDPOINT}?${params.toString()}`;
}

function decodeJwtPayload(idToken: string): Record<string, unknown> {
  const part = idToken.split('.')[1];
  if (!part) throw new Error('id_token không đúng định dạng JWT');
  const b64 = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=');
  const json = atob(b64);
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(json, (c) => c.charCodeAt(0))));
}

export async function exchangeCode(options: {
  clientId: string;
  clientSecret: string;
  code: string;
  redirectUri: string;
}): Promise<GoogleProfile> {
  const res = await fetch(GOOGLE_TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code: options.code,
      client_id: options.clientId,
      client_secret: options.clientSecret,
      redirect_uri: options.redirectUri,
      grant_type: 'authorization_code',
    }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Google token exchange thất bại (${res.status}): ${detail.slice(0, 200)}`);
  }
  const token = (await res.json()) as { id_token?: string };
  if (!token.id_token) throw new Error('Google trả về response không có id_token');
  const payload = decodeJwtPayload(token.id_token);
  const issuer = payload.iss;
  if (
    typeof payload.sub !== 'string' ||
    typeof payload.email !== 'string' ||
    payload.aud !== options.clientId ||
    (issuer !== 'accounts.google.com' && issuer !== 'https://accounts.google.com') ||
    typeof payload.exp !== 'number' || payload.exp * 1000 <= Date.now() ||
    payload.email_verified !== true
  ) {
    throw new Error('Google id_token không hợp lệ hoặc email chưa được xác minh');
  }
  return {
    sub: payload.sub,
    email: payload.email,
    emailVerified: true,
    name: typeof payload.name === 'string' ? payload.name : null,
    picture: typeof payload.picture === 'string' ? payload.picture : null,
  };
}
