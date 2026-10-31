import type { APIRoute } from 'astro';
import { z } from 'zod';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin, parseJsonBody } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { getFeatureFlags } from '@/lib/flags';
import { USER_ASSIGNABLE_TIERS, createEvidenceLink, listEvidenceLinks } from '@/lib/evidence';

// ADR-137 Phase 1: user tự gắn bằng chứng cho mục ví — tier bị chặn ở
// USER_ASSIGNABLE_TIERS; mọi tier cao hơn phải qua verification (admin/assessment).

const linkInputSchema = z.object({
  walletItemId: z.string().min(1),
  documentId: z.string().min(1).optional(),
  skillId: z.string().min(1).optional(),
  tier: z.enum(['self_reported', 'document_extracted']),
});

export const GET: APIRoute = async ({ locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  const env = getEnv(locals);
  if (!getFeatureFlags(env).careerIntelEnabled) return apiError(404, 'feature_disabled', 'Tính năng chưa bật ở môi trường này.');
  const walletItemId = url.searchParams.get('walletItemId') ?? undefined;
  const links = await listEvidenceLinks(env.DB, user.id, walletItemId);
  return Response.json({ items: links });
};

export const POST: APIRoute = async ({ locals, request, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);
  if (!getFeatureFlags(env).careerIntelEnabled) return apiError(404, 'feature_disabled', 'Tính năng chưa bật ở môi trường này.');

  const parsed = await parseJsonBody<unknown>(request);
  if (!parsed.ok) return parsed.response;
  const input = linkInputSchema.safeParse(parsed.body);
  if (!input.success) {
    return apiError(422, 'validation_error', 'Dữ liệu không hợp lệ.', { issues: input.error.issues });
  }
  const result = await createEvidenceLink(env.DB, user.id, input.data);
  if (!result.ok) return apiError(result.status, result.code, result.message);
  return Response.json({ ok: true, id: result.id });
};
