// POST /api/admin/jobs/repair — endpoint bảo trì một lần: sửa text hỏng của các
// job remoteok ĐÃ LƯU trong D1 (description chứa "\n" literal + mojibake UTF-8→
// Latin-1; title/company/location chứa HTML entity — xem src/lib/text-repair.ts
// cho mô tả root cause). Chỉ ghi lại dòng thực sự đổi nên chạy lần 2 trả
// repaired=0 (idempotent). Guard như mọi admin API (adminApiGuard = cookie
// cvm_admin + assertSameOrigin, ADR-046/037).

import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError } from '@/lib/api';
import { ADMIN_SESSION_COOKIE } from '@/lib/auth/admin-session';
import { adminApiGuard } from '@/lib/admin/api';
import { repairRemoteOkMeta, repairRemoteOkText } from '@/lib/text-repair';

interface RemoteOkRow {
  id: string;
  title: string;
  company: string | null;
  location: string | null;
  description: string;
}

/** Chia đợt UPDATE nhỏ để không dồn một batch D1 quá lớn. */
const UPDATE_CHUNK = 50;

export const POST: APIRoute = async ({ request, url, cookies, locals }) => {
  const env = getEnv(locals);
  const guard = await adminApiGuard(env, cookies.get(ADMIN_SESSION_COOKIE)?.value, request, url);
  if (guard) return guard;

  try {
    const rows = await env.DB.prepare(
      `SELECT id, title, company, location, description FROM jobs WHERE source = 'remoteok'`
    ).all<RemoteOkRow>();
    const all = rows.results ?? [];

    const updates: D1PreparedStatement[] = [];
    for (const row of all) {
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
        continue; // đã sạch — không ghi lại (idempotent)
      }
      updates.push(
        env.DB.prepare(`UPDATE jobs SET title = ?, company = ?, location = ?, description = ? WHERE id = ?`)
          .bind(title, company, location, description, row.id)
      );
    }

    for (let i = 0; i < updates.length; i += UPDATE_CHUNK) {
      await env.DB.batch(updates.slice(i, i + UPDATE_CHUNK));
    }

    return Response.json({ repaired: updates.length, total: all.length });
  } catch (err) {
    console.error('[admin] repair remoteok jobs failed:', err);
    return apiError(500, 'repair_failed', 'Không sửa được text job remoteok. Hãy thử lại.');
  }
};
