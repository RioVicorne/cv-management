import type { APIRoute } from 'astro';
import { z } from 'zod';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin, parseJsonBody } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { getFeatureFlags } from '@/lib/flags';
import { OCCUPATION_INTENTS, deleteUserContext, updateUserContext } from '@/lib/careers';

const contextPatchSchema = z.object({
  specializationId: z.string().min(1).nullable().optional(),
  trackId: z.string().min(1).optional(),
  intent: z.enum(OCCUPATION_INTENTS).optional(),
  isPrimary: z.boolean().optional(),
});

export const PATCH: APIRoute = async ({ locals, request, url, params }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);
  if (!getFeatureFlags(env).careerIntelEnabled) return apiError(404, 'feature_disabled', 'Tính năng chưa bật ở môi trường này.');

  const parsed = await parseJsonBody<unknown>(request);
  if (!parsed.ok) return parsed.response;
  const patch = contextPatchSchema.safeParse(parsed.body);
  if (!patch.success) {
    return apiError(422, 'validation_error', 'Dữ liệu không hợp lệ.', { issues: patch.error.issues });
  }
  const result = await updateUserContext(env.DB, user.id, params.id!, patch.data);
  if (!result.ok) return apiError(result.status, result.code, result.message);
  return Response.json({ ok: true });
};

export const DELETE: APIRoute = async ({ locals, request, url, params }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);
  if (!getFeatureFlags(env).careerIntelEnabled) return apiError(404, 'feature_disabled', 'Tính năng chưa bật ở môi trường này.');

  const removed = await deleteUserContext(env.DB, user.id, params.id!);
  if (!removed) return apiError(404, 'not_found', 'Không tìm thấy ngữ cảnh.');
  return Response.json({ ok: true });
};
