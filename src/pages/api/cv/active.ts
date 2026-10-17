import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { requireUser } from '@/lib/auth/session';

// US-03: chọn profile active dùng cho matching
export const POST: APIRoute = async ({ request, locals }) => {
  const user = requireUser(locals);
  if (!user) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const env = getEnv(locals);

  let body: { id?: string };
  try {
    body = (await request.json()) as { id?: string };
  } catch {
    return Response.json({ error: 'Body phải là JSON' }, { status: 400 });
  }
  if (!body.id) return Response.json({ error: 'Thiếu id' }, { status: 400 });

  const owned = await env.DB.prepare('SELECT 1 FROM profiles WHERE id = ? AND user_id = ?')
    .bind(body.id, user.id)
    .first();
  if (!owned) return Response.json({ error: 'not_found' }, { status: 404 });

  await env.DB.prepare('UPDATE users SET active_profile_id = ? WHERE id = ?')
    .bind(body.id, user.id)
    .run();
  return Response.json({ ok: true, activeProfileId: body.id });
};

export const GET: APIRoute = async ({ locals }) => {
  const user = requireUser(locals);
  if (!user) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const env = getEnv(locals);
  const row = await env.DB.prepare('SELECT active_profile_id FROM users WHERE id = ?')
    .bind(user.id)
    .first<{ active_profile_id: string | null }>();
  return Response.json({ activeProfileId: row?.active_profile_id ?? null });
};
