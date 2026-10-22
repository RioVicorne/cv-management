import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { allowUserAction } from '@/lib/auth/rate-limit';
import { createDocument, listDocuments } from '@/lib/documents';
import { DOCUMENT_TYPES, type DocumentType } from '@/lib/schemas/document';

// ADR-056: Ví tài liệu — upload (multipart) + danh sách. Ownership ràng buộc
// user_id trong service; upload rate limit 10 lượt/15 phút/user.

const UPLOAD_ATTEMPT_LIMIT = 10;

export const POST: APIRoute = async ({ request, locals, url }) => {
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
  if (!(file instanceof File)) {
    return apiError(400, 'missing_file', 'Thiếu file tài liệu.');
  }
  const metaRaw = formData.get('meta');
  let meta: unknown;
  if (typeof metaRaw === 'string' && metaRaw.trim() !== '') {
    try {
      meta = JSON.parse(metaRaw);
    } catch {
      return apiError(400, 'invalid_json', 'Trường meta phải là JSON hợp lệ.');
    }
  } else {
    // cho phép gửi các trường phẳng thay vì JSON gộp
    meta = {
      type: str(formData.get('type')),
      title: str(formData.get('title')),
      description: str(formData.get('description')),
      issuer: str(formData.get('issuer')),
      issuedAt: str(formData.get('issuedAt')),
      expiresAt: str(formData.get('expiresAt')),
      tags: str(formData.get('tags')) ? str(formData.get('tags'))!.split(',').map((t) => t.trim()).filter(Boolean) : [],
    };
  }

  const result = await createDocument(env.DB, env.STORAGE, user.id, meta, file);
  if (!result.ok) {
    return apiError(result.status, result.code, result.message, result.issues ? { issues: result.issues } : undefined);
  }
  return Response.json({ ok: true, id: result.data.id, versionId: result.data.versionId }, { status: 201 });
};

function str(value: FormDataEntryValue | null): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

export const GET: APIRoute = async ({ locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  const env = getEnv(locals);

  const typeParam = url.searchParams.get('type');
  let type: DocumentType | undefined;
  if (typeParam) {
    if (!(DOCUMENT_TYPES as readonly string[]).includes(typeParam)) {
      return apiError(400, 'invalid_type', 'Loại tài liệu không hợp lệ.');
    }
    type = typeParam as DocumentType;
  }
  const limitParam = Number(url.searchParams.get('limit') ?? '50');
  const offsetParam = Number(url.searchParams.get('offset') ?? '0');

  const documents = await listDocuments(env.DB, user.id, {
    type,
    limit: Number.isInteger(limitParam) ? limitParam : 50,
    offset: Number.isInteger(offsetParam) && offsetParam >= 0 ? offsetParam : 0,
  });
  return Response.json({ documents });
};
