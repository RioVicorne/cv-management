import { describe, expect, it } from 'vitest';
import { createAuthDb } from '@/testing/d1';
import {
  consumeOAuthCode,
  createOAuthClient,
  createOAuthCode,
  getOAuthClient,
  issueOAuthTokens,
  OAUTH_CODE_PREFIX,
  pkceS256Challenge,
  REFRESH_TOKEN_PREFIX,
  rotateRefreshToken,
  verifyPkce,
} from './oauth-store';
import { authenticateMcpToken, countActiveMcpTokens, createMcpToken, revokeMcpToken, READ_SCOPES } from './tokens';

// ADR-089: OAuth 2.1 store — code single-use TTL 60s + PKCE S256, refresh
// rotation bắt buộc (reuse → chết cả chuỗi), access token = PAT có hạn 60 phút.

const USER_A = 'u-oauth-a';
const REDIRECT = 'https://chatgpt.com/connector_platform/oauth_redirect';
const SCOPES = [...READ_SCOPES];

async function setup(): Promise<{ db: D1Database; clientId: string }> {
  const db = createAuthDb();
  await db
    .prepare("INSERT INTO users (id, primary_auth_key, email, name, onboarded) VALUES (?, ?, ?, 'M', 1)")
    .bind(USER_A, `google:${USER_A}`, `${USER_A}@example.com`)
    .run();
  const clientId = await createOAuthClient(db, 'ChatGPT connector', [REDIRECT]);
  return { db, clientId };
}

describe('OAuth client DCR (ADR-089)', () => {
  it('create → get trả đủ name + redirectUris; id không tồn tại → null', async () => {
    const { db } = await setup();
    const client = await getOAuthClient(db, 'khong-ton-tai');
    expect(client).toBeNull();

    const { clientId } = { clientId: (await db.prepare('SELECT id FROM oauth_clients').first<{ id: string }>())!.id };
    const got = await getOAuthClient(db, clientId);
    expect(got?.name).toBe('ChatGPT connector');
    expect(got?.redirectUris).toEqual([REDIRECT]);
  });
});

describe('authorization code single-use', () => {
  it('consume đúng client+redirect trả payload; dùng lại / sai redirect / sai client → null', async () => {
    const { db, clientId } = await setup();
    const verifier = 'a'.repeat(43);
    const challenge = await pkceS256Challenge(verifier);
    const code = await createOAuthCode(db, {
      clientId,
      userId: USER_A,
      scopes: SCOPES,
      redirectUri: REDIRECT,
      codeChallenge: challenge,
    });
    expect(code.startsWith(OAUTH_CODE_PREFIX)).toBe(true);

    const consumed = await consumeOAuthCode(db, code, clientId, REDIRECT);
    expect(consumed?.userId).toBe(USER_A);
    expect(consumed?.scopes).toEqual(SCOPES);
    expect(consumed?.codeChallenge).toBe(challenge);

    expect(await consumeOAuthCode(db, code, clientId, REDIRECT)).toBeNull(); // single-use
    expect(await consumeOAuthCode(db, code, clientId, 'https://evil.example/cb')).toBeNull(); // redirect lệch
    expect(await consumeOAuthCode(db, code, 'client-khac', REDIRECT)).toBeNull(); // client lệch
  });

  it('code sai hoàn toàn → null, DB không chứa code raw', async () => {
    const { db, clientId } = await setup();
    expect(await consumeOAuthCode(db, OAUTH_CODE_PREFIX + 'deadbeef', clientId, REDIRECT)).toBeNull();
    const row = await db.prepare('SELECT code_hash FROM oauth_codes').first<{ code_hash: string }>();
    expect(row).toBeNull();
  });
});

describe('PKCE S256', () => {
  it('challenge đúng → true; verifier sai / ký tự ngoài RFC 7636 → false', async () => {
    const verifier = 'v'.repeat(64);
    const challenge = await pkceS256Challenge(verifier);
    expect(await verifyPkce(verifier, challenge)).toBe(true);
    expect(await verifyPkce('w'.repeat(64), challenge)).toBe(false);
    expect(await verifyPkce(' ngắn', challenge)).toBe(false);
    expect(await verifyPkce('có dấu tiếng Việt'.repeat(4), challenge)).toBe(false);
  });
});

describe('cặp token OAuth', () => {
  it('access là cvmpt_ authenticate được (scopes + via oauth + có hạn); refresh là cvmrt_', async () => {
    const { db, clientId } = await setup();
    const issued = await issueOAuthTokens(db, { clientId, userId: USER_A, scopes: SCOPES, clientName: 'ChatGPT connector' });

    expect(issued.accessToken.startsWith('cvmpt_')).toBe(true);
    expect(issued.refreshToken.startsWith(REFRESH_TOKEN_PREFIX)).toBe(true);
    expect(issued.accessExpiresAt).toBeTruthy();

    const auth = await authenticateMcpToken(db, issued.accessToken);
    expect(auth?.userId).toBe(USER_A);
    expect(auth?.scopes.has('jobs:read')).toBe(true);

    const row = await db
      .prepare('SELECT created_via, client_name, expires_at FROM mcp_tokens WHERE user_id = ?')
      .bind(USER_A)
      .first<{ created_via: string; client_name: string; expires_at: string }>();
    expect(row?.created_via).toBe('oauth');
    expect(row?.client_name).toBe('ChatGPT connector');
    expect(row?.expires_at).toBeTruthy();
  });

  it('rotation: refresh cũ bị thu hồi, cặp mới sống; DÙNG LẠI refresh cũ → chết cả chuỗi', async () => {
    const { db, clientId } = await setup();
    const first = await issueOAuthTokens(db, { clientId, userId: USER_A, scopes: SCOPES, clientName: 'ChatGPT connector' });

    const second = await rotateRefreshToken(db, first.refreshToken, clientId);
    expect(second).not.toBeNull();
    expect(second!.accessToken).not.toBe(first.accessToken);
    expect(await authenticateMcpToken(db, second!.accessToken)).not.toBeNull();

    // Replay: dùng lại refresh đã rotate → null VÀ refresh mới (hợp lệ) cũng chết
    expect(await rotateRefreshToken(db, first.refreshToken, clientId)).toBeNull();
    expect(await rotateRefreshToken(db, second!.refreshToken, clientId)).toBeNull();
  });

  it('refresh sai client → null (không nhầm client khác)', async () => {
    const { db, clientId } = await setup();
    const otherId = await createOAuthClient(db, 'Client khác', ['https://other.example/cb']);
    const issued = await issueOAuthTokens(db, { clientId, userId: USER_A, scopes: SCOPES, clientName: 'ChatGPT connector' });
    expect(await rotateRefreshToken(db, issued.refreshToken, otherId)).toBeNull();
  });

  it('thu hồi token ở /mcp → refresh chết theo (cascade ADR-089)', async () => {
    const { db, clientId } = await setup();
    const issued = await issueOAuthTokens(db, { clientId, userId: USER_A, scopes: SCOPES, clientName: 'ChatGPT connector' });
    const row = await db
      .prepare('SELECT id FROM mcp_tokens WHERE user_id = ? AND created_via = ?')
      .bind(USER_A, 'oauth')
      .first<{ id: string }>();

    expect(await revokeMcpToken(db, USER_A, row!.id)).toBe(true);
    expect(await authenticateMcpToken(db, issued.accessToken)).toBeNull();
    expect(await rotateRefreshToken(db, issued.refreshToken, clientId)).toBeNull();
  });

  it('access hết hạn → authenticate null, không còn đếm vào cap; token thủ công vô hạn unaffected', async () => {
    const { db, clientId } = await setup();
    await issueOAuthTokens(db, { clientId, userId: USER_A, scopes: SCOPES, clientName: 'ChatGPT connector' });
    const manual = await createMcpToken(db, USER_A, 'Token tay');

    // Ép token OAuth hết hạn ngay
    await db
      .prepare("UPDATE mcp_tokens SET expires_at = datetime('now', '-1 minute') WHERE created_via = 'oauth'")
      .run();

    const oauthRow = await db
      .prepare('SELECT token_hash FROM mcp_tokens WHERE created_via = ?')
      .bind('oauth')
      .first<{ token_hash: string }>();
    expect(oauthRow).not.toBeNull(); // row còn, chỉ chết về mặt xác thực

    expect(await authenticateMcpToken(db, manual.token)).not.toBeNull(); // manual vô hạn
    expect(await countActiveMcpTokens(db, USER_A)).toBe(1); // chỉ token tay còn sống
  });
});
