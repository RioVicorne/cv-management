import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin, parseJsonBody } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { getOwnedDocument, purgeDocument, softDeleteDocument, updateDocumentMeta, writeAudit } from '@/lib/documents';

// ADR-056: chi tiết / sửa metadata / xóa (soft mặc định, ?purge=1 xóa vĩnh viễn
// kèm object R2). Ownership nằm trong service — 404 chung cho "không có" lẫn "không phải của mình".

export const GET: APIRoute = async ({ params, locals }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  const env = getEnv(locals);

  const detail = await getOwnedDocument(env.DB, user.id, params.id!);
  if (!detail) return apiError(404, 'document_not_found', 'Không tìm thấy tài liệu.');
  await writeAudit(env.DB, user.id, 'document_view', 'document', detail.id);
  return Response.json({ document: detail });
};

export const PATCH: APIRoute = async ({ params, request, locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);

  const parsed = await parseJsonBody<Record<string, unknown>>(request);
  if (!parsed.ok) return parsed.response;
  const result = await updateDocumentMeta(env.DB, user.id, params.id!, parsed.body);
  if (!result.ok) return apiError(result.status, result.code, result.message, result.issues ? { issues: result.issues } : undefined);
  return Response.json({ ok: true, id: result.data.id });
};

export const DELETE: APIRoute = async ({ params, request, locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);

  if (url.searchParams.get('purge') === '1') {
    const result = await purgeDocument(env.DB, env.STORAGE, user.id, params.id!);
    if (!result.ok) return apiError(result.status, result.code, result.message);
    return Response.json({ ok: true, id: result.data.id, purged: true, deletedKeys: result.data.deletedKeys });
  }
  const result = await softDeleteDocument(env.DB, user.id, params.id!);
  if (!result.ok) return apiError(result.status, result.code, result.message);
  return Response.json({ ok: true, id: result.data.id, purged: false });
};
