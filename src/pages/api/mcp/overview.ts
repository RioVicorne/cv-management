import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiUnauthorized } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { getFeatureFlags } from '@/lib/flags';
import { listMcpTokens } from '@/lib/mcp/tokens';
import { isMcpTokenAlive } from '@/lib/mcp/connect-attempts';

// GET /api/mcp/overview (ADR-184): payload cho mục "Kết nối AI" bên trong popup
// Cài đặt — cùng dữ liệu SSR của trang /mcp (endpoint + cross-env note + tên
// OAuth client đang kết nối). TokenManager tự fetch /api/mcp/tokens riêng nên
// không cần danh sách token ở đây. Chỉ đọc, xác thực session — GET không cần
// assertSameOrigin (ADR-037).
export const GET: APIRoute = async ({ locals, request }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  const env = getEnv(locals);

  if (!getFeatureFlags(env).mcpEnabled) {
    return new Response(JSON.stringify({ enabled: false }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }

  const endpoint = env.MCP_PUBLIC_URL?.trim() || '';

  // ADR-164 cross-env guard — copy logic trang /mcp: dev localhost dùng endpoint
  // staging → consent diễn ra ở môi trường khác, note rõ cho user. App origin lấy
  // từ well-known RFC 9728 của worker (public); lỗi mạng thì vẫn hiện note, thiếu link.
  let envNote = '';
  let envNoteUrl = '';
  if (endpoint) {
    const endpointUrl = new URL(endpoint);
    const isLocalHost = (h: string) => ['localhost', '127.0.0.1'].includes(h);
    const hereHost = new URL(request.url).hostname;
    if (isLocalHost(hereHost) !== isLocalHost(endpointUrl.hostname)) {
      envNote = `Endpoint ${endpointUrl.host} thuộc môi trường khác trang này — kết nối qua endpoint được ghi nhận ở môi trường đó, tab này không theo dõi được trạng thái.`;
      try {
        const res = await fetch(`${endpointUrl.origin}/.well-known/oauth-protected-resource`, {
          headers: { accept: 'application/json' },
        });
        if (res.ok) {
          const meta = (await res.json()) as { authorization_servers?: string[] };
          const appOrigin = meta.authorization_servers?.[0];
          if (appOrigin) envNoteUrl = `${appOrigin.replace(/\/+$/, '')}/mcp`;
        }
      } catch {
        // không lấy được metadata — note vẫn hiện, không kèm link
      }
    }
  }

  const allTokens = await listMcpTokens(env.DB, user.id);
  const activeTokens = allTokens.filter((t) => isMcpTokenAlive(t));
  const oauthClientNames = [
    ...new Set(activeTokens.filter((t) => t.via === 'oauth' && t.clientName).map((t) => t.clientName!)),
  ];

  return new Response(
    JSON.stringify({ enabled: true, endpoint, envNote, envNoteUrl, oauthClientNames, userId: user.id }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
};
