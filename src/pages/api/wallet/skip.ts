import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';

// ADR-041 (wallet-first onboarding): "Bỏ qua" — chỉ đánh dấu onboarded, không tạo
// hồ sơ; thay thế nhánh skip của POST /api/onboarding cũ (ADR-015) đã retire.
export const POST: APIRoute = async ({ request, locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');

  const env = getEnv(locals);
  await env.DB.prepare('UPDATE users SET onboarded = 1 WHERE id = ?').bind(user.id).run();
  return Response.json({ ok: true, skipped: true });
};
