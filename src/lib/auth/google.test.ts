import { describe, expect, it } from 'vitest';
import { buildAuthUrl, exchangeCode } from './google';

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

describe('exchangeCode', () => {
  it('ném lỗi rõ ràng khi Google trả lỗi', async () => {
    await expect(
      exchangeCode({
        clientId: 'bad',
        clientSecret: 'bad',
        code: 'bad',
        redirectUri: 'http://localhost/api/auth/callback',
      })
    ).rejects.toThrow(/Google token exchange thất bại/);
  });
});
