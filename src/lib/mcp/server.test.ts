import { describe, expect, it } from 'vitest';
import { createAuthDb } from '@/testing/d1';
import { createMcpToken, READ_SCOPES, RUN_MATCH_SCOPE } from './tokens';
import { handleMcpRequest } from './server';
import type { McpEnv } from './tools';

// ADR-064: MCP server stateless qua Streamable HTTP — auth Bearer token trước,
// JSON-RPC 2.0 sau. Notification → 202; tool lỗi nghiệp vụ là kết quả isError,
// chỉ lỗi protocol (unknown method/tool, parse) mới là JSON-RPC error.

const USER = 'u-mcp-srv';

function mcpEnv(db: D1Database, overrides: Partial<McpEnv> = {}): McpEnv {
  return { DB: db, MCP_ENABLED: 'true', ...overrides };
}

function rpc(method: string, params?: Record<string, unknown>, id: string | number | null = 1): string {
  return JSON.stringify({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) });
}

function post(env: McpEnv, body: string, token: string | null = null): Promise<Response> {
  return handleMcpRequest(
    env,
    new Request('https://mcp.example.com/', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body,
    })
  );
}

async function setup(options: { scopes?: readonly string[] } = {}): Promise<{ env: McpEnv; token: string }> {
  const db = createAuthDb();
  await db
    .prepare("INSERT INTO users (id, primary_auth_key, email, name, onboarded) VALUES (?, 'google:x', 'srv@example.com', 'S', 1)")
    .bind(USER)
    .run();
  const { token } = await createMcpToken(db, USER, 'test', options.scopes ?? READ_SCOPES);
  return { env: mcpEnv(db), token };
}

async function resultJson(res: Response): Promise<Record<string, unknown>> {
  return (await res.json()) as Record<string, unknown>;
}

describe('MCP server — transport + auth (ADR-064)', () => {
  it('flag tắt → 404; method không phải POST → 405', async () => {
    const db = createAuthDb();
    const env = mcpEnv(db, { MCP_ENABLED: 'false' });
    const notFound = await post(env, rpc('initialize'));
    expect(notFound.status).toBe(404);

    const envOn = mcpEnv(db);
    const get = await handleMcpRequest(envOn, new Request('https://mcp.example.com/', { method: 'GET' }));
    expect(get.status).toBe(405);
  });

  it('thiếu/sai token → 401, có token hợp lệ → qua', async () => {
    const { env, token } = await setup();
    const noAuth = await post(env, rpc('initialize'));
    expect(noAuth.status).toBe(401);

    const badAuth = await post(env, rpc('initialize'), 'cvmpt_sai-hoan-toan');
    expect(badAuth.status).toBe(401);

    const ok = await post(env, rpc('initialize'), token);
    expect(ok.status).toBe(200);
  });

  it('body rác → -32700; batch → -32600', async () => {
    const { env, token } = await setup();
    const bad = await post(env, 'not-json', token);
    expect(bad.status).toBe(400);
    expect(((await resultJson(bad)).error as { code: number }).code).toBe(-32700);

    const batch = await post(env, '[{"jsonrpc":"2.0","id":1,"method":"ping"}]', token);
    expect(((await resultJson(batch)).error as { code: number }).code).toBe(-32600);
  });
});

describe('MCP server — JSON-RPC (ADR-064)', () => {
  it('initialize đàm phán protocol version + trả serverInfo', async () => {
    const { env, token } = await setup();
    const res = await post(env, rpc('initialize', { protocolVersion: '2025-03-26' }), token);
    const { result } = (await resultJson(res)) as { result: { protocolVersion: string; serverInfo: { name: string } } };
    expect(result.protocolVersion).toBe('2025-03-26'); // echo bản client hỗ trợ
    expect(result.serverInfo.name).toBe('viecnhanhai-mcp');

    const weird = await post(env, rpc('initialize', { protocolVersion: '1999-01-01' }), token);
    const { result: r2 } = (await resultJson(weird)) as { result: { protocolVersion: string } };
    expect(r2.protocolVersion).toBe('2025-06-18'); // fallback về bản mặc định
  });

  it('notification (không id) → 202 không body', async () => {
    const { env, token } = await setup();
    const res = await post(env, JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }), token);
    expect(res.status).toBe(202);
    expect(await res.text()).toBe('');
  });

  it('ping → result rỗng; method lạ → -32601', async () => {
    const { env, token } = await setup();
    const pong = await resultJson(await post(env, rpc('ping'), token));
    expect(pong.result).toEqual({});

    const unknown = await resultJson(await post(env, rpc('resources/list'), token));
    expect(((unknown.error as { code: number })).code).toBe(-32601);
  });

  it('tools/list đủ 7 tool có schema (5 của ADR-064 + get_wallet/add_wallet_item ADR-099)', async () => {
    const { env, token } = await setup();
    const { result } = (await resultJson(await post(env, rpc('tools/list'), token))) as {
      result: { tools: { name: string; inputSchema: Record<string, unknown> }[] };
    };
    expect(result.tools.map((t) => t.name).sort()).toEqual([
      'add_wallet_item',
      'get_job',
      'get_profile',
      'get_wallet',
      'list_jobs',
      'list_matches',
      'run_match',
    ]);
    for (const tool of result.tools) {
      expect(tool.inputSchema.type).toBe('object');
    }
  });

  it('tools/call tool lạ → -32602', async () => {
    const { env, token } = await setup();
    const res = await resultJson(await post(env, rpc('tools/call', { name: 'khong_co_tool_nay' }), token));
    expect(((res.error as { code: number })).code).toBe(-32602);
  });

  it('token thiếu scope → kết quả isError insufficient_scope (không phải lỗi protocol)', async () => {
    const { env, token } = await setup({ scopes: ['jobs:read'] }); // không có profile:read
    const { result } = (await resultJson(await post(env, rpc('tools/call', { name: 'get_profile' }), token))) as {
      result: { isError: boolean; content: { text: string }[] };
    };
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('insufficient_scope');
  });

  it('get_profile khi chưa có hồ sơ → isError no_profile', async () => {
    const { env, token } = await setup();
    const { result } = (await resultJson(await post(env, rpc('tools/call', { name: 'get_profile' }), token))) as {
      result: { isError: boolean; content: { text: string }[] };
    };
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('no_profile');
  });

  it('list_jobs trả job đang mở, trừ job hết hạn', async () => {
    const { env, token } = await setup();
    const db = env.DB;
    await db
      .prepare(
        "INSERT INTO jobs (id, source, external_id, title, url, description, skills_json, expired_at) VALUES (?, 'remoteok', ?, 'React Developer', 'https://example.com/j', 'JD cần React', '[\"react\"]', NULL)"
      )
      .bind('j-open', 'j-open')
      .run();
    await db
      .prepare(
        "INSERT INTO jobs (id, source, external_id, title, url, description, skills_json, expired_at) VALUES (?, 'remoteok', ?, 'Job chết', 'https://example.com/x', 'hết hạn', '[]', datetime('now'))"
      )
      .bind('j-dead', 'j-dead')
      .run();

    const { result } = (await resultJson(
      await post(env, rpc('tools/call', { name: 'list_jobs', arguments: { query: 'react' } }), token)
    )) as { result: { content: { text: string }[] } };
    const payload = JSON.parse(result.content[0].text) as { jobs: { id: string; title: string }[] };
    expect(payload.jobs).toHaveLength(1);
    expect(payload.jobs[0].title).toBe('React Developer');
  });

  it('run_match bị chặn khi token chỉ đọc (thiếu match:run)', async () => {
    const { env, token } = await setup(); // READ_SCOPES mặc định
    const { result } = (await resultJson(await post(env, rpc('tools/call', { name: 'run_match' }), token))) as {
      result: { isError: boolean; content: { text: string }[] };
    };
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('match:run');
  });
});

describe('MCP server — OAuth discovery (ADR-089)', () => {
  it('GET /.well-known/oauth-protected-resource → trỏ AS về MCP_APP_URL; thiếu var → 404', async () => {
    const db = createAuthDb();
    const env = mcpEnv(db, { MCP_APP_URL: 'https://app.example.com' });
    const res = await handleMcpRequest(env, new Request('https://mcp.example.com/.well-known/oauth-protected-resource'));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { resource: string; authorization_servers: string[]; scopes_supported: string[] };
    expect(body.resource).toBe('https://mcp.example.com');
    expect(body.authorization_servers).toEqual(['https://app.example.com']);
    expect(body.scopes_supported).toContain('match:run');

    const missing = await handleMcpRequest(mcpEnv(db), new Request('https://mcp.example.com/.well-known/oauth-protected-resource'));
    expect(missing.status).toBe(404);
  });

  it('401 kèm WWW-Authenticate resource_metadata trỏ về origin worker', async () => {
    const { env } = await setup();
    const res = await post(env, rpc('initialize'));
    expect(res.status).toBe(401);
    expect(res.headers.get('www-authenticate')).toBe(
      'Bearer resource_metadata="https://mcp.example.com/.well-known/oauth-protected-resource"'
    );
  });

  it('GET path-suffixed /.well-known/oauth-protected-resource/mcp → 200 metadata như root variant (ADR-150)', async () => {
    const db = createAuthDb();
    const env = mcpEnv(db, { MCP_APP_URL: 'https://app.example.com' });
    const res = await handleMcpRequest(env, new Request('https://mcp.example.com/.well-known/oauth-protected-resource/mcp'));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { resource: string; authorization_servers: string[] };
    expect(body.resource).toBe('https://mcp.example.com');
    expect(body.authorization_servers).toEqual(['https://app.example.com']);
    // Suffix khác path MCP (không phải /mcp...) không match — không mở prefix tự do
    const other = await handleMcpRequest(env, new Request('https://mcp.example.com/.well-known/oauth-protected-resource/other'));
    expect(other.status).toBe(405);
  });
});
