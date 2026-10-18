import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildAuthUrl, exchangeCode, GOOGLE_TOKEN_ENDPOINT } from './google';

// Test HTTP boundary của Google token exchange (mock fetch) — không gọi mạng thật.

function jwtIdToken(payload: Record<string, unknown>): string {
  // btoa không nhận đa byte — đi qua TextEncoder để giữ được tên tiếng Việt trong payload
  const encode = (obj: unknown): string =>
    btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(obj))))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
  return `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode(payload)}.signature`;
}

const BASE_PAYLOAD = {
  sub: '1234567890',
  email: 'a@example.com',
  aud: 'client-id',
  iss: 'https://accounts.google.com',
  exp: Math.floor(Date.now() / 1000) + 3600,
  email_verified: true,
  name: 'Nguyễn Văn A',
  picture: 'https://avatar.example.com/a.png',
};

const OPTIONS = {
  clientId: 'client-id',
  clientSecret: 'client-secret',
  code: 'auth-code',
  redirectUri: 'https://app.example.com/api/auth/callback',
};

function tokenEndpointResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('buildAuthUrl', () => {
  it('sinh URL consent Google đúng tham số', () => {
    const url = new URL(
      buildAuthUrl({
        clientId: 'my-client-id',
        redirectUri: 'https://staging.example.com/api/auth/callback',
        state: 'abc.def',
      })
    );
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(url.searchParams.get('client_id')).toBe('my-client-id');
    expect(url.searchParams.get('redirect_uri')).toBe('https://staging.example.com/api/auth/callback');
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('scope')).toBe('openid email profile');
    expect(url.searchParams.get('state')).toBe('abc.def');
  });
});

describe('exchangeCode (Google token endpoint)', () => {
  it('happy path: trả profile từ id_token, gửi đúng code/client credentials', async () => {
    const fetchMock = vi.fn().mockResolvedValue(tokenEndpointResponse({ id_token: jwtIdToken(BASE_PAYLOAD) }));
    vi.stubGlobal('fetch', fetchMock);

    const profile = await exchangeCode(OPTIONS);

    expect(profile).toMatchObject({
      sub: '1234567890',
      email: 'a@example.com',
      emailVerified: true,
      name: 'Nguyễn Văn A',
    });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(GOOGLE_TOKEN_ENDPOINT);
    const body = new URLSearchParams(String(init.body));
    expect(body.get('code')).toBe('auth-code');
    expect(body.get('client_secret')).toBe('client-secret');
    expect(body.get('grant_type')).toBe('authorization_code');
  });

  it('token endpoint lỗi 4xx/5xx → throw kèm status', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(tokenEndpointResponse({ error: 'bad_grant' }, 400)));
    await expect(exchangeCode(OPTIONS)).rejects.toThrow(/400/);
  });

  it('response không có id_token → throw', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(tokenEndpointResponse({ access_token: 'x' })));
    await expect(exchangeCode(OPTIONS)).rejects.toThrow(/id_token/);
  });

  it('aud không khớp client_id → từ chối', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(tokenEndpointResponse({ id_token: jwtIdToken({ ...BASE_PAYLOAD, aud: 'other-client' }) }))
    );
    await expect(exchangeCode(OPTIONS)).rejects.toThrow(/không hợp lệ/);
  });

  it('email chưa xác minh → từ chối', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(tokenEndpointResponse({ id_token: jwtIdToken({ ...BASE_PAYLOAD, email_verified: false }) }))
    );
    await expect(exchangeCode(OPTIONS)).rejects.toThrow(/không hợp lệ/);
  });

  it('token hết hạn → từ chối', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        tokenEndpointResponse({ id_token: jwtIdToken({ ...BASE_PAYLOAD, exp: Math.floor(Date.now() / 1000) - 10 }) })
      )
    );
    await expect(exchangeCode(OPTIONS)).rejects.toThrow(/không hợp lệ/);
  });
});
