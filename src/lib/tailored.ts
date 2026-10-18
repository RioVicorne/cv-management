// Service tầng tailored CV (D1) — lưu bản CV đã tối ưu kèm envelope { cv, provider }
// để trang preview hiển thị provider phục vụ (ADR-007) mà không cần đổi schema bảng.

import type { TailoredCV } from '@/lib/schemas/tailored';

export async function saveTailoredCv(
  db: D1Database,
  profileId: string,
  jobId: string,
  cv: TailoredCV,
  provider: string
): Promise<string> {
  const id = crypto.randomUUID();
  await db
    .prepare(
      `INSERT INTO tailored_cvs (id, profile_id, job_id, content_json, template, created_at)
       VALUES (?, ?, ?, ?, 'classic', datetime('now'))`
    )
    .bind(id, profileId, jobId, JSON.stringify({ cv, provider }))
    .run();
  return id;
}
