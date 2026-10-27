// RFC 8414 metadata của Authorization Server MCP (ADR-089) — client OAuth
// (connector ChatGPT/Claude, Gemini CLI…) đọc file này để biết endpoint đăng
// nhập/đổi token. Issuer = origin app; worker cv-match-mcp trỏ về đây qua
// /.well-known/oauth-protected-resource (RFC 9728).
import type { APIRoute } from 'astro';
import { ALL_SCOPES } from '@/lib/mcp/tokens';

export const GET: APIRoute = ({ url }) => {
  const origin = url.origin;
  return Response.json(
    {
      issuer: origin,
      authorization_endpoint: `${origin}/mcp/connect`,
      token_endpoint: `${origin}/api/oauth/token`,
      registration_endpoint: `${origin}/api/oauth/register`,
      response_types: ['code'],
      grant_types: ['authorization_code', 'refresh_token'],
      token_endpoint_auth_methods: ['none'],
      // RFC 9207: authorization response kèm iss — client connector strict cần nó.
      authorization_response_iss_parameter_supported: true,
      code_challenge_methods: ['S256'],
      scopes_supported: [...ALL_SCOPES],
    },
    { headers: { 'cache-control': 'public, max-age=300' } }
  );
};
