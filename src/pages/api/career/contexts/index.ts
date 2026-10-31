import type { APIRoute } from 'astro';
import { z } from 'zod';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin, parseJsonBody } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { getFeatureFlags } from '@/lib/flags';
import { OCCUPATION_INTENTS, createUserContext, listUserContexts } from '@/lib/careers';

// ADR-134 Phase 1: ngữ cảnh nghề nghiệp của user (N context / user, dùng chung ví).
// Gate bằng flag careerIntelEnabled (ADR-147) — tắt = 404 để rollback sạch.

const contextInputSchema = z.object({
  occupationId: z.string().min(1),
  specializationId: z.string().min(1).optional(),
  trackId: z.string().min(1),
  intent: z.enum(OCCUPATION_INTENTS),
  isPrimary: z.boolean().optional(),
});

export const GET: APIRoute = async ({ locals }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  const env = getEnv(locals);
  if (!getFeatureFlags(env).careerIntelEnabled) return apiError(404, 'feature_disabled', 'Tính năng chưa bật ở môi trường này.');
  const contexts = await listUserContexts(env.DB, user.id);
  return Response.json({ items: contexts });
};

export const POST: APIRoute = async ({ locals, request, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);
  if (!getFeatureFlags(env).careerIntelEnabled) return apiError(404, 'feature_disabled', 'Tính năng chưa bật ở môi trường này.');

  const parsed = await parseJsonBody<unknown>(request);
  if (!parsed.ok) return parsed.response;
  const input = contextInputSchema.safeParse(parsed.body);
  if (!input.success) {
    return apiError(422, 'validation_error', 'Dữ liệu không hợp lệ.', { issues: input.error.issues });
  }
  const result = await createUserContext(env.DB, user.id, input.data);
  if (!result.ok) return apiError(result.status, result.code, result.message);
  return Response.json({ ok: true, id: result.id });
};
