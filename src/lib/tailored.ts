// Service tầng tailored CV (D1) — lưu bản CV đã tối ưu kèm envelope { cv, provider }
// để trang preview hiển thị provider phục vụ (ADR-007) mà không cần đổi schema bảng.

import { tailoredCvSchema, type TailoredCV } from '@/lib/schemas/tailored';

export async function saveTailoredCv(
  db: D1Database,
  profileId: string,
  jobId: string,
  cv: TailoredCV,
  provider: string,
  inputHash?: string
): Promise<string> {
  const id = crypto.randomUUID();
  await db
    .prepare(
      `INSERT INTO tailored_cvs (id, profile_id, job_id, content_json, template, input_hash, created_at)
       VALUES (?, ?, ?, ?, 'classic', ?, datetime('now'))`
    )
    .bind(id, profileId, jobId, JSON.stringify({ cv, provider }), inputHash ?? null)
    .run();
  return id;
}

/**
 * Bản tailor tái sử dụng được: cùng input_hash (CV + JD + template + cache
 * version) tạo trong 24h qua — trả envelope {id, content_json} để route unwrap.
 */
export async function findReusableTailoredCv(
  db: D1Database,
  profileId: string,
  inputHash: string
): Promise<{ id: string; content_json: string } | null> {
  return db
    .prepare(
      `SELECT id, content_json FROM tailored_cvs
       WHERE profile_id = ? AND input_hash = ? AND created_at > datetime('now', '-24 hours')
       ORDER BY created_at DESC LIMIT 1`
    )
    .bind(profileId, inputHash)
    .first<{ id: string; content_json: string }>();
}

/**
 * Mở envelope content_json do /api/tailor ghi: { cv, provider }. Fallback bare
 * TailoredCV cho dữ liệu cũ. CV hỏng schema → cv: null (caller tự 404/empty-state).
 */
export function unwrapTailoredContent(json: string): { cv: TailoredCV | null; provider: string | null } {
  try {
    const parsed: unknown = JSON.parse(json);
    if (parsed && typeof parsed === 'object' && 'cv' in parsed) {
      const envelope = parsed as { cv?: unknown; provider?: unknown };
      const result = tailoredCvSchema.safeParse(envelope.cv);
      return {
        cv: result.success ? result.data : null,
        provider: typeof envelope.provider === 'string' ? envelope.provider : null,
      };
    }
    const result = tailoredCvSchema.safeParse(parsed);
    return { cv: result.success ? result.data : null, provider: null };
  } catch {
    return { cv: null, provider: null };
  }
}

export interface TailoredCvByJob {
  id: string;
  cv: TailoredCV | null;
  provider: string | null;
  createdAt: string;
}

/** CV tailored mới nhất của user (profile ACTIVE) cho 1 job — cho apply-brief thẻ kanban. */
export async function getTailoredCvByJob(
  db: D1Database,
  userId: string,
  jobId: string
): Promise<TailoredCvByJob | null> {
  const row = await db
    .prepare(
      `SELECT t.id, t.content_json, t.created_at
       FROM tailored_cvs t
       JOIN profiles p ON p.id = t.profile_id
       JOIN users u ON u.active_profile_id = p.id
       WHERE t.job_id = ? AND u.id = ?
       ORDER BY t.created_at DESC LIMIT 1`
    )
    .bind(jobId, userId)
    .first<{ id: string; content_json: string; created_at: string }>();
  if (!row) return null;
  return { id: row.id, createdAt: row.created_at, ...unwrapTailoredContent(row.content_json) };
}
