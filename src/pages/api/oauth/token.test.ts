import { describe, expect, it } from 'vitest';
import { createAuthDb, testEnv } from '@/testing/d1';
import { POST, OPTIONS } from './token';
import { createOAuthClient, createOAuthCode, pkceS256Challenge } from '@/lib/mcp/oauth-store';
import { authenticateMcpToken } from '@/lib/mcp/tokens';

// ADR-089: token endpoint — code+PKCE đổi cặp token, refresh rotation bắt buộc.
// Đầy đủ kịch bản sai: code dùng lại, PKCE lệch (code vẫn bị tiêu), redirect_uri
// lệch, client lạ, grant lạ, rate limit.

const REDIRECT = 'https://chatgpt.com/cb';
const VERIFIER = 'b'.repeat(64);
const CHALLENGE = await pkceS256Challenge(VERIFIER);
const USER_ID = 'u-token';

interface TokenCall {
  body: Record<string, string>;
  ip?: string;
  flagOff?: boolean;
}

async function call({ body, ip = '203.0.113.9', flagOff }: TokenCall): Promise<Response> {
  const request = new Request('https://app.example.com/api/oauth/token', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip },
    body: JSON.stringify(body),
  });
  const locals = { runtime: { env: testEnv({ DB: dbShared, MCP_ENABLED: flagOff ? 'false' : 'true' }) } };
  return POST({ request, locals, url: new URL('https://app.example.com/api/oauth/token') } as Parameters<typeof POST>[0]);
}

// db dùng chung trong file: mỗi it tự seed lại qua setup() (dbShared + seed)
let dbShared: D1Database;

async function setup(): Promise<{ clientId: string; code: string }> {
  dbShared = createAuthDb();
  await dbShared
    .prepare("INSERT INTO users (id, primary_auth_key, email, name, onboarded) VALUES (?, ?, ?, 'T', 1)")
    .bind(USER_ID, `google:${USER_ID}`, `${USER_ID}@example.com`)
    .run();
  const clientId = await createOAuthClient(dbShared, 'ChatGPT connector', [REDIRECT]);
  const code = await createOAuthCode(dbShared, {
    clientId,
    userId: USER_ID,
    scopes: ['jobs:read', 'matches:read', 'profile:read'],
    redirectUri: REDIRECT,
    codeChallenge: CHALLENGE,
  });
  return { clientId, code };
}

function codeBody(clientId: string, code: string, extra: Record<string, string> = {}): Record<string, string> {
  return {
    grant_type: 'authorization_code',
    client_id: clientId,
    code,
    redirect_uri: REDIRECT,
    code_verifier: VERIFIER,
    ...extra,
  };
}

describe('POST /api/oauth/token (ADR-089)', () => {
  it('code đúng + PKCE đúng → 200 cặp token; access dùng được ở worker MCP', async () => {
    const { clientId, code } = await setup();
    const res = await call({ body: codeBody(clientId, code) });
    expect(res.status).toBe(200);
    const data = (await res.json()) as { access_token: string; token_type: string; expires_in: number; refresh_token: string };
    expect(data.token_type).toBe('Bearer');
    expect(data.expires_in).toBe(3600);
    expect(data.access_token.startsWith('cvmpt_')).toBe(true);
    expect(data.refresh_token.startsWith('cvmrt_')).toBe(true);
    expect(await authenticateMcpToken(dbShared, data.access_token)).not.toBeNull();
  });

  it('PKCE sai → invalid_grant VÀ code đã bị tiêu (đổi đúng ngay sau cũng fail)', async () => {
    const { clientId, code } = await setup();
    const wrong = await call({ body: codeBody(clientId, code, { code_verifier: 'c'.repeat(64) }) });
    expect(wrong.status).toBe(400);
    expect(((await wrong.json()) as { error: string }).error).toBe('invalid_grant');

    const retry = await call({ body: codeBody(clientId, code) });
    expect(((await retry.json()) as { error: string }).error).toBe('invalid_grant');
  });

  it('redirect_uri lệch / code dùng lại sau thành công / client lạ → invalid_grant|invalid_client', async () => {
    const { clientId, code } = await setup();
    const wrongRedirect = await call({ body: codeBody(clientId, code, { redirect_uri: 'https://other.example/cb' }) });
    expect(((await wrongRedirect.json()) as { error: string }).error).toBe('invalid_grant');

    // tiêu code bằng flow đúng rồi thử dùng lại
    await call({ body: codeBody(clientId, code) });
    const reuse = await call({ body: codeBody(clientId, code) });
    expect(((await reuse.json()) as { error: string }).error).toBe('invalid_grant');

    const unknownClient = await call({ body: codeBody('client-khac', code) });
    expect(unknownClient.status).toBe(401);
    expect(((await unknownClient.json()) as { error: string }).error).toBe('invalid_client');
  });

  it('refresh grant: rotate được; dùng lại refresh cũ → invalid_grant và refresh mới cũng chết', async () => {
    const { clientId, code } = await setup();
    const first = (await (await call({ body: codeBody(clientId, code) })).json()) as { refresh_token: string };

    const rotate = await call({ body: { grant_type: 'refresh_token', client_id: clientId, refresh_token: first.refresh_token } });
    expect(rotate.status).toBe(200);
    const second = (await rotate.json()) as { access_token: string; refresh_token: string };
    expect(second.refresh_token).not.toBe(first.refresh_token);

    const replay = await call({ body: { grant_type: 'refresh_token', client_id: clientId, refresh_token: first.refresh_token } });
    expect(((await replay.json()) as { error: string }).error).toBe('invalid_grant');

    const dead = await call({ body: { grant_type: 'refresh_token', client_id: clientId, refresh_token: second.refresh_token } });
    expect(((await dead.json()) as { error: string }).error).toBe('invalid_grant');
  });

  it('grant lạ → unsupported_grant_type; thiếu tham số → invalid_request; flag tắt → 404', async () => {
    const { clientId, code } = await setup();
    const weird = await call({ body: { grant_type: 'password', client_id: clientId, code } });
    expect(((await weird.json()) as { error: string }).error).toBe('unsupported_grant_type');

    const missing = await call({ body: { grant_type: 'authorization_code', client_id: clientId } });
    expect(((await missing.json()) as { error: string }).error).toBe('invalid_request');

    const off = await call({ body: codeBody(clientId, code), flagOff: true });
    expect(off.status).toBe(404);
  });

  it('rate limit: IP thứ 61 trong 15 phút → 429', async () => {
    const { clientId, code } = await setup();
    let last: Response | null = null;
    for (let i = 0; i < 61; i++) {
      last = await call({ body: codeBody(clientId, code), ip: '198.51.100.77' });
    }
    expect(last!.status).toBe(429);
  });

  it('CORS (ADR-089): OPTIONS preflight → 204; mọi POST response kèm Allow-Origin (client browser claude.ai/Inspector đổi token trực tiếp)', async () => {
    const pre = await OPTIONS({
      request: new Request('https://app.example.com/api/oauth/token', { method: 'OPTIONS' }),
      locals: {} as unknown as App.Locals,
      url: new URL('https://app.example.com/api/oauth/token'),
    } as Parameters<typeof OPTIONS>[0]);
    expect(pre.status).toBe(204);
    expect(pre.headers.get('access-control-allow-origin')).toBe('*');
    expect(pre.headers.get('access-control-allow-headers')).toContain('content-type');

    const bad = await call({ body: { grant_type: 'rác' } });
    expect(bad.headers.get('access-control-allow-origin')).toBe('*');
  });
});
