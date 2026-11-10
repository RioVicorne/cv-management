import { describe, expect, it } from 'vitest';
import { createAuthDb, testEnv } from '@/testing/d1';
import { POST as postTokens, GET as getTokens } from '@/pages/api/mcp/tokens/index';
import { GET as getOptions } from '@/pages/api/mcp/tokens/passkey-options';
import { POST as postAuthorize } from '@/pages/api/oauth/authorize';
import { createOAuthClient, pkceS256Challenge } from '@/lib/mcp/oauth-store';

// ADR-097: step-up passkey khi sinh token MCP — user CÓ passkey thì PAT tay và
// OAuth approve đều phải kèm assertion WebAuthn; user KHÔNG có passkey đi như cũ.
// Assertion giả verify fail vì public key giả → các test nhánh tấn công đúng kỳ vọng 403.

const CHALLENGE = await pkceS256Challenge('a'.repeat(43));
const REDIRECT = 'https://chatgpt.com/cb';

function locals(db: D1Database, userId: string): App.Locals {
  return {
    runtime: { env: testEnv({ DB: db, MCP_ENABLED: 'true' }) },
    user: { id: userId, email: 'a@example.com', name: 'A', avatarUrl: null, onboarded: true },
  } as unknown as App.Locals;
}

async function setupUser(db: D1Database, userId: string): Promise<void> {
  await db
    .prepare("INSERT INTO users (id, primary_auth_key, email, name, onboarded) VALUES (?, ?, ?, 'A', 1)")
    .bind(userId, `google:${userId}`, `${userId}@example.com`)
    .run();
}

async function seedPasskey(db: D1Database, userId: string): Promise<void> {
  await db
    .prepare(
      `INSERT INTO passkey_credentials (id, user_id, public_key, counter, device_type, backed_up)
       VALUES ('pk-test', ?, 'AAAA', 0, 'singleDevice', 0)`
    )
    .bind(userId)
    .run();
}

function jsonRequest(url: string, body: unknown, method = 'POST', extraHeaders: Record<string, string> = {}): Request {
  return new Request(url, {
    method,
    headers: { 'content-type': 'application/json', origin: new URL(url).origin, ...extraHeaders },
    body: method === 'GET' ? undefined : JSON.stringify(body),
  });
}

describe('step-up passkey khi tạo token PAT (ADR-097)', () => {
  it('user KHÔNG có passkey → tạo token như cũ, GET trả passkeyRequired false', async () => {
    const db = createAuthDb();
    await setupUser(db, 'u-nopk');
    const url = 'https://app.example.com/api/mcp/tokens';

    const created = await postTokens({
      request: jsonRequest(url, { name: 'Token thường' }),
      locals: locals(db, 'u-nopk'),
      url: new URL(url),
    } as Parameters<typeof postTokens>[0]);
    expect(created.status).toBe(201);

    const list = await getTokens({ locals: locals(db, 'u-nopk') } as Parameters<typeof getTokens>[0]);
    const body = (await list.json()) as { passkeyRequired: boolean };
    expect(body.passkeyRequired).toBe(false);
  });

  it('user CÓ passkey: thiếu assertion hoặc assertion rác → 403 passkey_required', async () => {
    const db = createAuthDb();
    await setupUser(db, 'u-pk');
    await seedPasskey(db, 'u-pk');
    const url = 'https://app.example.com/api/mcp/tokens';

    for (const payload of [{ name: 'X' }, { name: 'X', passkey: { id: 'pk-test', rác: true } }]) {
      const res = await postTokens({
        request: jsonRequest(url, payload),
        locals: locals(db, 'u-pk'),
        url: new URL(url),
      } as Parameters<typeof postTokens>[0]);
      expect(res.status).toBe(403);
      expect(((await res.json()) as { error: string }).error).toBe('passkey_required');
    }

    const list = await getTokens({ locals: locals(db, 'u-pk') } as Parameters<typeof getTokens>[0]);
    expect(((await list.json()) as { passkeyRequired: boolean }).passkeyRequired).toBe(true);
  });

  it('options: user có passkey → 200 có challenge + allowCredentials; không có → 404 no_passkey', async () => {
    const db = createAuthDb();
    await setupUser(db, 'u-pk2');
    await setupUser(db, 'u-nopk2');
    await seedPasskey(db, 'u-pk2');
    const url = 'https://app.example.com/api/mcp/tokens/passkey-options';

    const okRes = await getOptions({ locals: locals(db, 'u-pk2'), url: new URL(url) } as Parameters<typeof getOptions>[0]);
    expect(okRes.status).toBe(200);
    const options = (await okRes.json()) as { challenge: string; allowCredentials: { id: string }[] };
    expect(options.challenge.length).toBeGreaterThan(10);
    expect(options.allowCredentials.map((c) => c.id)).toEqual(['pk-test']);

    const noPk = await getOptions({ locals: locals(db, 'u-nopk2'), url: new URL(url) } as Parameters<typeof getOptions>[0]);
    expect(noPk.status).toBe(404);
    expect(((await noPk.json()) as { error: string }).error).toBe('no_passkey');
  });
});

describe('step-up passkey khi OAuth approve (ADR-097)', () => {
  it('user có passkey approve thiếu assertion → 403; deny thì không cần passkey', async () => {
    const db = createAuthDb();
    await setupUser(db, 'u-oauth-pk');
    await seedPasskey(db, 'u-oauth-pk');
    const clientId = await createOAuthClient(db, 'ChatGPT connector', [REDIRECT]);
    const url = 'https://app.example.com/api/oauth/authorize';

    const approve = await postAuthorize({
      request: jsonRequest(url, {
        action: 'approve', response_type: 'code', client_id: clientId, redirect_uri: REDIRECT,
        code_challenge: CHALLENGE, code_challenge_method: 'S256', state: 's',
      }),
      locals: locals(db, 'u-oauth-pk'),
      url: new URL(url),
    } as Parameters<typeof postAuthorize>[0]);
    expect(approve.status).toBe(403);
    expect(((await approve.json()) as { error: string }).error).toBe('passkey_required');

    const deny = await postAuthorize({
      request: jsonRequest(url, {
        action: 'deny', response_type: 'code', client_id: clientId, redirect_uri: REDIRECT,
        code_challenge: CHALLENGE, code_challenge_method: 'S256', state: 's',
      }),
      locals: locals(db, 'u-oauth-pk'),
      url: new URL(url),
    } as Parameters<typeof postAuthorize>[0]);
    expect(deny.status).toBe(302);
    expect((deny.headers.get('location') ?? '')).toContain('error=access_denied');
  });
});

// F03 (ADR-211): đổi tập passkey phải step-up — kẻ cầm session bị cắp không thể
// xóa passkey (tháo gate mint) hay thêm passkey của mình rồi dùng nó để step-up.
import { DELETE as deletePasskeyRoute } from '@/pages/api/auth/passkey/[id]';

describe('step-up passkey khi xóa passkey (ADR-211 / F03)', () => {
  it('user CÓ passkey: DELETE thiếu assertion hoặc assertion rác → 403 passkey_required, passkey còn nguyên', async () => {
    const db = createAuthDb();
    await setupUser(db, 'u-pk');
    await seedPasskey(db, 'u-pk');
    const url = 'https://app.example.com/api/auth/passkey/pk-test';

    for (const body of [undefined, { stepup: { id: 'pk-test', rác: true } }]) {
      const req = body
        ? jsonRequest(url, body, 'DELETE')
        : new Request(url, { method: 'DELETE', headers: { origin: new URL(url).origin } });
      const res = await deletePasskeyRoute({
        request: req,
        locals: locals(db, 'u-pk'),
        url: new URL(url),
        params: { id: 'pk-test' },
      } as unknown as Parameters<typeof deletePasskeyRoute>[0]);
      expect(res.status).toBe(403);
      expect(((await res.json()) as { error: string }).error).toBe('passkey_required');
    }

    const left = await db.prepare('SELECT COUNT(*) AS n FROM passkey_credentials').first<{ n: number }>();
    expect(left?.n).toBe(1);
  });

  it('assertion đúng user nhưng sai khóa công khai (passkey người khác) → vẫn 403', async () => {
    const db = createAuthDb();
    await setupUser(db, 'u-pk');
    await seedPasskey(db, 'u-pk'); // public_key giả 'AAAA' → verify fail
    const url = 'https://app.example.com/api/auth/passkey/pk-test';
    const res = await deletePasskeyRoute({
      request: jsonRequest(url, { stepup: { id: 'pk-test', response: { clientDataJSON: 'e30', authenticatorData: 'AZk', signature: 'AA', userHandle: null } } }, 'DELETE'),
      locals: locals(db, 'u-pk'),
      url: new URL(url),
      params: { id: 'pk-test' },
    } as unknown as Parameters<typeof deletePasskeyRoute>[0]);
    expect(res.status).toBe(403);
  });
});
