import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError } from '@/lib/api';
import { timingSafeEqualString } from '@/lib/auth/codec';
import { parseManualImport } from '@/ingest/adapters/manual';
import { upsertJobs } from '@/ingest/normalize';

// POST /api/jobs/import — import thủ công JSON/CSV (FDD 2.4, US-04).
// ADR-048: khóa về ops — trước đây chỉ cần session user thường, nghĩa là bất kỳ ai
// đăng nhập cũng nhồi được job vào kho DÙNG CHUNG (vector planting JD giả/phishing
// cho user khác). Giờ bảo vệ bằng x-ingest-token như /api/jobs/sync (timing-safe);
// không còn requireUser/assertSameOrigin vì đây là route ops cho curl/tool.
// Body: { format: 'json' | 'csv', data: string }.
// Dòng lỗi KHÔNG chặn các dòng hợp lệ: vẫn upsert phần hợp lệ rồi trả kèm danh sách lỗi.

export const POST: APIRoute = async ({ locals, request }) => {
  const env = getEnv(locals);

  const token = request.headers.get('x-ingest-token');
  if (!env.INGEST_TOKEN || !token || !timingSafeEqualString(token, env.INGEST_TOKEN)) {
    return apiError(401, 'invalid_ingest_token', 'Token ingest không hợp lệ hoặc INGEST_TOKEN chưa cấu hình.');
  }

  let body: { format?: unknown; data?: unknown };
  try {
    body = (await request.json()) as { format?: unknown; data?: unknown };
  } catch {
    return apiError(400, 'invalid_json', 'Body phải là JSON hợp lệ.');
  }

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
