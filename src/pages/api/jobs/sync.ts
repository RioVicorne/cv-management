import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError } from '@/lib/api';
import { timingSafeEqualString } from '@/lib/auth/codec';
import type { JobSource } from '@/ingest/types';
import { JOB_SOURCES } from '@/ingest/types';
import { syncAll, syncSource } from '@/ingest/sync';

// POST /api/jobs/sync — chạy sync nguồn job bằng tay (US-05).
// Bảo vệ bằng header x-ingest-token so sánh timing-safe với env.INGEST_TOKEN
// (ADR-048; secret, xem .dev.vars.example).
// Route ops xác thực bằng token (curl/tool không có Origin) — KHÔNG assertSameOrigin.
// Body tùy chọn: { "source": "freelancer" | "vlance" | "remoteok" | "remotive" } —
// thiếu body → sync toàn bộ.

export const POST: APIRoute = async ({ locals, request }) => {
  const env = getEnv(locals);

  const token = request.headers.get('x-ingest-token');
  if (!env.INGEST_TOKEN || !token || !timingSafeEqualString(token, env.INGEST_TOKEN)) {
    return apiError(401, 'invalid_ingest_token', 'Token ingest không hợp lệ hoặc INGEST_TOKEN chưa cấu hình.');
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
      return apiError(400, 'manual_source', 'Nguồn manual không sync tự động — dùng POST /api/jobs/import.');
    }
    if (!(JOB_SOURCES as readonly string[]).includes(source)) {
      return apiError(400, 'invalid_source', `source không hợp lệ — phải là một trong: ${JOB_SOURCES.join(', ')}`);
    }
    // đã kiểm tra nằm trong JOB_SOURCES ở trên → cast về JobSource hợp lệ
    const result = await syncSource(env, source as JobSource);
    return Response.json({ results: [result] });
  }

  const results = await syncAll(env);
  return Response.json({ results });
};
