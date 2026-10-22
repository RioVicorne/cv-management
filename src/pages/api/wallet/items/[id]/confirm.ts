import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { confirmWalletSkill } from '@/lib/wallet';

// ADR-056: xác nhận kỹ năng do LLM trích xuất (extracted → user_confirmed).
// "Bỏ" một kỹ năng gợi ý = DELETE mục thường ở route cha — không cần endpoint riêng.
export const POST: APIRoute = async ({ params, request, locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);

  const result = await confirmWalletSkill(env.DB, user.id, params.id!);
  if (!result.ok) return apiError(result.status, result.code, result.message);
  return Response.json({ ok: true, id: result.id });
};
