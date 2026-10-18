import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin, parseJsonBody } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { parseManualImport } from '@/ingest/adapters/manual';
import { upsertJobs } from '@/ingest/normalize';

// POST /api/jobs/import — import thủ công JSON/CSV (FDD 2.4, US-04), cần đăng nhập.
// Body: { format: 'json' | 'csv', data: string }.
// Dòng lỗi KHÔNG chặn các dòng hợp lệ: vẫn upsert phần hợp lệ rồi trả kèm danh sách lỗi.

export const POST: APIRoute = async ({ locals, request, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');

  const env = getEnv(locals);

  const parsed = await parseJsonBody<{ format?: unknown; data?: unknown }>(request);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;

  const format = typeof body.format === 'string' ? body.format.toLowerCase() : '';
  if (format !== 'json' && format !== 'csv') {
    return apiError(400, 'invalid_format', "format phải là 'json' hoặc 'csv'.");
  }
  if (typeof body.data !== 'string' || body.data.trim() === '') {
    return apiError(400, 'invalid_data', 'data phải là chuỗi nội dung JSON/CSV không rỗng.');
  }

  // format chỉ dùng để kiểm tra hợp lệ — parseManualImport tự nhận diện JSON/CSV
  void format;
  const { jobs, errors } = parseManualImport(body.data);
  if (jobs.length === 0) {
    return Response.json(
      { error: 'no_valid_rows', message: 'Không có dòng hợp lệ nào được import.', fetched: 0, inserted: 0, errors },
      { status: 422 },
    );
  }

  try {
    const upsert = await upsertJobs(env.DB, jobs);
    return Response.json({ fetched: upsert.fetched, inserted: upsert.inserted, errors });
  } catch (err) {
    console.error(`[import] upsert lỗi: ${err instanceof Error ? err.message : String(err)}`);
    return apiError(500, 'db_failed', 'Ghi dữ liệu vào DB thất bại.');
  }
};
