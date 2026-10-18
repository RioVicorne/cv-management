import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin, parseJsonBody } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';

// US-03: chọn profile active dùng cho matching
export const POST: APIRoute = async ({ request, locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);

  const parsed = await parseJsonBody<{ id?: string }>(request);
  if (!parsed.ok) return parsed.response;
  const { id } = parsed.body;
  if (!id) return apiError(400, 'missing_id', 'Thiếu id hồ sơ.');

  const owned = await env.DB.prepare('SELECT 1 FROM profiles WHERE id = ? AND user_id = ?')
    .bind(id, user.id)
    .first();
  if (!owned) return apiError(404, 'not_found', 'Không tìm thấy hồ sơ.');

  await env.DB.prepare('UPDATE users SET active_profile_id = ? WHERE id = ?')
    .bind(id, user.id)
    .run();
  return Response.json({ ok: true, activeProfileId: id });
};

export const GET: APIRoute = async ({ locals }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  const env = getEnv(locals);
  const row = await env.DB.prepare('SELECT active_profile_id FROM users WHERE id = ?')
    .bind(user.id)
    .first<{ active_profile_id: string | null }>();
  return Response.json({ activeProfileId: row?.active_profile_id ?? null });
};
