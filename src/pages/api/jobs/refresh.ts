import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { requireUser } from '@/lib/auth/session';
import { syncAll } from '@/ingest/sync';

// POST /api/jobs/refresh — nút "Làm mới" trên /jobs kích hoạt sync từ UI (US-05, ADR-031).
// Khác POST /api/jobs/sync (bảo vệ INGEST_TOKEN, dành cho ops/curl): browser không thể
// giữ secret nên route này auth bằng session cookie, nội bộ gọi lại syncAll — cùng một
// logic với cron worker, không nhân bản code.
// Chống spam: cooldown toàn cục 5 phút đọc từ sync_runs (sync là thao tác theo nguồn,
// không phải theo user) — trong cooldown trả { skipped: true, lastSyncAt } với 200.
// Run cuối cùng bị lỗi không tính vào cooldown để cho phép thử lại ngay.

const COOLDOWN_MS = 5 * 60 * 1000;

function parseD1Datetime(value: string): number {
  // datetime('now') của SQLite trả 'YYYY-MM-DD HH:MM:SS' theo UTC, không có múi giờ
  const ms = Date.parse(value.includes('T') ? value : `${value.replace(' ', 'T')}Z`);
  return Number.isNaN(ms) ? 0 : ms;
}

export const POST: APIRoute = async ({ locals }) => {
  const env = getEnv(locals);

  if (!requireUser(locals)) {
    return Response.json({ error: 'Cần đăng nhập để làm mới dữ liệu việc làm' }, { status: 401 });
  }

  const row = await env.DB.prepare(`SELECT MAX(finished_at) AS last FROM sync_runs WHERE status = 'ok'`).first<{
    last: string | null;
  }>();
  const lastSyncAt = row?.last ?? null;

  if (lastSyncAt && Date.now() - parseD1Datetime(lastSyncAt) < COOLDOWN_MS) {
    return Response.json({ skipped: true, lastSyncAt });
  }

  const results = await syncAll(env);
  return Response.json({ skipped: false, results });
};
