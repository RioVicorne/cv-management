// POST /api/tailor — tạo CV tối ưu theo vị trí (FDD 5.1, US-10).
// requireUser (401) → owner check profile qua user_id → load job → LLM tier premium
// (ADR-007, tự fallback bulk) → INSERT tailored_cvs (template 'classic', ghi created_at).
// Mỗi (profileId, jobId) tạo mới tự do — mỗi lần gọi là một bản ghi mới có dấu thời gian.
// ADR-054: tier premium trả phí → rate limit 10 lượt / 15 phút / user (batch cap 8 + dư 2).

import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin, parseJsonBody } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { allowUserAction } from '@/lib/auth/rate-limit';
import { getOwnedParsedProfile } from '@/lib/profiles';
import { parseStringArray } from '@/lib/json';
import { saveTailoredCv } from '@/lib/tailored';
import type { TailoredCV } from '@/lib/schemas/tailored';
import { tailorCvForJob } from '@/lib/llm/tailor-cv';
import { LlmError } from '@/lib/llm/client';

const TAILOR_ATTEMPT_LIMIT = 10;

export const POST: APIRoute = async ({ request, locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);

  if (!(await allowUserAction(env.DB, 'llm-tailor', user.id, TAILOR_ATTEMPT_LIMIT))) {
    return apiError(429, 'rate_limited', 'Bạn đã tạo quá nhiều CV trong thời gian ngắn — vui lòng thử lại sau ít phút.');
  }

  const parsed = await parseJsonBody<{ profileId?: unknown; jobId?: unknown }>(request);
  if (!parsed.ok) return parsed.response;
  const { profileId: profileIdRaw, jobId } = parsed.body;
  if (typeof jobId !== 'string') {
    return apiError(400, 'missing_jobId', 'Cần jobId (string).');
  }

  // profileId tuỳ chọn — thiếu thì dùng profile active (nhất quán với /api/match)
  const requestedProfileId = typeof profileIdRaw === 'string' ? profileIdRaw : null;
  const owned = await getOwnedParsedProfile(env.DB, user.id, requestedProfileId);
  if (!owned.ok) return apiError(owned.status, owned.code, owned.message);
  const { profileId, profile } = owned;

  const jobRow = await env.DB.prepare('SELECT title, skills_json, description FROM jobs WHERE id = ?')
    .bind(jobId)
    .first<{ title: string; skills_json: string; description: string }>();
  if (!jobRow) return apiError(404, 'job_not_found', 'Không tìm thấy việc làm.');

  // skills_json hỏng → mảng rỗng, vẫn tailor theo description
  const skills = parseStringArray(jobRow.skills_json);

  let tailored: { cv: TailoredCV; provider: string };
  try {
    tailored = await tailorCvForJob(env, {
      profile,
      job: { title: jobRow.title, skills, description: jobRow.description },
    });
  } catch (err) {
    if (err instanceof LlmError) {
      console.error('[tailor] LLM thất bại:', err.attempts);
      return apiError(502, 'llm_failed', 'Không tạo được CV tối ưu lúc này — AI provider gặp lỗi. Vui lòng thử lại.', {
        detail: err.message,
      });
    }
    throw err;
  }

  const id = await saveTailoredCv(env.DB, profileId, jobId, tailored.cv, tailored.provider);

  return Response.json({ id, cv: tailored.cv, provider: tailored.provider }, { status: 201 });
};
