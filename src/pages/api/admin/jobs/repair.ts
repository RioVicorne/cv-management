// POST /api/admin/jobs/repair — endpoint bảo trì: sửa text hỏng của job remoteok
// ĐÃ LƯU trong D1 (description mojibake/\n literal; title/company/location HTML
// entity — xem src/lib/text-repair.ts). ADR-216 (audit run-2 F15): có LIMIT theo
// cursor + marker text_repaired_at (idempotent THẬT — chạy lại bỏ qua row đã sửa,
// không bóc thêm lớp entity trên row double-escaped như trước) + ghi audit
// 'job_repair' (mutation admin duy nhất từng lọt khỏi audit). Guard như mọi
// admin API (adminApiGuard = cookie cvm_admin + assertSameOrigin, ADR-046/037).

import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError } from '@/lib/api';
import { ADMIN_SESSION_COOKIE } from '@/lib/auth/admin-session';
import { adminActor, adminApiGuard } from '@/lib/admin/api';
import { writeAdminAudit } from '@/lib/admin/audit';
import { repairRemoteOkMeta, repairRemoteOkText } from '@/lib/text-repair';

interface RemoteOkRow {
  id: string;
  title: string;
  company: string | null;
  location: string | null;
  description: string;
}

/** Trang nhỏ để không dồn một batch D1 / bộ nhớ Worker (F15: trước đây SELECT toàn bộ). */
const PAGE_SIZE = 500;
/** Chia đợt UPDATE nhỏ để không dồn một batch D1 quá lớn. */
const UPDATE_CHUNK = 50;

export const POST: APIRoute = async ({ request, url, cookies, locals }) => {
  const env = getEnv(locals);
  const guard = await adminApiGuard(env, cookies.get(ADMIN_SESSION_COOKIE)?.value, request, url);
  if (guard) return guard;

  const cursor = url.searchParams.get('cursor'); // id job cuối của trang trước
  try {
    const rows = await env.DB.prepare(
      `SELECT id, title, company, location, description FROM jobs
       WHERE source = 'remoteok' AND text_repaired_at IS NULL AND id > ?
       ORDER BY id LIMIT ?`
    )
      .bind(cursor ?? '', PAGE_SIZE)
      .all<RemoteOkRow>();
    const page = rows.results ?? [];

    const updates: D1PreparedStatement[] = [];
    let repaired = 0;
    for (const row of page) {
      const title = repairRemoteOkMeta(row.title);
      const company = row.company === null ? null : repairRemoteOkMeta(row.company);
      const location = row.location === null ? null : repairRemoteOkMeta(row.location);
      const description = repairRemoteOkText(row.description);
      if (
        title === row.title &&
        company === row.company &&
        location === row.location &&
        description === row.description
      ) {
        // text sạch nhưng CHƯA đánh dấu → chỉ đánh dấu, không ghi lại nội dung
        updates.push(
          env.DB.prepare(`UPDATE jobs SET text_repaired_at = datetime('now') WHERE id = ?`).bind(row.id)
        );
        continue;
      }
      repaired++;
      updates.push(
        env.DB
          .prepare(
            `UPDATE jobs SET title = ?, company = ?, location = ?, description = ?, text_repaired_at = datetime('now') WHERE id = ?`
          )
          .bind(title, company, location, description, row.id)
      );
    }

    for (let i = 0; i < updates.length; i += UPDATE_CHUNK) {
      await env.DB.batch(updates.slice(i, i + UPDATE_CHUNK));
    }

    const nextCursor = page.length === PAGE_SIZE ? page[page.length - 1].id : null;
    await writeAdminAudit(env.DB, {
      actor: adminActor(env),
      action: 'job_repair',
      result: 'ok',
      reason: `Repair remoteok: sửa ${repaired}/${page.length} row trang này`,
      meta: { cursor: cursor ?? null, nextCursor, repaired },
    }).catch(() => {});

    return Response.json({ repaired, pageTotal: page.length, nextCursor });
  } catch (err) {
    console.error('[admin] repair remoteok jobs failed:', err);
    await writeAdminAudit(env.DB, {
      actor: adminActor(env),
      action: 'job_repair',
      result: 'error',
      reason: `Repair remoteok lỗi: ${(err as Error).message.slice(0, 200)}`,
      meta: { cursor: cursor ?? null },
    }).catch(() => {});
    return apiError(500, 'repair_failed', 'Không sửa được text job remoteok. Hãy thử lại.');
  }
};
