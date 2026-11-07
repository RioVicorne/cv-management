// MCP server (ADR-064) — JSON-RPC 2.0 qua Streamable HTTP, stateless (không
// Mcp-Session-Id): mỗi POST là một message, đáp bằng application/json đơn.
// Hand-rolled như tầng auth (ADR-006) — không kéo SDK: đúng giao thức Streamable
// HTTP ở mức server bắt buộc (initialize / notifications / tools/list / tools/call
// / ping), GET/DELETE → 405 vì server không chủ động đẩy stream.
//
// Auth: Authorization: Bearer <token mcp> — tra hash trong bảng mcp_tokens.

import { authenticateMcpToken } from '@/lib/mcp/tokens';
import { ALL_SCOPES } from '@/lib/mcp/tokens';
import { MCP_TOOLS, McpToolError, type McpEnv } from '@/lib/mcp/tools';

const SUPPORTED_PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const DEFAULT_PROTOCOL_VERSION = '2025-06-18';
const SERVER_INFO = { name: 'viecnhanhai-mcp', version: '1.0.0' } as const;
const SERVER_INSTRUCTIONS =
  'Bộ máy đối chiếu CV–việc làm của Việc Nhanh AI. Dùng list_jobs/get_job để đọc thị trường, ' +
  'get_profile/get_wallet để xem hồ sơ và ví (ADR-041), run_match để chạy đối chiếu mới ' +
  '(tốn quota, có rate limit), list_matches để đọc kết quả đã có; nếu user yêu cầu cập nhật ' +
  'thông tin cá nhân thì add_wallet_item thêm mục vào ví (cần scope wallet:write, ADR-099).';

const MAX_BODY_BYTES = 1_000_000;

// JSON-RPC error codes (spec MCP/JSON-RPC)
const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

function jsonRpcResponse(id: JsonRpcRequest['id'], result: unknown, status = 200): Response {
  return new Response(JSON.stringify({ jsonrpc: '2.0', id, result }), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function jsonRpcError(id: JsonRpcRequest['id'], code: number, message: string, status = 200): Response {
  return new Response(JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } }), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/** Kết quả tools/call thành công — payload JSON.stringify thành text content (chuẩn MCP). */
function toolCallResult(payload: unknown): unknown {
  return { content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }] };
}

/** Kết quả tools/call lỗi nghiệp vụ — agent đọc được thông điệp, không đổ protocol. */
function toolCallError(error: McpToolError): unknown {
  return { isError: true, content: [{ type: 'text', text: JSON.stringify({ error: error.code, message: error.message }) }] };
}

async function callTool(env: McpEnv, userId: string, tokenScopes: Set<string>, params: Record<string, unknown> | undefined, id: JsonRpcRequest['id']): Promise<Response> {
  const name = typeof params?.name === 'string' ? params.name : '';
  const tool = MCP_TOOLS.find((t) => t.name === name);
  if (!tool) {
    return jsonRpcError(id, INVALID_PARAMS, `Không biết tool "${name}" — dùng tools/list để xem danh sách.`);
  }
  if (!tokenScopes.has(tool.scope)) {
    return jsonRpcResponse(id, toolCallError(new McpToolError('insufficient_scope', `Token không có scope "${tool.scope}" — tạo lại token với scope này trong app (trang Kết nối AI).`)));
  }
  const args = (params?.arguments && typeof params.arguments === 'object' ? params.arguments : {}) as Record<string, unknown>;
  try {
    const payload = await tool.run({ env, auth: { tokenId: '', userId, scopes: tokenScopes } }, args);
    return jsonRpcResponse(id, toolCallResult(payload));
  } catch (err) {
    if (err instanceof McpToolError) return jsonRpcResponse(id, toolCallError(err));
    console.warn(`[mcp] tool ${tool.name} lỗi không ngờ:`, err);
    return jsonRpcResponse(
      id,
      toolCallError(new McpToolError('internal', 'Tool lỗi không ngờ — thử lại sau.'))
    );
  }
}

/**
 * Điểm vào duy nhất của worker — nhận mọi request MCP (POST / hoặc /mcp).
 * Trả 404 khi flag MCP_ENABLED tắt (ADR-053 mục 8).
 */
export async function handleMcpRequest(env: McpEnv, request: Request): Promise<Response> {
  if ((env.MCP_ENABLED ?? 'false') !== 'true') {
    return Response.json({ error: 'not_found' }, { status: 404 });
  }
  // RFC 9728 — spec MCP Authorization bắt buộc MUST: client OAuth khám phá
  // Authorization Server qua protected resource metadata (ADR-089). Không cần
  // token vì chính client chưa có token lúc discovery.
  const url = new URL(request.url);
  // Hỗ trợ CẢ HAI variant (ADR-150): root /.well-known/oauth-protected-resource
  // (client cũ — Claude/Grok) lẫn path-suffixed .../oauth-protected-resource/mcp
  // mà spec MCP Authorization 2025-06-18 yêu cầu khi resource có path (client
  // theo SDK mới — OpenAI/ChatGPT). Trước đây path-variant rơi vào nhánh
  // method !== POST → 405 text/plain, ChatGPT reject "app settings" khi tạo
  // connector vì metadata parse fail.
  const WK_PREFIX = '/.well-known/oauth-protected-resource';
  const pathname = url.pathname.replace(/\/+$/, '');
  const isResourceMetadata =
    pathname === WK_PREFIX ||
    (pathname.startsWith(`${WK_PREFIX}/`) && pathname.slice(WK_PREFIX.length + 1).startsWith('mcp'));
  if (request.method === 'GET' && isResourceMetadata) {
    const appUrl = (env.MCP_APP_URL ?? '').trim().replace(/\/+$/, '');
    if (!appUrl) {
      return Response.json({ error: 'not_found', message: 'Worker chưa cấu hình MCP_APP_URL.' }, { status: 404 });
    }
    return Response.json(
      { resource: url.origin, authorization_servers: [appUrl], scopes_supported: [...ALL_SCOPES] },
      { headers: { 'cache-control': 'public, max-age=300' } }
    );
  }
  if (request.method !== 'POST') {
    return new Response('Method Not Allowed', { status: 405, headers: { allow: 'POST' } });
  }
  const contentLength = Number(request.headers.get('content-length') ?? '0');
  if (contentLength > MAX_BODY_BYTES) {
    return Response.json({ error: 'payload_too_large' }, { status: 413 });
  }

  const auth = await authenticateMcpToken(env.DB, bearerToken(request));
  if (!auth) {
    // Spec MCP Authorization: 401 phải kèm WWW-Authenticate trỏ resource
    // metadata để client OAuth tự khám phá Authorization Server (ADR-089).
    const resourceMetadata = `${url.origin}/.well-known/oauth-protected-resource`;
    return Response.json(
      { error: 'unauthorized', message: 'Thiếu hoặc sai token MCP — tạo token ở trang Kết nối AI trong app.' },
      {
        status: 401,
        headers: { 'www-authenticate': `Bearer resource_metadata="${resourceMetadata}"` },
      }
    );
  }

  let message: JsonRpcRequest;
  try {
    message = (await request.json()) as JsonRpcRequest;
  } catch {
    return jsonRpcError(null, PARSE_ERROR, 'Body không phải JSON hợp lệ.', 400);
  }
  if (Array.isArray(message)) {
    return jsonRpcError(null, INVALID_REQUEST, 'Batch message không được hỗ trợ.', 400);
  }
  // Notification (không có id) — không cần đáp; spec Streamable HTTP: 202 Accepted.
  if (message.id === undefined || message.id === null) {
    return new Response(null, { status: 202 });
  }

  switch (message.method) {
    case 'initialize': {
      const requested = typeof message.params?.protocolVersion === 'string' ? message.params.protocolVersion : '';
      return jsonRpcResponse(message.id, {
        protocolVersion: SUPPORTED_PROTOCOL_VERSIONS.includes(requested) ? requested : DEFAULT_PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: SERVER_INSTRUCTIONS,
      });
    }
    case 'ping':
      return jsonRpcResponse(message.id, {});
    case 'tools/list':
      return jsonRpcResponse(message.id, {
        tools: MCP_TOOLS.map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: t.inputSchema,
        })),
      });
    case 'tools/call':
      return callTool(env, auth.userId, auth.scopes, message.params, message.id);
    default:
      return jsonRpcError(message.id, METHOD_NOT_FOUND, `Method "${message.method}" không hỗ trợ.`);
  }
}

function bearerToken(request: Request): string | null {
  const header = request.headers.get('authorization');
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return token.length > 0 ? token : null;
}
