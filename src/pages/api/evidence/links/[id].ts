import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { getFeatureFlags } from '@/lib/flags';
import { deleteEvidenceLink } from '@/lib/evidence';

export const DELETE: APIRoute = async ({ locals, request, url, params }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);
  if (!getFeatureFlags(env).careerIntelEnabled) return apiError(404, 'feature_disabled', 'Tính năng chưa bật ở môi trường này.');

  const removed = await deleteEvidenceLink(env.DB, user.id, params.id!);
  if (!removed) return apiError(404, 'not_found', 'Không tìm thấy liên kết bằng chứng.');
  return Response.json({ ok: true });
};
