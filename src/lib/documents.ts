// Service Ví tài liệu (ADR-056) — CRUD documents + document_versions + audit_logs.
// File gốc nằm ở R2 key users/{user_id}/{uuid} (bản backfill giữ prefix cvs/ cũ).
// Mọi hàm ràng buộc user_id ngay trong WHERE — user A không bao giờ đọc được
// tài liệu của user B kể cả khi biết id. Lớp API (src/pages/api/documents/)
// chỉ mỏng: auth + parse + gọi service.

import { documentMetaSchema, documentPatchSchema, type DocumentPatch, type DocumentType } from '@/lib/schemas/document';
import { timingSafeEqualString, toBase64Url } from '@/lib/auth/codec';

export const DOCUMENT_MAX_BYTES = 10 * 1024 * 1024; // 10MB (spec v2 / ADR-056)
export const DOWNLOAD_TOKEN_TTL_SECONDS = 300; // URL tải file ký ngắn hạn 5 phút

export type DocumentServiceResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; code: string; message: string; issues?: unknown };

export interface DocumentListItem {
  id: string;
  type: DocumentType;
  title: string;
  issuer: string | null;
  expiresAt: string | null;
  tags: string[];
  fileName: string | null;
  sizeBytes: number | null;
  versionCount: number;
  createdAt: string;
}

export interface DocumentVersionItem {
  id: string;
  fileName: string;
  mime: string;
  sizeBytes: number | null;
  versionNo: number;
  createdAt: string;
}

export interface DocumentDetail extends DocumentListItem {
  description: string | null;
  issuedAt: string | null;
  currentVersionId: string | null;
  updatedAt: string;
  versions: DocumentVersionItem[];
}

// ---------------------------------------------------------------------------
// MIME sniff theo magic bytes (ADR-056) — đuôi file chỉ là gợi ý, không phải
// bằng chứng. Trả mime chuẩn hoặc null nếu không nhận diện được loại được phép.
// Chấp nhận: PDF, DOCX, PNG, JPG.

const MAGIC = {
  pdf: [0x25, 0x50, 0x44, 0x46], // %PDF-
  png: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  jpg: [0xff, 0xd8, 0xff],
  zip: [0x50, 0x4b, 0x03, 0x04], // PK\x03\x04 (docx là zip)
} as const;

export const DOCUMENT_MIME_LABELS: Record<string, string> = {
  'application/pdf': 'PDF',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'DOCX',
  'image/png': 'PNG',
  'image/jpeg': 'JPG',
};

function startsWith(bytes: Uint8Array, magic: readonly number[]): boolean {
  if (bytes.length < magic.length) return false;
  return magic.every((b, i) => bytes[i] === b);
}

/** True khi buffer chứa chuỗi ASCII (dùng nhận diện docx = zip có mục word/). */
function containsAscii(bytes: Uint8Array, needle: string): boolean {
  const limit = Math.min(bytes.length, 512 * 1024); // nửa MB đầu đủ chứa bảng zip entry
  for (let i = 0; i <= limit - needle.length; i++) {
    let matched = true;
    for (let j = 0; j < needle.length; j++) {
      if (bytes[i + j] !== needle.charCodeAt(j)) {
        matched = false;
        break;
      }
    }
    if (matched) return true;
  }
  return false;
}

export function sniffMime(buffer: ArrayBuffer): string | null {
  const bytes = new Uint8Array(buffer);
  if (startsWith(bytes, MAGIC.pdf)) return 'application/pdf';
  if (startsWith(bytes, MAGIC.png)) return 'image/png';
  if (startsWith(bytes, MAGIC.jpg)) return 'image/jpeg';
  if (startsWith(bytes, MAGIC.zip) && (containsAscii(bytes, 'word/') || containsAscii(bytes, '[Content_Types].xml'))) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  return null;
}

// ---------------------------------------------------------------------------
// R2 + hash helpers

export function documentFileKey(userId: string): string {
  return `users/${userId}/${crypto.randomUUID()}`;
}

async function sha256HexBuffer(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

// ---------------------------------------------------------------------------
// Audit

export type AuditAction =
  | 'document_upload'
  | 'document_view'
  | 'document_download'
  | 'document_update'
  | 'document_delete'
  | 'document_purge'
  | 'skill_confirm';

export async function writeAudit(
  db: D1Database,
  userId: string,
  action: AuditAction,
  entityType: string,
  entityId: string,
  meta: Record<string, unknown> = {}
): Promise<void> {
  await db
    .prepare('INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, meta_json) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), userId, action, entityType, entityId, JSON.stringify(meta))
    .run();
}

// ---------------------------------------------------------------------------
// Đọc

function parseTags(tagsJson: string): string[] {
  try {
    const parsed = JSON.parse(tagsJson);
    return Array.isArray(parsed) ? parsed.filter((t): t is string => typeof t === 'string') : [];
  } catch {
    return [];
  }
}

export async function listDocuments(
  db: D1Database,
  userId: string,
  opts: { type?: DocumentType; limit?: number; offset?: number } = {}
): Promise<DocumentListItem[]> {
  const limit = Math.min(opts.limit ?? 50, 100);
  const offset = opts.offset ?? 0;
  const where = opts.type ? 'AND d.type = ?' : '';
  const binds: unknown[] = opts.type ? [userId, opts.type, limit, offset] : [userId, limit, offset];
  const { results } = await db
    .prepare(
      `SELECT d.id, d.type, d.title, d.issuer, d.expires_at, d.tags_json, d.created_at,
              v.file_name, v.size_bytes,
              (SELECT COUNT(*) FROM document_versions x WHERE x.document_id = d.id) AS version_count
       FROM documents d
       LEFT JOIN document_versions v ON v.id = d.current_version_id
       WHERE d.user_id = ? AND d.deleted_at IS NULL ${where}
       ORDER BY d.updated_at DESC
       LIMIT ? OFFSET ?`
    )
    .bind(...(binds as never[]))
    .all<{
      id: string;
      type: string;
      title: string;
      issuer: string | null;
      expires_at: string | null;
      tags_json: string;
      created_at: string;
      file_name: string | null;
      size_bytes: number | null;
      version_count: number;
    }>();
  return results.map((r) => ({
    id: r.id,
    type: r.type as DocumentType,
    title: r.title,
    issuer: r.issuer,
    expiresAt: r.expires_at,
    tags: parseTags(r.tags_json),
    fileName: r.file_name,
    sizeBytes: r.size_bytes,
    versionCount: r.version_count,
    createdAt: r.created_at,
  }));
}

/** Chi tiết + lịch sử version. Trả null khi không sở hữu (đủ cả 404 lẫn 403 semantics). */
export async function getOwnedDocument(db: D1Database, userId: string, documentId: string): Promise<DocumentDetail | null> {
  const row = await db
    .prepare(
      `SELECT d.*, v.file_name, v.size_bytes,
              (SELECT COUNT(*) FROM document_versions x WHERE x.document_id = d.id) AS version_count
       FROM documents d
       LEFT JOIN document_versions v ON v.id = d.current_version_id
       WHERE d.id = ? AND d.user_id = ? AND d.deleted_at IS NULL`
    )
    .bind(documentId, userId)
    .first<{
      id: string;
      type: string;
      title: string;
      description: string | null;
      issuer: string | null;
      issued_at: string | null;
      expires_at: string | null;
      tags_json: string;
      current_version_id: string | null;
      created_at: string;
      updated_at: string;
      file_name: string | null;
      size_bytes: number | null;
      version_count: number;
    }>();
  if (!row) return null;

  const { results: versions } = await db
    .prepare(
      'SELECT id, file_name, mime, size_bytes, version_no, created_at FROM document_versions WHERE document_id = ? ORDER BY version_no DESC'
    )
    .bind(documentId)
    .all<{ id: string; file_name: string; mime: string; size_bytes: number | null; version_no: number; created_at: string }>();

  return {
    id: row.id,
    type: row.type as DocumentType,
    title: row.title,
    description: row.description,
    issuer: row.issuer,
    issuedAt: row.issued_at,
    expiresAt: row.expires_at,
    tags: parseTags(row.tags_json),
    currentVersionId: row.current_version_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    fileName: row.file_name,
    sizeBytes: row.size_bytes,
    versionCount: row.version_count,
    versions: versions.map((v) => ({ id: v.id, fileName: v.file_name, mime: v.mime, sizeBytes: v.size_bytes, versionNo: v.version_no, createdAt: v.created_at })),
  };
}

/** Chứng chỉ sắp hết hạn trong `days` ngày tới — banner cảnh báo UI (ADR-056). */
export async function certificatesExpiringSoon(db: D1Database, userId: string, days = 60): Promise<DocumentListItem[]> {
  const { results } = await db
    .prepare(
      `SELECT d.id, d.type, d.title, d.issuer, d.expires_at, d.tags_json, d.created_at,
              v.file_name, v.size_bytes, 1 AS version_count
       FROM documents d
       LEFT JOIN document_versions v ON v.id = d.current_version_id
       WHERE d.user_id = ? AND d.type = 'certificate' AND d.deleted_at IS NULL
         AND d.expires_at IS NOT NULL
         AND date(d.expires_at) BETWEEN date('now') AND date('now', '+' || ? || ' days')
       ORDER BY d.expires_at ASC`
    )
    .bind(userId, days)
    .all<{
      id: string;
      type: string;
      title: string;
      issuer: string | null;
      expires_at: string | null;
      tags_json: string;
      created_at: string;
      file_name: string | null;
      size_bytes: number | null;
      version_count: number;
    }>();
  return results.map((r) => ({
    id: r.id,
    type: 'certificate' as DocumentType,
    title: r.title,
    issuer: r.issuer,
    expiresAt: r.expires_at,
    tags: parseTags(r.tags_json),
    fileName: r.file_name,
    sizeBytes: r.size_bytes,
    versionCount: r.version_count,
    createdAt: r.created_at,
  }));
}

// ---------------------------------------------------------------------------
// Ghi

export type UploadValidation =
  | { ok: true; mime: string; buffer: ArrayBuffer; sha256: string }
  | { ok: false; status: number; code: string; message: string };

/** Sniff + cap + hash một File trước khi ghi — dùng chung cho create và addVersion. */
export async function validateUploadFile(file: File): Promise<UploadValidation> {
  if (file.size === 0) return { ok: false, status: 400, code: 'file_empty', message: 'File rỗng.' };
  if (file.size > DOCUMENT_MAX_BYTES) {
    return { ok: false, status: 413, code: 'file_too_large', message: 'File quá lớn — tối đa 10MB.' };
  }
  const buffer = await file.arrayBuffer();
  const mime = sniffMime(buffer);
  if (!mime) {
    return {
      ok: false,
      status: 415,
      code: 'file_type_rejected',
      message: 'Chỉ nhận file PDF, DOCX, PNG hoặc JPG (nhận diện theo nội dung file).',
    };
  }
  return { ok: true, mime, buffer, sha256: await sha256HexBuffer(buffer) };
}

export async function createDocument(
  db: D1Database,
  storage: R2Bucket,
  userId: string,
  meta: unknown,
  file: File
): Promise<DocumentServiceResult<{ id: string; versionId: string }>> {
  const parsed = documentMetaSchema.safeParse(meta);
  if (!parsed.success) {
    return { ok: false, status: 400, code: 'meta_invalid', message: 'Thông tin tài liệu không hợp lệ.', issues: parsed.error.issues.slice(0, 5) };
  }
  const validated = await validateUploadFile(file);
  if (!validated.ok) return validated;

  const docId = crypto.randomUUID();
  const versionId = crypto.randomUUID();
  const r2Key = documentFileKey(userId);
  await storage.put(r2Key, validated.buffer, { httpMetadata: { contentType: validated.mime } });

  await db.batch([
    db
      .prepare(
        `INSERT INTO documents (id, user_id, type, title, description, issuer, issued_at, expires_at, tags_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        docId,
        userId,
        parsed.data.type,
        parsed.data.title,
        parsed.data.description ?? null,
        parsed.data.issuer ?? null,
        parsed.data.issuedAt ?? null,
        parsed.data.expiresAt ?? null,
        JSON.stringify(parsed.data.tags)
      ),
    db
      .prepare(
        `INSERT INTO document_versions (id, document_id, r2_key, file_name, mime, size_bytes, sha256, version_no)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
      )
      .bind(versionId, docId, r2Key, file.name || 'file', validated.mime, file.size, validated.sha256),
    db.prepare('UPDATE documents SET current_version_id = ? WHERE id = ?').bind(versionId, docId),
    db
      .prepare('INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, meta_json) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), userId, 'document_upload', 'document', docId, JSON.stringify({ versionId, mime: validated.mime, size: file.size })),
  ]);
  return { ok: true, data: { id: docId, versionId } };
}

export async function addDocumentVersion(
  db: D1Database,
  storage: R2Bucket,
  userId: string,
  documentId: string,
  file: File
): Promise<DocumentServiceResult<{ versionId: string; versionNo: number }>> {
  const doc = await db
    .prepare('SELECT id FROM documents WHERE id = ? AND user_id = ? AND deleted_at IS NULL')
    .bind(documentId, userId)
    .first<{ id: string }>();
  if (!doc) return { ok: false, status: 404, code: 'document_not_found', message: 'Không tìm thấy tài liệu.' };

  const validated = await validateUploadFile(file);
  if (!validated.ok) return validated;

  const next = await db
    .prepare('SELECT COALESCE(MAX(version_no), 0) + 1 AS next FROM document_versions WHERE document_id = ?')
    .bind(documentId)
    .first<{ next: number }>();
  const versionNo = next?.next ?? 1;
  const versionId = crypto.randomUUID();
  const r2Key = documentFileKey(userId);
  await storage.put(r2Key, validated.buffer, { httpMetadata: { contentType: validated.mime } });

  await db.batch([
    db
      .prepare(
        `INSERT INTO document_versions (id, document_id, r2_key, file_name, mime, size_bytes, sha256, version_no)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(versionId, documentId, r2Key, file.name || 'file', validated.mime, file.size, validated.sha256, versionNo),
    db.prepare('UPDATE documents SET current_version_id = ?, updated_at = datetime(\'now\') WHERE id = ?').bind(versionId, documentId),
    db
      .prepare('INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, meta_json) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), userId, 'document_upload', 'document', documentId, JSON.stringify({ versionId, versionNo, mime: validated.mime })),
  ]);
  return { ok: true, data: { versionId, versionNo } };
}

export async function updateDocumentMeta(
  db: D1Database,
  userId: string,
  documentId: string,
  patch: unknown
): Promise<DocumentServiceResult<{ id: string }>> {
  const doc = await db
    .prepare('SELECT id FROM documents WHERE id = ? AND user_id = ? AND deleted_at IS NULL')
    .bind(documentId, userId)
    .first<{ id: string }>();
  if (!doc) return { ok: false, status: 404, code: 'document_not_found', message: 'Không tìm thấy tài liệu.' };

  const parsed = documentPatchSchema.safeParse(patch);
  if (!parsed.success) {
    return { ok: false, status: 400, code: 'meta_invalid', message: 'Thông tin tài liệu không hợp lệ.', issues: parsed.error.issues.slice(0, 5) };
  }
  const p: DocumentPatch = parsed.data;
  const sets: string[] = ["updated_at = datetime('now')"];
  const binds: unknown[] = [];
  const col = (name: string, value: unknown) => {
    if (value !== undefined) {
      sets.push(`${name} = ?`);
      binds.push(value as string);
    }
  };
  col('type', p.type);
  col('title', p.title);
  col('description', p.description);
  col('issuer', p.issuer);
  col('issued_at', p.issuedAt);
  col('expires_at', p.expiresAt);
  if (p.tags !== undefined) {
    sets.push('tags_json = ?');
    binds.push(JSON.stringify(p.tags));
  }
  binds.push(documentId, userId);
  await db.prepare(`UPDATE documents SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`).bind(...(binds as never[])).run();
  await writeAudit(db, userId, 'document_update', 'document', documentId, { fields: Object.keys(parsed.data) });
  return { ok: true, data: { id: documentId } };
}

export async function softDeleteDocument(db: D1Database, userId: string, documentId: string): Promise<DocumentServiceResult<{ id: string }>> {
  const result = await db
    .prepare("UPDATE documents SET deleted_at = datetime('now'), updated_at = datetime('now') WHERE id = ? AND user_id = ? AND deleted_at IS NULL")
    .bind(documentId, userId)
    .run();
  if (result.meta.changes === 0) {
    return { ok: false, status: 404, code: 'document_not_found', message: 'Không tìm thấy tài liệu.' };
  }
  await writeAudit(db, userId, 'document_delete', 'document', documentId);
  return { ok: true, data: { id: documentId } };
}

/** Xóa vĩnh viễn: ghi audit TRƯỚC, xóa mọi object R2, rồi xóa rows (versions cascade). */
export async function purgeDocument(
  db: D1Database,
  storage: R2Bucket,
  userId: string,
  documentId: string
): Promise<DocumentServiceResult<{ id: string; deletedKeys: number }>> {
  const { results: versions } = await db
    .prepare(
      `SELECT v.r2_key FROM document_versions v
       JOIN documents d ON d.id = v.document_id
       WHERE v.document_id = ? AND d.user_id = ?`
    )
    .bind(documentId, userId)
    .all<{ r2_key: string }>();
  if (versions.length === 0) {
    // chưa từng có version hoặc không sở hữu — phân biệt qua sự tồn tại của document
    const doc = await db
      .prepare('SELECT id FROM documents WHERE id = ? AND user_id = ?')
      .bind(documentId, userId)
      .first();
    if (!doc) return { ok: false, status: 404, code: 'document_not_found', message: 'Không tìm thấy tài liệu.' };
  }

  await writeAudit(db, userId, 'document_purge', 'document', documentId, { versions: versions.length });
  const keys = versions.map((v) => v.r2_key);
  if (keys.length > 0) await storage.delete(keys);
  await db.prepare('DELETE FROM documents WHERE id = ? AND user_id = ?').bind(documentId, userId).run();
  return { ok: true, data: { id: documentId, deletedKeys: keys.length } };
}

// ---------------------------------------------------------------------------
// URL tải file ký HMAC ngắn hạn (ADR-056) — R2 binding không có presigned S3;
// route /file verify chữ ký rồi stream, không cần cookie.

async function hmacSign(secret: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  return toBase64Url(new Uint8Array(sig));
}

export async function signDownloadToken(
  secret: string,
  documentId: string,
  userId: string,
  ttlSeconds = DOWNLOAD_TOKEN_TTL_SECONDS
): Promise<{ exp: number; sig: string }> {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const sig = await hmacSign(secret, `${documentId}:${userId}:${exp}`);
  return { exp, sig };
}

export async function verifyDownloadToken(
  secret: string,
  documentId: string,
  userId: string,
  exp: string | null,
  sig: string | null
): Promise<boolean> {
  if (!exp || !sig) return false;
  const expNum = Number(exp);
  if (!Number.isInteger(expNum) || expNum < Math.floor(Date.now() / 1000)) return false;
  const expected = await hmacSign(secret, `${documentId}:${userId}:${exp}`);
  // so sánh timing-safe trên chuỗi base64url (codec hash trước khi so — an toàn
  // kể cả khi hai chuỗi khác độ dài)
  return timingSafeEqualString(sig, expected);
}
