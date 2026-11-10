import { describe, expect, it } from 'vitest';
import { createAuthDb } from '@/testing/d1';
import { createMcpToken, READ_SCOPES, WALLET_WRITE_SCOPE } from './tokens';
import { handleMcpRequest } from './server';
import type { McpEnv } from './tools';

// ADR-099: add_wallet_item (scope wallet:write) chỉ THÊM mục ví qua đúng
// saveWalletItem của service layer — merge basic_info, dedupe skill, rate limit
// mcp-wallet-write 30/15p; get_wallet (profile:read) trả ví kèm id từng mục.

const USER = 'u-mcp-wallet';

interface ToolResult {
  isError?: boolean;
  content: { text: string }[];
}

async function setup(scopes: readonly string[] = [...READ_SCOPES, WALLET_WRITE_SCOPE]): Promise<{
  env: McpEnv;
  token: string;
  db: D1Database;
}> {
  const db = createAuthDb();
  await db
    .prepare("INSERT INTO users (id, primary_auth_key, email, name, onboarded) VALUES (?, 'google:x', 'wallet@example.com', 'W', 0)")
    .bind(USER)
    .run();
  const { token } = await createMcpToken(db, USER, 'test', scopes);
  return { env: { DB: db, MCP_ENABLED: 'true' }, token, db };
}

async function callTool(env: McpEnv, token: string, name: string, args: Record<string, unknown> = {}): Promise<ToolResult> {
  const res = await handleMcpRequest(
    env,
    new Request('https://mcp.example.com/', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    })
  );
  const body = (await res.json()) as { result: ToolResult };
  return body.result;
}

/** Payload thành công của tool = JSON nằm trong text content. */
function payload(result: ToolResult): Record<string, unknown> {
  expect(result.isError).toBeFalsy();
  return JSON.parse(result.content[0].text) as Record<string, unknown>;
}

function errorPayload(result: ToolResult): { error: string; message: string } {
  expect(result.isError).toBe(true);
  return JSON.parse(result.content[0].text) as { error: string; message: string };
}

async function getWalletData(env: McpEnv, token: string): Promise<Record<string, unknown>> {
  return payload(await callTool(env, token, 'get_wallet')) as Record<string, unknown>;
}

describe('MCP wallet tools (ADR-099)', () => {
  it('get_wallet trả ví rỗng cho user mới — không lỗi', async () => {
    const { env, token } = await setup();
    const wallet = await getWalletData(env, token);
    expect(wallet.basicInfo).toBeNull();
    expect(wallet.skills).toEqual([]);
  });

  it('add_wallet_item thêm basic_info và GỘP trường — lần sau không mất trường lần trước', async () => {
    const { env, token, db } = await setup();
    const first = payload(await callTool(env, token, 'add_wallet_item', {
      kind: 'basic_info',
      data: { fullName: 'Tran Rio', phone: '0900123456' },
    }));
    expect(first.existed).toBe(false);

    const second = payload(await callTool(env, token, 'add_wallet_item', {
      kind: 'basic_info',
      data: { location: 'Ho Chi Minh City' },
    }));
    expect(second.id).toBe(first.id);
    expect(second.existed).toBe(true);

    const wallet = await getWalletData(env, token);
    const basic = wallet.basicInfo as { data: Record<string, unknown> };
    expect(basic.data.fullName).toBe('Tran Rio');
    // F07 (ADR-214): contact (phone/location/…) không trả qua get_wallet nữa —
    // đối chiếu qua DB; response phải SẠCH contact
    expect(basic.data.phone).toBeUndefined();
    expect(basic.data.location).toBeUndefined();
    const row = await db.prepare("SELECT data_json FROM wallet_items WHERE user_id = ? AND kind = 'basic_info'").bind(USER).first<{ data_json: string }>();
    expect(JSON.parse(row!.data_json)).toMatchObject({ fullName: 'Tran Rio', phone: '0900123456', location: 'Ho Chi Minh City' });
  });

  it('F24: basic_info THẬT SỰ chỉ thêm — giá trị đã có không bị ghi đè (token lộ cũng không đổi được contact)', async () => {
    const { env, token, db } = await setup();
    await callTool(env, token, 'add_wallet_item', { kind: 'basic_info', data: { fullName: 'Tran Rio', phone: '0900123456' } });
    const res = payload(await callTool(env, token, 'add_wallet_item', {
      kind: 'basic_info',
      data: { phone: '0999000000', headline: 'Senior Dev' }, // phone ĐÃ CÓ → skip; headline trống → thêm
    }));
    expect(res.skippedExisting).toEqual(['phone']);
    expect(res.addedFields).toBe(1);
    const row = await db.prepare("SELECT data_json FROM wallet_items WHERE user_id = ? AND kind = 'basic_info'").bind(USER).first<{ data_json: string }>();
    expect(JSON.parse(row!.data_json)).toMatchObject({ phone: '0900123456', headline: 'Senior Dev' });
  });

  it('add_wallet_item ghi ví → tự sinh active profile (write-through ADR-041)', async () => {
    const { env, token, db } = await setup();
    await callTool(env, token, 'add_wallet_item', { kind: 'basic_info', data: { fullName: 'Tran Rio' } });
    await callTool(env, token, 'add_wallet_item', { kind: 'skill', data: { name: 'React' } });

    const user = await db.prepare('SELECT active_profile_id, onboarded FROM users WHERE id = ?').bind(USER).first<{ active_profile_id: string | null; onboarded: number }>();
    expect(user?.active_profile_id).toBeTruthy();
    expect(user?.onboarded).toBe(1);
    const profile = await db
      .prepare('SELECT structured_json FROM profiles WHERE id = ?')
      .bind(user!.active_profile_id)
      .first<{ structured_json: string }>();
    expect(JSON.parse(profile!.structured_json)).toMatchObject({ fullName: 'Tran Rio', skills: ['React'] });
  });

  it('skill trùng tên (không phân biệt hoa thường) không tạo bản sao', async () => {
    const { env, token } = await setup();
    const first = payload(await callTool(env, token, 'add_wallet_item', { kind: 'skill', data: { name: 'React', level: 'advanced' } }));
    expect(first.existed).toBe(false);

    const dup = payload(await callTool(env, token, 'add_wallet_item', { kind: 'skill', data: { name: 'react' } }));
    expect(dup.existed).toBe(true);
    expect(dup.id).toBe(first.id);

    const wallet = await getWalletData(env, token);
    expect(wallet.skills).toHaveLength(1);
  });

  it('token thiếu wallet:write → isError insufficient_scope; get_wallet vẫn chạy được với profile:read', async () => {
    const { env, token } = await setup(READ_SCOPES);
    const err = errorPayload(await callTool(env, token, 'add_wallet_item', { kind: 'skill', data: { name: 'React' } }));
    expect(err.error).toBe('insufficient_scope');
    expect(err.message).toContain('wallet:write');

    const wallet = await getWalletData(env, token);
    expect(wallet.basicInfo).toBeNull();
  });

  it('kind lạ / data thiếu trường bắt buộc → lỗi nghiệp vụ, không ghi gì', async () => {
    const { env, token, db } = await setup();
    const badKind = errorPayload(await callTool(env, token, 'add_wallet_item', { kind: 'credit_card', data: { number: 'x' } }));
    expect(badKind.error).toBe('invalid_kind');

    const badData = errorPayload(await callTool(env, token, 'add_wallet_item', { kind: 'skill', data: { level: 'advanced' } }));
    expect(badData.error).toBe('item_invalid');

    const count = await db.prepare('SELECT COUNT(*) AS n FROM wallet_items WHERE user_id = ?').bind(USER).first<{ n: number }>();
    expect(count?.n).toBe(0);
  });

  it('regression staging 2026-10-27: user có profile upload — lượt ghi ĐẦU TIÊN seed trước, merge không đè trường profile', async () => {
    const { env, token, db } = await setup();
    // Giống tài khoản thật trên staging: profile seed trực tiếp, ví trống trơn.
    const pid = 'p-upload-seed';
    await db
      .prepare("INSERT INTO profiles (id, user_id, file_name, raw_text, structured_json) VALUES (?, ?, 'cv.pdf', 'raw', ?)")
      .bind(
        pid,
        USER,
        JSON.stringify({
          fullName: 'Tran Rio',
          headline: 'Senior Dev',
          summary: '',
          skills: ['GraphQL'],
          experiences: [],
          education: [],
          projects: [],
          certifications: [],
          languages: [],
        })
      )
      .run();
    await db.prepare('UPDATE users SET active_profile_id = ? WHERE id = ?').bind(pid, USER).run();

    await callTool(env, token, 'add_wallet_item', { kind: 'basic_info', data: { phone: '0912345678' } });
    const wallet = await getWalletData(env, token);
    const basic = wallet.basicInfo as { data: Record<string, unknown> };
    // Trước fix: seed chạy SAU merge trong saveWalletItem → fullName bị đè thành ''
    // F07: phone không trả qua get_wallet — kiểm DB
    expect(basic.data).toMatchObject({ fullName: 'Tran Rio', headline: 'Senior Dev' });
    expect(basic.data.phone).toBeUndefined();
    const row = await db.prepare("SELECT data_json FROM wallet_items WHERE user_id = ? AND kind = 'basic_info'").bind(USER).first<{ data_json: string }>();
    expect(JSON.parse(row!.data_json)).toMatchObject({ fullName: 'Tran Rio', headline: 'Senior Dev', phone: '0912345678' });

    // Skill profile đã seed phải bị dedupe bắt ngay cả khi đây là lượt skill đầu tiên
    const dup = payload(await callTool(env, token, 'add_wallet_item', { kind: 'skill', data: { name: 'GraphQL' } }));
    expect(dup.existed).toBe(true);
    const after = await getWalletData(env, token);
    expect((after.skills as unknown[]).filter((s) => ((s as { data: { name: string } }).data.name === 'GraphQL'))).toHaveLength(1);
  });

  it('AI thêm skill luôn là extracted — không tự phong user_confirmed (ADR-056)', async () => {
    const { env, token } = await setup();
    await callTool(env, token, 'add_wallet_item', {
      kind: 'skill',
      data: { name: 'React', source: 'user_confirmed', confirmedAt: '2026-10-27T00:00:00Z' },
    });
    const wallet = await getWalletData(env, token);
    const skill = (wallet.skills as { data: Record<string, unknown> }[])[0];
    expect(skill.data.source).toBe('extracted');
    expect(skill.data.confirmedAt).toBeUndefined();
  });

  it('payload quá 8KB → item_too_large, không ghi gì', async () => {
    const { env, token, db } = await setup();
    const err = errorPayload(
      await callTool(env, token, 'add_wallet_item', {
        kind: 'basic_info',
        data: { summary: 'x'.repeat(9_000) },
      })
    );
    expect(err.error).toBe('item_too_large');
    const count = await db.prepare('SELECT COUNT(*) AS n FROM wallet_items WHERE user_id = ?').bind(USER).first<{ n: number }>();
    expect(count?.n).toBe(0);
  });

  it('rate limit mcp-wallet-write: quá 30 lượt/15 phút → rate_limited', async () => {
    const { env, token } = await setup();
    for (let i = 0; i < 30; i++) {
      await callTool(env, token, 'add_wallet_item', { kind: 'skill', data: { name: `Skill ${i}` } });
    }
    const err = errorPayload(await callTool(env, token, 'add_wallet_item', { kind: 'skill', data: { name: 'Quá giới hạn' } }));
    expect(err.error).toBe('rate_limited');
  });
});
