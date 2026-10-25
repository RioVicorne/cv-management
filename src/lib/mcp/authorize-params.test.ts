import { describe, expect, it } from 'vitest';
import { createAuthDb } from '@/testing/d1';
import { validateAuthorizeParams } from './authorize-params';
import { createOAuthClient, pkceS256Challenge } from './oauth-store';

// ADR-089: validate tham số authorize — client/redirect/challenge sai là UNSAFE
// (không bao giờ redirect về redirect_uri — chống open redirect); lỗi khác khi
// client+redirect đã hợp lệ thì redirect kèm error RFC 6749.

const REDIRECT = 'https://chatgpt.com/cb';

async function setup(): Promise<{ db: D1Database; clientId: string; challenge: string }> {
  const db = createAuthDb();
  const clientId = await createOAuthClient(db, 'ChatGPT connector', [REDIRECT]);
  return { db, clientId, challenge: await pkceS256Challenge('a'.repeat(43)) };
}

function fields(over: Record<string, string | undefined>) {
  return {
    response_type: 'code',
    client_id: 'x',
    redirect_uri: 'y',
    code_challenge: 'z',
    code_challenge_method: 'S256',
    ...over,
  };
}

describe('validateAuthorizeParams (ADR-089)', () => {
  it('đủ tham số hợp lệ → ok, trả client + redirect + challenge + state', async () => {
    const { db, clientId, challenge } = await setup();
    const result = await validateAuthorizeParams(db, fields({ client_id: clientId, redirect_uri: REDIRECT, code_challenge: challenge, state: 'st-123' }));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.client.name).toBe('ChatGPT connector');
      expect(result.redirectUri).toBe(REDIRECT);
      expect(result.codeChallenge).toBe(challenge);
      expect(result.state).toBe('st-123');
    }
  });

  it('UNKNOWN CLIENT / redirect_uri chưa đăng ký / thiếu tham số → UNSAFE (safeRedirectUri null)', async () => {
    const { db, clientId, challenge } = await setup();
    const unknown = await validateAuthorizeParams(db, fields({ client_id: 'khong-co', redirect_uri: REDIRECT, code_challenge: challenge }));
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.safeRedirectUri).toBeNull();

    const badRedirect = await validateAuthorizeParams(db, fields({ client_id: clientId, redirect_uri: 'https://evil.example/cb', code_challenge: challenge }));
    expect(badRedirect.ok).toBe(false);
    if (!badRedirect.ok) expect(badRedirect.safeRedirectUri).toBeNull();

    const missing = await validateAuthorizeParams(db, fields({ client_id: clientId, redirect_uri: REDIRECT, code_challenge: '' }));
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.safeRedirectUri).toBeNull();
  });

  it('response_type sai / method không phải S256 / challenge độ dài sai → lỗi có redirect an toàn', async () => {
    const { db, clientId, challenge } = await setup();
    const base = { client_id: clientId, redirect_uri: REDIRECT };

    const wrongType = await validateAuthorizeParams(db, fields({ ...base, code_challenge: challenge, response_type: 'token' }));
    expect(wrongType.ok).toBe(false);
    if (!wrongType.ok) {
      expect(wrongType.safeRedirectUri).toBe(REDIRECT);
      expect(wrongType.error).toBe('unsupported_response_type');
    }

    const plain = await validateAuthorizeParams(db, fields({ ...base, code_challenge: challenge, code_challenge_method: 'plain' }));
    expect(plain.ok).toBe(false);
    if (!plain.ok) expect(plain.error).toBe('invalid_request');

    const shortChallenge = await validateAuthorizeParams(db, fields({ ...base, code_challenge: 'ngan-qua' }));
    expect(shortChallenge.ok).toBe(false);
    if (!shortChallenge.ok) expect(shortChallenge.safeRedirectUri).toBe(REDIRECT);
  });
});
