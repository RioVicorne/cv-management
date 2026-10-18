import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin, parseJsonBody } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { isWalletKind } from '@/lib/schemas/wallet';
import { saveWalletItem } from '@/lib/wallet';

// US-17 (ADR-041): thêm mục ví. Validate kind ở route, validate data + singleton
// basic_info + write-through projection nằm trong service.
export const POST: APIRoute = async ({ request, locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);

  const parsedBody = await parseJsonBody<{ kind?: unknown; data?: unknown }>(request);
  if (!parsedBody.ok) return parsedBody.response;
  const { kind, data } = parsedBody.body;

  if (!isWalletKind(kind)) {
    return apiError(400, 'invalid_kind', 'Loại mục ví không hợp lệ.');
  }

  const result = await saveWalletItem(env.DB, user.id, kind, data);
  if (!result.ok) {
    return apiError(result.status, result.code, result.message, result.issues ? { issues: result.issues } : undefined);
  }
  return Response.json({ ok: true, id: result.id });
};
