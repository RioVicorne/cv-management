import { describe, expect, it } from 'vitest';
import { createAuthDb, testEnv } from '@/testing/d1';
import { POST } from './authorize';
import { consumeOAuthCode, createOAuthClient, pkceS256Challenge } from '@/lib/mcp/oauth-store';
import { READ_SCOPES, RUN_MATCH_SCOPE } from '@/lib/mcp/tokens';

// ADR-089: approve/deny consent — validate lại mọi tham số từ form (không tin
// hidden field), approve phát code (verify bằng consumeOAuthCode), deny trả
// error=access_denied; same-origin + session + rate limit per-user.

const REDIRECT = 'https://chatgpt.com/cb';
const VERIFIER = 'a'.repeat(43);
const CHALLENGE = await pkceS256Challenge(VERIFIER);
const USER = { id: 'u-authz', email: 'a@example.com', name: 'A', avatarUrl: null, onboarded: true };

interface PostOptions {
  user?: object | null;
  origin?: string;
  flagOff?: boolean;
}

async function setupDb(): Promise<{ db: D1Database; clientId: string }> {
  const db = createAuthDb();
  await db
    .prepare("INSERT INTO users (id, primary_auth_key, email, name, onboarded) VALUES (?, ?, ?, 'A', 1)")
    .bind(USER.id, `google:${USER.id}`, USER.email)
    .run();
  const clientId = await createOAuthClient(db, 'ChatGPT connector', [REDIRECT]);
  return { db, clientId };
}

async function post(db: D1Database, body: Record<string, string>, opts: PostOptions = {}): Promise<Response> {
  const request = new Request('https://app.example.com/api/oauth/authorize', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', origin: opts.origin ?? 'https://app.example.com' },
    body: new URLSearchParams(body).toString(),
  });
  const locals = {
    runtime: { env: testEnv({ DB: db, MCP_ENABLED: opts.flagOff ? 'false' : 'true' }) },
    user: (opts.user === undefined ? USER : opts.user) ?? undefined,
  };
  return POST({
    request,
    locals,
    url: new URL('https://app.example.com/api/oauth/authorize'),
  } as Parameters<typeof POST>[0]) as Promise<Response>;
}

function fields(clientId: string, action: string, extra: Record<string, string> = {}): Record<string, string> {
  return {
    action,
    response_type: 'code',
    client_id: clientId,
    redirect_uri: REDIRECT,
    code_challenge: CHALLENGE,
    code_challenge_method: 'S256',
    state: 'st-abc',
    ...extra,
  };
}

function locationParams(res: Response): URLSearchParams {
  return new URL(res.headers.get('location') ?? '', 'https://x.example').searchParams;
}

describe('POST /api/oauth/authorize (ADR-089)', () => {
  it('approve → 302 redirect_uri kèm code + state; code tiêu được, scope mặc định chỉ đọc', async () => {
    const { db, clientId } = await setupDb();
    const res = await post(db, fields(clientId, 'approve'));
    expect(res.status).toBe(302);
    const params = locationParams(res);
    const code = params.get('code') ?? '';
    expect(code.startsWith('cvmoc_')).toBe(true);
    expect(params.get('state')).toBe('st-abc');

    const consumed = await consumeOAuthCode(db, code, clientId, REDIRECT);
    expect(consumed?.userId).toBe(USER.id);
    expect(consumed?.scopes).toEqual([...READ_SCOPES]);
  });

  it('approve + tick allow_run_match → code mang thêm match:run', async () => {
    const { db, clientId } = await setupDb();
    const res = await post(db, fields(clientId, 'approve', { allow_run_match: 'on' }));
    const code = locationParams(res).get('code') ?? '';
    const consumed = await consumeOAuthCode(db, code, clientId, REDIRECT);
    expect(consumed?.scopes).toEqual([...READ_SCOPES, RUN_MATCH_SCOPE]);
  });

  it('deny (và action lạ) → 302 error=access_denied + state, KHÔNG có code', async () => {
    const { db, clientId } = await setupDb();
    for (const action of ['deny', 'gi-do']) {
      const res = await post(db, fields(clientId, action));
      expect(res.status).toBe(302);
      const params = locationParams(res);
      expect(params.get('error')).toBe('access_denied');
      expect(params.get('state')).toBe('st-abc');
      expect(params.get('code')).toBeNull();
    }
  });

  it('form bị sửa redirect_uri không đăng ký → 400, không redirect (chống open redirect)', async () => {
    const { db, clientId } = await setupDb();
    const res = await post(db, fields(clientId, 'approve', { redirect_uri: 'https://evil.example/cb' }));
    expect(res.status).toBe(400);
    expect(res.headers.get('location')).toBeNull();
  });

  it('thiếu session → 401; sai origin → 403; flag tắt → 404', async () => {
    const { db, clientId } = await setupDb();
    expect((await post(db, fields(clientId, 'approve'), { user: null })).status).toBe(401);
    expect((await post(db, fields(clientId, 'approve'), { origin: 'https://evil.example' })).status).toBe(403);
    expect((await post(db, fields(clientId, 'approve'), { flagOff: true })).status).toBe(404);
  });

  it('rate limit: lần thứ 121 trong 15 phút của cùng user → 429', async () => {
    const { db, clientId } = await setupDb();
    let last: Response | null = null;
    for (let i = 0; i < 121; i++) {
      last = await post(db, fields(clientId, 'deny'));
    }
    expect(last!.status).toBe(429);
  });
});
