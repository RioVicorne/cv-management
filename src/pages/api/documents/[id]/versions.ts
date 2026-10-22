import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { allowUserAction } from '@/lib/auth/rate-limit';
import { addDocumentVersion } from '@/lib/documents';

// ADR-056: thêm version mới cho tài liệu — cùng cap MIME/size với upload gốc,
// chung bucket rate limit doc-upload.

const UPLOAD_ATTEMPT_LIMIT = 10;

export const POST: APIRoute = async ({ params, request, locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);

  if (!(await allowUserAction(env.DB, 'doc-upload', user.id, UPLOAD_ATTEMPT_LIMIT))) {
    return apiError(429, 'rate_limited', 'Bạn đã tải lên quá nhiều tài liệu trong thời gian ngắn — thử lại sau ít phút.');
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return apiError(400, 'invalid_request', 'Yêu cầu phải là multipart/form-data.');
  }
  const file = formData.get('file');
  if (!(file instanceof File)) return apiError(400, 'missing_file', 'Thiếu file phiên bản mới.');

  const result = await addDocumentVersion(env.DB, env.STORAGE, user.id, params.id!, file);
  if (!result.ok) return apiError(result.status, result.code, result.message);
  return Response.json({ ok: true, versionId: result.data.versionId, versionNo: result.data.versionNo }, { status: 201 });
};
