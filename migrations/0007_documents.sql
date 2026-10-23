-- ADR-056: Ví tài liệu Phase 1 — lớp file gốc tách khỏi wallet_items (hybrid).
-- documents = metadata giấy tờ; document_versions = mỗi lần upload một version
-- (file ở R2 key users/{user_id}/{uuid} — bản backfill giữ nguyên prefix cvs/);
-- audit_logs = ghi upload/view/download/delete/purge (KHÔNG FK documents để dòng
-- audit sống sót qua purge). Không có loại id_sensitive (ADR-053 mục 1 — không KYC).

CREATE TABLE documents (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('cv','degree','certificate','portfolio','project','reference','other')),
  title TEXT NOT NULL,
  description TEXT,
  issuer TEXT,
  issued_at TEXT,
  expires_at TEXT,
  tags_json TEXT NOT NULL DEFAULT '[]',
  current_version_id TEXT,          -- FK mềm sang document_versions (set sau insert đầu)
  source_profile_id TEXT,           -- con trỏ truy vết backfill từ profiles; cố ý KHÔNG FK
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT                   -- soft delete; purge xóa hẳn row
);
CREATE INDEX idx_documents_user ON documents(user_id, type) WHERE deleted_at IS NULL;
CREATE INDEX idx_documents_expiry ON documents(user_id, expires_at) WHERE deleted_at IS NULL AND expires_at IS NOT NULL;

CREATE TABLE document_versions (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  r2_key TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size_bytes INTEGER,               -- NULL-able: backfill legacy không có (ADR-056)
  sha256 TEXT,                      -- NULL-able: như trên; upload mới luôn ghi
  extracted_text TEXT,              -- CHỈ phần text đã trích — LLM không bao giờ nhận file gốc
  version_no INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(document_id, version_no)
);
CREATE INDEX idx_document_versions_doc ON document_versions(document_id, version_no DESC);

CREATE TABLE audit_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  action TEXT NOT NULL,             -- document_upload | document_view | document_download | document_delete | document_purge | skill_confirm | …
  entity_type TEXT NOT NULL,        -- document | document_version | wallet_item | …
  entity_id TEXT NOT NULL,
  meta_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_audit_user_time ON audit_logs(user_id, created_at DESC);

-- Backfill MỘT LẦN: mỗi profile từng upload CV (file_key) thành 1 tài liệu type cv.
-- Idempotent theo chính định nghĩa migration (chạy đúng 1 lần).
INSERT INTO documents (id, user_id, type, title, source_profile_id, created_at, updated_at)
SELECT lower(hex(randomblob(16))), p.user_id, 'cv',
       COALESCE(NULLIF(p.file_name, ''), 'CV gốc'), p.id, p.created_at, p.updated_at
FROM profiles p
WHERE p.file_key IS NOT NULL;

INSERT INTO document_versions (id, document_id, r2_key, file_name, mime, version_no, created_at)
SELECT lower(hex(randomblob(16))), d.id, p.file_key, COALESCE(NULLIF(p.file_name, ''), 'CV'),
       CASE
         WHEN lower(p.file_name) LIKE '%.pdf' THEN 'application/pdf'
         WHEN lower(p.file_name) LIKE '%.docx' THEN 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
         WHEN lower(p.file_name) LIKE '%.txt' THEN 'text/plain'
         ELSE 'application/octet-stream'
       END,
       1, p.created_at
FROM documents d
JOIN profiles p ON p.id = d.source_profile_id
WHERE d.source_profile_id IS NOT NULL;

UPDATE documents
SET current_version_id = (
  SELECT v.id FROM document_versions v WHERE v.document_id = documents.id ORDER BY v.version_no DESC LIMIT 1
);
