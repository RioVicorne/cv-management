import { describe, expect, it } from 'vitest';
import { createAuthDb, testEnv } from '@/testing/d1';
import { POST } from './register';
import { getOAuthClient } from '@/lib/mcp/oauth-store';

// ADR-089: DCR RFC 7591 — client MCP tự đăng ký; redirect_uri chỉ https
// (ngoại lệ localhost dev), không secret; rate limit IP 20/15p.

interface CallContext {
  body: unknown;
  env?: Record<string, unknown>;
  ip?: string;
}

async function call({ body, env, ip = '203.0.113.9' }: CallContext): Promise<Response> {
  const db = createAuthDb();
  const request = new Request('https://app.example.com/api/oauth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip },
    body: JSON.stringify(body),
  });
  const locals = { runtime: { env: testEnv({ DB: db, MCP_ENABLED: 'true', ...env }) } } as unknown as App.Locals;
  return POST({
    request,
    locals,
    url: new URL('https://app.example.com/api/oauth/register'),
  } as Parameters<typeof POST>[0]);
}

describe('DCR /api/oauth/register (ADR-089)', () => {
  it('đăng ký hợp lệ → 201 + client_id, lưu DB đủ name + redirect_uris', async () => {
    const res = await call({ body: { client_name: 'ChatGPT connector', redirect_uris: ['https://chatgpt.com/cb'] } });
    expect(res.status).toBe(201);
    const data = (await res.json()) as { client_id: string; client_name: string; token_endpoint_auth_method: string; redirect_uris: string[] };
    expect(data.client_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(data.client_name).toBe('ChatGPT connector');
    expect(data.token_endpoint_auth_method).toBe('none');
    expect(data.redirect_uris).toEqual(['https://chatgpt.com/cb']);
  });

  it('thiếu client_name → default "MCP client"; http localhost được chấp nhận', async () => {
    const res = await call({ body: { redirect_uris: ['http://localhost:3000/callback'] } });
    expect(res.status).toBe(201);
    const data = (await res.json()) as { client_name: string };
    expect(data.client_name).toBe('MCP client');
  });

  it('redirect http công khai / URI rác / có fragment / chứa user:pass → 400 invalid_redirect_uri', async () => {
    for (const bad of ['http://evil.example/cb', 'khong-phuri', 'https://x.example/cb#frag', 'https://user:pass@x.example/cb']) {
      const res = await call({ body: { redirect_uris: [bad] } });
      expect(res.status).toBe(400);
      const data = (await res.json()) as { error: string };
      expect(data.error).toBe('invalid_redirect_uri');
    }
  });

  it('redirect_uris rỗng / không phải mảng / quá 5 URI → 400', async () => {
    for (const bad of [[], 'khong-phai-mang', Array(6).fill('https://x.example/cb')]) {
      const res = await call({ body: { redirect_uris: bad } });
      expect(res.status).toBe(400);
    }
  });

  it('flag MCP_ENABLED tắt → 404', async () => {
    const res = await call({ body: { redirect_uris: ['https://x.example/cb'] }, env: { MCP_ENABLED: 'false' } });
    expect(res.status).toBe(404);
  });

  it('rate limit: IP thứ 21 trong 15 phút → 429', async () => {
    const db = createAuthDb();
    const locals = { runtime: { env: testEnv({ DB: db, MCP_ENABLED: 'true' }) } } as unknown as App.Locals;
    const ctx = {
      locals,
      url: new URL('https://app.example.com/api/oauth/register'),
    } as Parameters<typeof POST>[0];
    let last: Response | null = null;
    for (let i = 0; i < 21; i++) {
      last = await POST({
        ...ctx,
        request: new Request('https://app.example.com/api/oauth/register', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'cf-connecting-ip': '198.51.100.7' },
          body: JSON.stringify({ redirect_uris: ['https://x.example/cb'] }),
        }),
      });
    }
    expect(last!.status).toBe(429);
  });
});
