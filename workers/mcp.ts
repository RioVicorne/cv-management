// MCP worker `viecnhanhai-mcp` (ADR-064, ADR-053 mục 4) — expose matching engine
// cho agent ngoài qua Model Context Protocol. Deploy bằng wrangler.mcp.jsonc.
// Toàn bộ logic nằm ở src/lib/mcp/ (tái dùng service layer app); file này chỉ là
// entry fetch. Lưu ý: wrangler 4 (esbuild) ĐÃ resolve alias @/ qua tsconfig paths.

import { handleMcpRequest } from '@/lib/mcp/server';
import type { McpEnv } from '@/lib/mcp/tools';

export interface Env extends McpEnv {
  DB: D1Database;
  ENVIRONMENT: string;
  MCP_ENABLED: string;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return handleMcpRequest(env, request);
  },
};
