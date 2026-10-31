import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError } from '@/lib/api';
import { searchSkills } from '@/lib/careers';

// ADR-136: autocomplete skill catalog (ví + matching dùng chung nguồn).
export const GET: APIRoute = async ({ locals, url }) => {
  const env = getEnv(locals);
  const q = (url.searchParams.get('q') ?? '').trim();
  if (q.length < 1) return apiError(400, 'q_required', 'Tham số q không được để trống.');
  const items = await searchSkills(env.DB, q, Number(url.searchParams.get('limit') ?? 10));
  return Response.json({ items });
};
