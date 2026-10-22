import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { getOwnedDocument, signDownloadToken, writeAudit } from '@/lib/documents';

// ADR-056 chặng 1: session + ownership + audit → 302 sang URL ký HMAC ngắn hạn
// (/file?exp&sig). R2 binding không có presigned S3 nên stream qua worker là cách
// duy nhất không lộ object công khai.

export const GET: APIRoute = async ({ params, locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  const env = getEnv(locals);

  const detail = await getOwnedDocument(env.DB, user.id, params.id!);
  if (!detail) return apiError(404, 'document_not_found', 'Không tìm thấy tài liệu.');

  const secret = env.AUTH_SECRET;
  if (!secret) return apiError(503, 'download_unavailable', 'Chưa cấu hình AUTH_SECRET — không ký được liên kết tải xuống.');

  const { exp, sig } = await signDownloadToken(secret, detail.id, user.id);
  await writeAudit(env.DB, user.id, 'document_download', 'document', detail.id);

  const target = new URL(`/api/documents/${detail.id}/file`, url.origin);
  target.searchParams.set('exp', String(exp));
  target.searchParams.set('sig', sig);
  return Response.redirect(target.toString(), 302);
};
