import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin, parseJsonBody } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { addStep, listSteps } from '@/lib/applications';
import { addStepSchema } from '@/lib/schemas/application';

// POST /api/applications/:id/steps — thêm bước tùy chỉnh vào cuối lộ trình.
export const POST: APIRoute = async ({ params, request, locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');

  const parsedBody = await parseJsonBody<unknown>(request);
  if (!parsedBody.ok) return parsedBody.response;
  const input = addStepSchema.safeParse(parsedBody.body);
  if (!input.success) {
    return apiError(400, 'invalid_body', 'Tên bước không hợp lệ.', {
      issues: input.error.issues.slice(0, 3),
    });
  }

  const env = getEnv(locals);
  const result = await addStep(env.DB, user.id, params.id!, input.data.label);
  if (!result.ok) return apiError(result.status, result.code, result.message);
  const steps = await listSteps(env.DB, user.id, params.id!);
  return Response.json({ ok: true, id: result.id, steps }, { status: 201 });
};
