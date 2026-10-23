import { describe, expect, it } from 'vitest';
import { createAuthDb } from '@/testing/d1';
import {
  authenticateMcpToken,
  countActiveMcpTokens,
  createMcpToken,
  listMcpTokens,
  MCP_TOKEN_PREFIX,
  newMcpToken,
  revokeMcpToken,
  READ_SCOPES,
  RUN_MATCH_SCOPE,
} from './tokens';

// ADR-061: PAT kiểu GitHub — D1 chỉ lưu SHA-256 hash (pattern ADR-036), raw chỉ
// hiện 1 lần; scope tách bậc, mặc định chỉ đọc; thu hồi là chết ngay.

const USER_A = 'u-mcp-a';
const USER_B = 'u-mcp-b';

async function setup(): Promise<D1Database> {
  const db = createAuthDb();
  for (const id of [USER_A, USER_B]) {
    await db
      .prepare("INSERT INTO users (id, primary_auth_key, email, name, onboarded) VALUES (?, ?, ?, 'M', 1)")
      .bind(id, `google:${id}`, `${id}@example.com`)
      .run();
  }
  return db;
}

describe('token MCP (ADR-061)', () => {
  it('token raw có prefix, chứa đủ entropy, khác nhau mỗi lần', () => {
    const t1 = newMcpToken();
    const t2 = newMcpToken();
    expect(t1.startsWith(MCP_TOKEN_PREFIX)).toBe(true);
    expect(t1.length).toBeGreaterThan(60);
    expect(t1).not.toBe(t2);
  });

  it('create → authenticate khớp userId + scopes; DB KHÔNG chứa token raw', async () => {
    const db = await setup();
    const { token } = await createMcpToken(db, USER_A, 'Claude laptop', [...READ_SCOPES, RUN_MATCH_SCOPE]);

    const auth = await authenticateMcpToken(db, token);
    expect(auth?.userId).toBe(USER_A);
    expect(auth?.scopes.has('jobs:read')).toBe(true);
    expect(auth?.scopes.has(RUN_MATCH_SCOPE)).toBe(true);

    const row = await db
      .prepare('SELECT token_hash FROM mcp_tokens WHERE user_id = ?')
      .bind(USER_A)
      .first<{ token_hash: string }>();
    expect(row?.token_hash).not.toContain(token);
  });

  it('authenticate cập nhật last_used_at, sai token/null → null', async () => {
    const db = await setup();
    const { token } = await createMcpToken(db, USER_A, 't');
    await authenticateMcpToken(db, token);
    const row = await db.prepare('SELECT last_used_at FROM mcp_tokens WHERE user_id = ?').bind(USER_A).first<{ last_used_at: string }>();
    expect(row?.last_used_at).toBeTruthy();

    expect(await authenticateMcpToken(db, null)).toBeNull();
    expect(await authenticateMcpToken(db, 'cvmpt_khong-ton-tai')).toBeNull();
    expect(await authenticateMcpToken(db, 'khong-prefix-gi-het')).toBeNull();
  });

  it('thu hồi: token chết ngay, thu hồi lần hai trả false, user khác không thu hồi được', async () => {
    const db = await setup();
    const { id, token } = await createMcpToken(db, USER_A, 't');

    expect(await revokeMcpToken(db, USER_B, id)).toBe(false); // không phải của B
    expect(await revokeMcpToken(db, USER_A, id)).toBe(true);
    expect(await authenticateMcpToken(db, token)).toBeNull();
    expect(await revokeMcpToken(db, USER_A, id)).toBe(false); // đã thu hồi
  });

  it('list trả đủ metadata + countActive bỏ qua token đã thu hồi', async () => {
    const db = await setup();
    await createMcpToken(db, USER_A, 'giữ');
    const { id } = await createMcpToken(db, USER_A, 'chết');
    await revokeMcpToken(db, USER_A, id);
    await createMcpToken(db, USER_B, 'của người khác');

    const list = await listMcpTokens(db, USER_A);
    expect(list).toHaveLength(2);
    expect(list.map((t) => t.name).sort()).toEqual(['chết', 'giữ']);
    expect(list.find((t) => t.name === 'giữ')?.scopes).toEqual([...READ_SCOPES]);
    expect(list.find((t) => t.name === 'chết')?.revokedAt).toBeTruthy();

    expect(await countActiveMcpTokens(db, USER_A)).toBe(1);
    expect(await countActiveMcpTokens(db, USER_B)).toBe(1);
  });
});
