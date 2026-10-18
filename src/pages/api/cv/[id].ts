import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin, parseJsonBody } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { cvProfileSchema, parseCVProfile } from '@/lib/schemas/profile';
import { personalFileName, PERSONAL_FILE_NAME_PREFIX, profileToText } from '@/lib/profile-text';
import { deleteByKey } from '@/lib/r2';

async function getOwnedProfile(
  env: CloudflareEnv,
  userId: string,
  id: string
): Promise<{ file_key: string | null; active: boolean } | null> {
  const row = await env.DB.prepare(
    `SELECT p.file_key, (u.active_profile_id = p.id) AS active
     FROM profiles p JOIN users u ON u.id = p.user_id
     WHERE p.id = ? AND p.user_id = ?`
  )
    .bind(id, userId)
    .first<{ file_key: string | null; active: number }>();
  return row ? { file_key: row.file_key, active: !!row.active } : null;
}

export const GET: APIRoute = async ({ params, locals }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  const env = getEnv(locals);

  const row = await env.DB.prepare(
    'SELECT structured_json, raw_text, created_at FROM profiles WHERE id = ? AND user_id = ?'
  )
    .bind(params.id, user.id)
    .first<{ structured_json: string; raw_text: string; created_at: string }>();
  if (!row) return apiError(404, 'not_found', 'Không tìm thấy hồ sơ.');

  const profile = parseCVProfile(row.structured_json);
  if (!profile) return apiError(422, 'profile_invalid', 'Profile lưu trong DB không đọc được.');

  return Response.json({
    id: params.id,
    profile,
    rawText: row.raw_text,
    createdAt: row.created_at,
  });
};

// US-02 + US-16 (ADR-029): chỉnh sửa profile. structured_json và raw_text phải được
// sinh lại CÙNG LÚC (profileToText) để hai bản diễn đạt không lệch nhau. file_name
// chỉ tự đổi tên với hồ sơ onboarding (file_key NULL và tên đang theo mẫu
// "Hồ sơ cá nhân — …") — CV paste-text cũng có file_key NULL nên phải có guard LIKE.
export const PATCH: APIRoute = async ({ params, request, locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);

  const owned = await getOwnedProfile(env, user.id, params.id!);
  if (!owned) return apiError(404, 'not_found', 'Không tìm thấy hồ sơ.');

  const parsedBody = await parseJsonBody<{ profile?: unknown }>(request);
  if (!parsedBody.ok) return parsedBody.response;

  const parsed = cvProfileSchema.safeParse(parsedBody.body.profile);
  if (!parsed.success) {
    return apiError(400, 'profile_invalid', 'Hồ sơ không hợp lệ.', {
      issues: parsed.error.issues.slice(0, 5),
    });
  }

  const personalFileNameValue = personalFileName(parsed.data.fullName, user.name || user.email);
  await env.DB.prepare(
    `UPDATE profiles SET
       structured_json = ?,
       raw_text = ?,
       file_name = CASE
         WHEN file_key IS NULL AND (file_name IS NULL OR file_name LIKE ?) THEN ?
         ELSE file_name
       END,
       updated_at = datetime('now')
     WHERE id = ? AND user_id = ?`
  )
    .bind(
      JSON.stringify(parsed.data),
      profileToText(parsed.data),
      `${PERSONAL_FILE_NAME_PREFIX}%`,
      personalFileNameValue,
      params.id,
      user.id
    )
    .run();
  return Response.json({ ok: true, profile: parsed.data });
};

// US-03: xóa profile (cascade matches/roadmaps/tailored; xóa cả file R2)
export const DELETE: APIRoute = async ({ params, locals, request, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);

  const owned = await getOwnedProfile(env, user.id, params.id!);
  if (!owned) return apiError(404, 'not_found', 'Không tìm thấy hồ sơ.');

  await deleteByKey(env.STORAGE, owned.file_key);
  const result = await env.DB.prepare('DELETE FROM profiles WHERE id = ? AND user_id = ?')
    .bind(params.id, user.id)
    .run();
  return Response.json({ ok: result.success });
};
