// Service tầng profile (D1) — dùng chung cho các API route: resolve active profile,
// kiểm tra sở hữu, parse structured_json. Trước đây bộ ba "resolve → owner check →
// parse" bị copy-paste trong match/tailor/roadmap (review P2-1).

import { parseCVProfile, type CVProfile } from '@/lib/schemas/profile';

export async function getActiveProfileId(db: D1Database, userId: string): Promise<string | null> {
  const row = await db
    .prepare('SELECT active_profile_id FROM users WHERE id = ?')
    .bind(userId)
    .first<{ active_profile_id: string | null }>();
  return row?.active_profile_id ?? null;
}

/** Thông tin vận hành của profile thuộc sở hữu (đổi tên/xóa/quyết định active). */
export async function getOwnedProfile(
  db: D1Database,
  userId: string,
  profileId: string
): Promise<{ file_key: string | null; active: boolean } | null> {
  const row = await db
    .prepare(
      `SELECT p.file_key, (u.active_profile_id = p.id) AS active
       FROM profiles p JOIN users u ON u.id = p.user_id
       WHERE p.id = ? AND p.user_id = ?`
    )
    .bind(profileId, userId)
    .first<{ file_key: string | null; active: number }>();
  return row ? { file_key: row.file_key, active: !!row.active } : null;
}

export type OwnedProfileResult =
  | { ok: true; profileId: string; profile: CVProfile }
  | { ok: false; status: number; code: string; message: string };

/**
 * Resolve profileId (thiếu → active profile) + owner check + parse structured_json.
 * Lỗi trả { ok: false, status, code, message } theo envelope ADR-037 — route chỉ việc
 * chuyển thành Response.
 */
export async function getOwnedParsedProfile(
  db: D1Database,
  userId: string,
  profileId: string | null
): Promise<OwnedProfileResult> {
  let resolved = profileId;
  if (!resolved) {
    resolved = await getActiveProfileId(db, userId);
    if (!resolved) {
      return { ok: false, status: 400, code: 'no_profile', message: 'Chưa có CV — hãy tạo hồ sơ trước.' };
    }
  }
  const row = await db
    .prepare('SELECT id, structured_json FROM profiles WHERE id = ? AND user_id = ?')
    .bind(resolved, userId)
    .first<{ id: string; structured_json: string }>();
  if (!row) {
    return { ok: false, status: 404, code: 'profile_not_found', message: 'Không tìm thấy profile.' };
  }
  const profile = parseCVProfile(row.structured_json);
  if (!profile) {
    return {
      ok: false,
      status: 422,
      code: 'profile_invalid',
      message: 'Profile lưu trong DB không đọc được — hãy tạo lại hồ sơ.',
    };
  }
  return { ok: true, profileId: row.id, profile };
}
