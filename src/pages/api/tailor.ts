// POST /api/tailor — tạo CV tối ưu theo vị trí (FDD 5.1, US-10).
// requireUser (401) → owner check profile qua user_id → load job → LLM tier premium
// (ADR-007, tự fallback bulk) → INSERT tailored_cvs (template 'classic', ghi created_at).
// Mỗi (profileId, jobId) tạo mới tự do — mỗi lần gọi là một bản ghi mới có dấu thời gian.

import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin, parseJsonBody } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { parseCVProfile } from '@/lib/schemas/profile';
import { parseStringArray } from '@/lib/json';
import type { TailoredCV } from '@/lib/schemas/tailored';
import { tailorCvForJob } from '@/lib/llm/tailor-cv';
import { LlmError } from '@/lib/llm/client';

export const POST: APIRoute = async ({ request, locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);

  const parsed = await parseJsonBody<{ profileId?: unknown; jobId?: unknown }>(request);
  if (!parsed.ok) return parsed.response;
  const { profileId: profileIdRaw, jobId } = parsed.body;
  if (typeof jobId !== 'string') {
    return apiError(400, 'missing_jobId', 'Cần jobId (string).');
  }

  // profileId tuỳ chọn — thiếu thì dùng profile active (nhất quán với /api/match)
  let profileId = typeof profileIdRaw === 'string' ? profileIdRaw : null;
  if (!profileId) {
    const active = await env.DB.prepare('SELECT active_profile_id FROM users WHERE id = ?')
      .bind(user.id)
      .first<{ active_profile_id: string | null }>();
    profileId = active?.active_profile_id ?? null;
  }
  if (!profileId) {
    return apiError(400, 'no_profile', 'Chưa có CV — hãy tạo hồ sơ trước khi tạo CV tối ưu.');
  }

  // Owner check: profile phải thuộc user hiện tại (pattern như /api/cv/[id])
  const profileRow = await env.DB.prepare(
    'SELECT structured_json FROM profiles WHERE id = ? AND user_id = ?'
  )
    .bind(profileId, user.id)
    .first<{ structured_json: string }>();
  if (!profileRow) return apiError(404, 'profile_not_found', 'Không tìm thấy profile.');

  const profile = parseCVProfile(profileRow.structured_json);
  if (!profile) {
    return apiError(422, 'profile_invalid', 'Profile lưu trong DB không đọc được — hãy cập nhật hoặc tạo lại hồ sơ.');
  }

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

  const id = crypto.randomUUID();
  // content_json gói envelope { cv, provider } để trang preview hiển thị được
  // provider nào đã phục vụ (ADR-007) mà không cần đổi schema bảng.
  await env.DB.prepare(
    `INSERT INTO tailored_cvs (id, profile_id, job_id, content_json, template, created_at)
     VALUES (?, ?, ?, ?, 'classic', datetime('now'))`
  )
    .bind(id, profileId, jobId, JSON.stringify({ cv: tailored.cv, provider: tailored.provider }))
    .run();

  return Response.json({ id, cv: tailored.cv, provider: tailored.provider }, { status: 201 });
};
