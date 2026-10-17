import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import type { JobSource } from '@/ingest/types';
import { JOB_SOURCES } from '@/ingest/types';
import { syncAll, syncSource } from '@/ingest/sync';

// POST /api/jobs/sync — chạy sync nguồn job bằng tay (US-05).
// Bảo vệ bằng header x-ingest-token === env.INGEST_TOKEN (secret, xem .dev.vars.example).
// Body tùy chọn: { "source": "freelancer" | "vlance" | "remoteok" | "remotive" } —
// thiếu body → sync toàn bộ.

export const POST: APIRoute = async ({ locals, request }) => {
  const env = getEnv(locals);

  const token = request.headers.get('x-ingest-token');
  if (!env.INGEST_TOKEN || token !== env.INGEST_TOKEN) {
    return Response.json({ error: 'Token ingest không hợp lệ hoặc INGEST_TOKEN chưa cấu hình' }, { status: 401 });
  }

  let body: { source?: unknown } = {};
  try {
    body = (await request.json()) as { source?: unknown };
  } catch {
    // body rỗng/không phải JSON → sync tất cả (body là tùy chọn)
  }

  if (body.source !== undefined) {
    const source = String(body.source);
    if (source === 'manual') {
      return Response.json(
        { error: 'Nguồn manual không sync tự động — dùng POST /api/jobs/import' },
        { status: 400 },
      );
    }
    if (!(JOB_SOURCES as readonly string[]).includes(source)) {
      return Response.json(
        { error: `source không hợp lệ — phải là một trong: ${JOB_SOURCES.join(', ')}` },
        { status: 400 },
      );
    }
    // đã kiểm tra nằm trong JOB_SOURCES ở trên → cast về JobSource hợp lệ
    const result = await syncSource(env, source as JobSource);
    return Response.json({ results: [result] });
  }

  const results = await syncAll(env);
  return Response.json({ results });
};
