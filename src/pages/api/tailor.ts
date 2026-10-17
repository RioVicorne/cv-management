// POST /api/tailor — tạo CV tối ưu theo vị trí (FDD 5.1, US-10).
// requireUser (401) → owner check profile qua user_id → load job → LLM tier premium
// (ADR-007, tự fallback bulk) → INSERT tailored_cvs (template 'classic', ghi created_at).
// Mỗi (profileId, jobId) tạo mới tự do — mỗi lần gọi là một bản ghi mới có dấu thời gian.

import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { requireUser } from '@/lib/auth/session';
import { parseCVProfile } from '@/lib/schemas/profile';
import type { TailoredCV } from '@/lib/schemas/tailored';
import { tailorCvForJob } from '@/lib/llm/tailor-cv';
import { LlmError } from '@/lib/llm/client';

export const POST: APIRoute = async ({ request, locals }) => {
  const user = requireUser(locals);
  if (!user) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const env = getEnv(locals);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Body phải là JSON' }, { status: 400 });
  }
  const { profileId: profileIdRaw, jobId } = (body ?? {}) as {
    profileId?: unknown;
    jobId?: unknown;
  };
  if (typeof jobId !== 'string') {
    return Response.json({ error: 'Cần jobId (string)' }, { status: 400 });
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
    return Response.json({ error: 'no_profile', message: 'Chưa có CV — hãy upload CV trước.' }, { status: 400 });
  }

  // Owner check: profile phải thuộc user hiện tại (pattern như /api/cv/[id])
  const profileRow = await env.DB.prepare(
    'SELECT structured_json FROM profiles WHERE id = ? AND user_id = ?'
  )
    .bind(profileId, user.id)
    .first<{ structured_json: string }>();
  if (!profileRow) return Response.json({ error: 'profile_not_found' }, { status: 404 });

  const profile = parseCVProfile(profileRow.structured_json);
  if (!profile) {
    return Response.json(
      { error: 'profile_invalid', message: 'Profile lưu trong DB không đọc được — hãy cập nhật hoặc tải lại CV.' },
      { status: 422 }
    );
  }

  const jobRow = await env.DB.prepare('SELECT title, skills_json, description FROM jobs WHERE id = ?')
    .bind(jobId)
    .first<{ title: string; skills_json: string; description: string }>();
  if (!jobRow) return Response.json({ error: 'job_not_found' }, { status: 404 });

  let skills: string[] = [];
  try {
    const parsedSkills: unknown = JSON.parse(jobRow.skills_json);
    if (Array.isArray(parsedSkills)) {
      skills = parsedSkills.filter((s): s is string => typeof s === 'string');
    }
  } catch {
    // skills_json hỏng → coi như JD không liệt kê kỹ năng, vẫn tailor theo description
  }

  let tailored: { cv: TailoredCV; provider: string };
  try {
    tailored = await tailorCvForJob(env, {
      profile,
      job: { title: jobRow.title, skills, description: jobRow.description },
    });
  } catch (err) {
    if (err instanceof LlmError) {
      console.error('[tailor] LLM thất bại:', err.attempts);
      return Response.json({ error: 'llm_failed', detail: err.message }, { status: 502 });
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
