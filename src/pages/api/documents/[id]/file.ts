import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError } from '@/lib/api';
import { getOwnedDocument, verifyDownloadToken } from '@/lib/documents';

// ADR-056 chặng 2: URL ký ngắn hạn — KHÔNG cần cookie (dùng cho tab mới / download
// manager). Chữ ký HMAC ràng documentId + userId + exp; ownership đã được kiểm ở
// chặng ký (/download), ở đây chỉ cần xác thực chữ ký rồi stream từ R2.

export const GET: APIRoute = async ({ params, url, locals }) => {
  const env = getEnv(locals);
  const secret = env.AUTH_SECRET;
  if (!secret) return apiError(503, 'download_unavailable', 'Chưa cấu hình AUTH_SECRET.');

  // sig chỉ hợp lệ cho một user cụ thể — tìm chủ sở hữu qua document, rồi verify
  // với chính user đó (không có session ở chặng này).
  const detail = await getOwnedDocumentByAnyOwner(env.DB, params.id!);
  if (!detail) return apiError(404, 'document_not_found', 'Không tìm thấy tài liệu.');

  const ok = await verifyDownloadToken(secret, detail.id, detail.userId, url.searchParams.get('exp'), url.searchParams.get('sig'));
  if (!ok) return apiError(403, 'download_forbidden', 'Liên kết tải xuống không hợp lệ hoặc đã hết hạn.');

  if (!detail.currentVersionR2Key) {
    return apiError(404, 'no_version', 'Tài liệu chưa có file nào.');
  }
  const object = await env.STORAGE.get(detail.currentVersionR2Key);
  if (!object) return apiError(404, 'object_missing', 'File không còn trong kho lưu trữ.');

  const safeName = detail.currentVersionFileName.replace(/[^\w.\- ]+/g, '_');
  return new Response(object.body, {
    headers: {
      'Content-Type': object.httpMetadata?.contentType ?? 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${safeName}"`,
      'Cache-Control': 'private, no-store',
    },
  });
};

/** Lấy r2_key version hiện tại + chủ sở hữu — CHỈ dùng sau khi verify sig thành công. */
async function getOwnedDocumentByAnyOwner(
  db: D1Database,
  documentId: string
): Promise<{ id: string; userId: string; currentVersionR2Key: string | null; currentVersionFileName: string } | null> {
  return db
    .prepare(
      `SELECT d.id, d.user_id, v.r2_key AS current_version_r2_key, COALESCE(v.file_name, 'file') AS current_version_file_name
       FROM documents d
       LEFT JOIN document_versions v ON v.id = d.current_version_id
       WHERE d.id = ? AND d.deleted_at IS NULL`
    )
    .bind(documentId)
    .first<{ id: string; user_id: string; current_version_r2_key: string | null; current_version_file_name: string }>()
    .then((r) =>
      r ? { id: r.id, userId: r.user_id, currentVersionR2Key: r.current_version_r2_key, currentVersionFileName: r.current_version_file_name } : null
    );
}
