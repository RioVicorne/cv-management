import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiUnauthorized } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { getCreditsOverview } from '@/lib/credits-stats';

// GET /api/credits/overview (ADR-224): payload credit/lượt dùng của user hiện
// tại — cùng composition layer với trang /credits (credits-stats.ts), mở đường
// cho island refresh / MCP tool sau này. Chỉ đọc, xác thực session — GET
// không cần assertSameOrigin (ADR-037).
export const GET: APIRoute = async ({ locals }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  const env = getEnv(locals);

  const overview = await getCreditsOverview(env.DB, user.id, {
    matchCredits: user.matchCredits,
    followupCredits: user.followupCredits,
  });

  return new Response(JSON.stringify(overview), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
};
