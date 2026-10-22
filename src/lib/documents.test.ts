import { describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createAuthDb, wrapD1 } from '@/testing/d1';
import {
  addDocumentVersion,
  certificatesExpiringSoon,
  createDocument,
  getOwnedDocument,
  listDocuments,
  purgeDocument,
  sniffMime,
  softDeleteDocument,
  signDownloadToken,
  verifyDownloadToken,
  DOCUMENT_MAX_BYTES,
} from './documents';

const USER = 'u-doc';
const OTHER = 'u-other';
const SECRET = 'test-secret-0123456789abcdef';

/** R2Bucket mock — ghi lại key đã put/delete để assert purge/xóa vĩnh viễn. */
function mockStorage() {
  const putKeys: string[] = [];
  const deletedKeys: string[][] = [];
  const storage = {
    put: vi.fn(async (key: string) => {
      putKeys.push(key);
    }),
    delete: vi.fn(async (keys: string | string[]) => {
      deletedKeys.push(Array.isArray(keys) ? keys : [keys]);
    }),
  };
  return { storage: storage as unknown as R2Bucket, putKeys, deletedKeys };
}

async function seedUser(db: D1Database, id: string): Promise<void> {
  await db
    .prepare("INSERT INTO users (id, primary_auth_key, email, name, onboarded) VALUES (?, ?, ?, 'An', 1)")
    .bind(id, `google:${id}`, `${id}@example.com`)
    .run();
}

// Magic bytes thật cho sniff
const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, ...new Array(24).fill(0x20)]);
const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const jpgBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70]);
const docxBytes = new Uint8Array([
  0x50, 0x4b, 0x03, 0x04, 20, 0, 0, 0,
  ...Array.from('word/document.xml', (c) => c.charCodeAt(0)),
]);
const zipKhongWord = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0, 1, 2, 3]);

function file(bytes: Uint8Array, name: string, type = 'application/octet-stream'): File {
  return new File([bytes], name, { type });
}

describe('sniffMime — magic bytes, không tin đuôi file (ADR-056)', () => {
  it('nhận PDF/PNG/JPG/DOCX theo nội dung', () => {
    expect(sniffMime(pdfBytes.buffer)).toBe('application/pdf');
    expect(sniffMime(pngBytes.buffer)).toBe('image/png');
    expect(sniffMime(jpgBytes.buffer)).toBe('image/jpeg');
    expect(sniffMime(docxBytes.buffer)).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  });

  it('từ chối zip thường (không phải docx) và text trá hình .pdf', () => {
    expect(sniffMime(zipKhongWord.buffer)).toBeNull();
    expect(sniffMime(new TextEncoder().encode('đây là text thường').buffer)).toBeNull();
  });
});

describe('documents service — phân quyền theo user_id (ADR-056)', () => {
  it('create + list: user A tạo, A thấy, B không thấy', async () => {
    const db = createAuthDb();
    await seedUser(db, USER);
    await seedUser(db, OTHER);
    const { storage } = mockStorage();

    const created = await createDocument(db, storage, USER, { type: 'cv', title: 'CV chính', tags: ['it'] }, file(pdfBytes, 'cv.pdf'));
    expect(created).toMatchObject({ ok: true });

    const mine = await listDocuments(db, USER);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ title: 'CV chính', type: 'cv', versionCount: 1, tags: ['it'] });

    expect(await listDocuments(db, OTHER)).toHaveLength(0);
    // B biết id của A vẫn không đọc được chi tiết (ownership trong WHERE)
    expect(await getOwnedDocument(db, OTHER, (created as { data: { id: string } }).data.id)).toBeNull();
  });

  it('đuôi .pdf nhưng nội dung text → 415 file_type_rejected', async () => {
    const db = createAuthDb();
    await seedUser(db, USER);
    const { storage } = mockStorage();
    const result = await createDocument(db, storage, USER, { type: 'cv', title: 'Fake' }, file(new TextEncoder().encode('không phải pdf'), 'cv.pdf'));
    expect(result).toMatchObject({ ok: false, status: 415, code: 'file_type_rejected' });
  });

  it('file > 10MB → 413 file_too_large, không chạm storage', async () => {
    const db = createAuthDb();
    await seedUser(db, USER);
    const { storage } = mockStorage();
    const big = new File([new Uint8Array(DOCUMENT_MAX_BYTES + 1)], 'lon.pdf');
    const result = await createDocument(db, storage, USER, { type: 'cv', title: 'To' }, big);
    expect(result).toMatchObject({ ok: false, status: 413, code: 'file_too_large' });
    expect(storage.put).not.toHaveBeenCalled();
  });

  it('meta lệch schema (title rỗng, ngày sai định dạng) → 400 meta_invalid', async () => {
    const db = createAuthDb();
    await seedUser(db, USER);
    const { storage } = mockStorage();
    const bad = await createDocument(db, storage, USER, { type: 'cv', title: '  ' }, file(pdfBytes, 'cv.pdf'));
    expect(bad).toMatchObject({ ok: false, status: 400, code: 'meta_invalid' });
    const badDate = await createDocument(db, storage, USER, { type: 'certificate', title: 'AWS', expiresAt: '31/12/2026' }, file(pdfBytes, 'c.pdf'));
    expect(badDate).toMatchObject({ ok: false, status: 400, code: 'meta_invalid' });
  });

  it('addDocumentVersion: version_no tăng, current_version_id trỏ bản mới', async () => {
    const db = createAuthDb();
    await seedUser(db, USER);
    const { storage } = mockStorage();
    const created = (await createDocument(db, storage, USER, { type: 'cv', title: 'CV' }, file(pdfBytes, 'v1.pdf'))) as {
      data: { id: string };
    };
    const v2 = (await addDocumentVersion(db, storage, USER, created.data.id, file(pngBytes, 'v2.png'))) as {
      data: { versionNo: number };
    };
    expect(v2.data.versionNo).toBe(2);
    const detail = await getOwnedDocument(db, USER, created.data.id);
    expect(detail?.versionCount).toBe(2);
    expect(detail?.currentVersionId).toBe((v2 as { data: { versionId: string } }).data.versionId);
    // user khác không thêm version được vào tài liệu của A
    const otherAdd = await addDocumentVersion(db, storage, OTHER, created.data.id, file(pdfBytes, 'x.pdf'));
    expect(otherAdd).toMatchObject({ ok: false, status: 404 });
  });

  it('soft delete ẩn khỏi list; audit có document_delete; user khác không xóa được', async () => {
    const db = createAuthDb();
    await seedUser(db, USER);
    await seedUser(db, OTHER);
    const { storage } = mockStorage();
    const created = (await createDocument(db, storage, USER, { type: 'cv', title: 'CV' }, file(pdfBytes, 'a.pdf'))) as {
      data: { id: string };
    };
    expect(await softDeleteDocument(db, OTHER, created.data.id)).toMatchObject({ ok: false, status: 404 });
    expect(await softDeleteDocument(db, USER, created.data.id)).toMatchObject({ ok: true });
    expect(await listDocuments(db, USER)).toHaveLength(0);
    const audit = await db
      .prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'document_delete' AND entity_id = ?")
      .bind(created.data.id)
      .first<{ n: number }>();
    expect(audit?.n).toBe(1);
  });

  it('purge xóa MỌI object R2 của mọi version + rows; dòng audit sống sót', async () => {
    const db = createAuthDb();
    await seedUser(db, USER);
    const { storage, deletedKeys } = mockStorage();
    const created = (await createDocument(db, storage, USER, { type: 'cv', title: 'CV' }, file(pdfBytes, 'a.pdf'))) as {
      data: { id: string };
    };
    await addDocumentVersion(db, storage, USER, created.data.id, file(pngBytes, 'b.png'));

    const purged = await purgeDocument(db, storage, USER, created.data.id);
    expect(purged).toMatchObject({ ok: true, data: { deletedKeys: 2 } });
    expect(deletedKeys).toHaveLength(1);
    expect(deletedKeys[0]).toHaveLength(2);

    const rows = await db.prepare('SELECT COUNT(*) AS n FROM documents WHERE id = ?').bind(created.data.id).first<{ n: number }>();
    expect(rows?.n).toBe(0);
    const versions = await db.prepare('SELECT COUNT(*) AS n FROM document_versions WHERE document_id = ?').bind(created.data.id).first<{ n: number }>();
    expect(versions?.n).toBe(0);
    const audit = await db
      .prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'document_purge' AND entity_id = ?")
      .bind(created.data.id)
      .first<{ n: number }>();
    expect(audit?.n).toBe(1);
  });

  it('upload ghi audit document_upload đủ meta', async () => {
    const db = createAuthDb();
    await seedUser(db, USER);
    const { storage } = mockStorage();
    const created = (await createDocument(db, storage, USER, { type: 'degree', title: 'Bằng ĐH' }, file(pdfBytes, 'bang.pdf'))) as {
      data: { id: string };
    };
    const audit = await db
      .prepare("SELECT meta_json FROM audit_logs WHERE action = 'document_upload' AND entity_id = ?")
      .bind(created.data.id)
      .first<{ meta_json: string }>();
    expect(audit).not.toBeNull();
    expect(JSON.parse(audit!.meta_json)).toMatchObject({ mime: 'application/pdf' });
  });
});

describe('certificatesExpiringSoon — cửa sổ 60 ngày', () => {
  it('chứng chỉ hết hạn trong 60 ngày → cảnh báo; quá 60 ngày hoặc đã quá hạn → không', async () => {
    const db = createAuthDb();
    await seedUser(db, USER);
    const { storage } = mockStorage();
    await createDocument(db, storage, USER, { type: 'certificate', title: 'AWS SAA', expiresAt: isoInDays(30) }, file(pdfBytes, 'aws.pdf'));
    await createDocument(db, storage, USER, { type: 'certificate', title: 'PMP xa', expiresAt: isoInDays(90) }, file(pdfBytes, 'pmp.pdf'));
    await createDocument(db, storage, USER, { type: 'certificate', title: 'Đã quá hạn', expiresAt: isoInDays(-5) }, file(pdfBytes, 'old.pdf'));
    await createDocument(db, storage, USER, { type: 'cv', title: 'CV có expiresAt', expiresAt: isoInDays(10) }, file(pdfBytes, 'cv.pdf'));

    const expiring = await certificatesExpiringSoon(db, USER);
    expect(expiring.map((d) => d.title)).toEqual(['AWS SAA']);
  });
});

describe('download token HMAC ngắn hạn (ADR-056)', () => {
  it('sign → verify ok; sai sig / hết hạn / đổi documentId → false', async () => {
    const { exp, sig } = await signDownloadToken(SECRET, 'doc-1', USER);
    expect(await verifyDownloadToken(SECRET, 'doc-1', USER, String(exp), sig)).toBe(true);
    expect(await verifyDownloadToken(SECRET, 'doc-2', USER, String(exp), sig)).toBe(false); // đổi docId
    expect(await verifyDownloadToken(SECRET, 'doc-1', OTHER, String(exp), sig)).toBe(false); // đổi userId
    expect(await verifyDownloadToken('sai-secret', 'doc-1', USER, String(exp), sig)).toBe(false);

    const expired = await signDownloadToken(SECRET, 'doc-1', USER, -10);
    expect(await verifyDownloadToken(SECRET, 'doc-1', USER, String(expired.exp), expired.sig)).toBe(false);
  });
});

describe('migration 0007 backfill — CV gốc từ profiles.file_key', () => {
  it('mỗi profile có file_key thành 1 document cv + 1 version, current_version_id gắn đúng', () => {
    const sqlite = new DatabaseSync(':memory:');
    const dir = new URL('../../migrations/', import.meta.url);
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
      if (f >= '0007_documents.sql') break;
      sqlite.exec(readFileSync(new URL(f, dir), 'utf8'));
    }
    sqlite
      .prepare("INSERT INTO users (id, primary_auth_key, email, name, onboarded) VALUES ('u-bf', 'google:bf', 'bf@x.test', 'Bf', 1)")
      .run();
    sqlite
      .prepare("INSERT INTO profiles (id, user_id, file_key, file_name, raw_text, structured_json) VALUES ('p-bf', 'u-bf', 'cvs/u-bf/abc.pdf', 'CVNhap.pdf', 'raw', '{}')")
      .run();
    sqlite.exec(readFileSync(new URL('0007_documents.sql', dir), 'utf8'));

    const db = wrapD1(sqlite);
    const docs = listDocumentsSync(sqlite);
    expect(docs).toHaveLength(1);
    expect(docs[0].title).toBe('CVNhap.pdf');
    expect(docs[0].type).toBe('cv');
    const version = sqlite
      .prepare('SELECT r2_key, mime, version_no FROM document_versions')
      .get() as { r2_key: string; mime: string; version_no: number };
    expect(version).toMatchObject({ r2_key: 'cvs/u-bf/abc.pdf', mime: 'application/pdf', version_no: 1 });
    const current = sqlite.prepare('SELECT current_version_id FROM documents').get() as { current_version_id: string };
    const versionId = sqlite.prepare('SELECT id FROM document_versions').get() as { id: string };
    expect(current.current_version_id).toBe(versionId.id);

    // service đọc được bản backfill qua D1 wrapper
    return listDocuments(db, 'u-bf').then((rows) => expect(rows[0].versionCount).toBe(1));
  });
});

function isoInDays(days: number): string {
  const d = new Date(Date.now() + days * 86_400_000);
  return d.toISOString().slice(0, 10);
}

function listDocumentsSync(sqlite: DatabaseSync): Array<{ title: string; type: string }> {
  return sqlite.prepare('SELECT title, type FROM documents WHERE deleted_at IS NULL').all() as Array<{
    title: string;
    type: string;
  }>;
}
