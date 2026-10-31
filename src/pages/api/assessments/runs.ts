import type { APIRoute } from 'astro';
import { z } from 'zod';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin, parseJsonBody } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { getFeatureFlags } from '@/lib/flags';
import { getCurrentRun, runAssessment } from '@/lib/assessment/runs';

// ADR-138/139 Phase 2 — chạy + đọc assessment. Idempotent theo fingerprint:
// gọi lại khi ví chưa đổi trả run hiện hành (reused: true).

const runInputSchema = z.object({
  occupationId: z.string().min(1),
  trackId: z.string().min(1),
});

export const POST: APIRoute = async ({ locals, request, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);
  if (!getFeatureFlags(env).careerIntelEnabled) return apiError(404, 'feature_disabled', 'Tính năng chưa bật ở môi trường này.');

  const parsed = await parseJsonBody<unknown>(request);
  if (!parsed.ok) return parsed.response;
  const input = runInputSchema.safeParse(parsed.body);
  if (!input.success) {
    return apiError(422, 'validation_error', 'Dữ liệu không hợp lệ.', { issues: input.error.issues });
  }
  const result = await runAssessment(env.DB, user.id, input.data.occupationId, input.data.trackId);
  if (!result.ok) return apiError(result.status, result.code ?? 'assessment_failed', result.message ?? 'Đánh giá thất bại.');
  const dto = await getCurrentRun(env.DB, user.id, input.data.occupationId, input.data.trackId);
  return Response.json({ ok: true, runId: result.runId, reused: result.reused ?? false, run: dto });
};

export const GET: APIRoute = async ({ locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  const env = getEnv(locals);
  if (!getFeatureFlags(env).careerIntelEnabled) return apiError(404, 'feature_disabled', 'Tính năng chưa bật ở môi trường này.');
  const occupationId = url.searchParams.get('occupationId');
  const trackId = url.searchParams.get('trackId');
  if (!occupationId || !trackId) {
    return apiError(400, 'missing_params', 'Cần occupationId và trackId.');
  }
  const dto = await getCurrentRun(env.DB, user.id, occupationId, trackId);
  return Response.json({ run: dto });
};
