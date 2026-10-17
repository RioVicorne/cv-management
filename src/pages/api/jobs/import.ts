import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { requireUser } from '@/lib/auth/session';
import { parseManualImport } from '@/ingest/adapters/manual';
import { upsertJobs } from '@/ingest/normalize';

// POST /api/jobs/import — import thủ công JSON/CSV (FDD 2.4, US-04), cần đăng nhập.
// Body: { format: 'json' | 'csv', data: string }.
// Dòng lỗi KHÔNG chặn các dòng hợp lệ: vẫn upsert phần hợp lệ rồi trả kèm danh sách lỗi.

export const POST: APIRoute = async ({ locals, request }) => {
  const user = requireUser(locals);
  if (!user) {
    return Response.json({ error: 'Cần đăng nhập để import job' }, { status: 401 });
  }

  const env = getEnv(locals);

  let body: { format?: unknown; data?: unknown };
  try {
    body = (await request.json()) as { format?: unknown; data?: unknown };
  } catch {
    return Response.json({ error: 'Body phải là JSON' }, { status: 400 });
  }

  const format = typeof body.format === 'string' ? body.format.toLowerCase() : '';
  if (format !== 'json' && format !== 'csv') {
    return Response.json({ error: "format phải là 'json' hoặc 'csv'" }, { status: 400 });
  }
  if (typeof body.data !== 'string' || body.data.trim() === '') {
    return Response.json({ error: 'data phải là chuỗi nội dung JSON/CSV không rỗng' }, { status: 400 });
  }

  // format chỉ dùng để kiểm tra hợp lệ — parseManualImport tự nhận diện JSON/CSV
  void format;
  const { jobs, errors } = parseManualImport(body.data);
  if (jobs.length === 0) {
    return Response.json(
      { fetched: 0, inserted: 0, errors, message: 'Không có dòng hợp lệ nào được import' },
      { status: 422 },
    );
  }

  try {
    const upsert = await upsertJobs(env.DB, jobs);
    return Response.json({ fetched: upsert.fetched, inserted: upsert.inserted, errors });
  } catch (err) {
    console.error(`[import] upsert lỗi: ${err instanceof Error ? err.message : String(err)}`);
    return Response.json({ error: 'Ghi dữ liệu vào DB thất bại' }, { status: 500 });
  }
};
