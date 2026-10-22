import { z } from 'zod';

// Schema Ví tài liệu (ADR-056) — nguồn sự thật cho API /api/documents và các
// đọc D1 trong src/lib/documents.ts. KHÔNG có loại id_sensitive (ADR-053 mục 1:
// không làm KYC — UI upload cảnh báo "Không tải CCCD/hộ chiếu").

export const DOCUMENT_TYPES = ['cv', 'degree', 'certificate', 'portfolio', 'project', 'reference', 'other'] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

// Optional string: chấp nhận null/chuỗi rỗng → undefined (pattern schemas/wallet.ts)
const optionalString = z.preprocess(
  (v) => (v == null || String(v).trim() === '' ? undefined : String(v).trim()),
  z.string().optional()
);

const dateString = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'ngày theo dạng YYYY-MM-DD');

export const documentMetaSchema = z.object({
  type: z.enum(DOCUMENT_TYPES),
  title: z.string().trim().min(1, 'tiêu đề không để trống').max(200),
  // description ≤ 2.000 ký tự — chống nhét JD nguyên bài vào metadata (constraint #5)
  description: z.preprocess(
    (v) => (v == null || String(v).trim() === '' ? undefined : String(v).trim()),
    z.string().max(2000).optional()
  ),
  issuer: optionalString,
  issuedAt: dateString.optional(),
  expiresAt: dateString.optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(10).default([]),
});

/** PATCH cho phép sửa mọi trường metadata (type đổi được — giấy tờ gán nhầm). */
export const documentPatchSchema = documentMetaSchema.partial();

/** Evidence link từ mục ví (kỹ năng/chứng chỉ) sang tài liệu gốc. */
export const evidenceRefSchema = z
  .object({
    documentId: z.string().min(1),
    documentVersionId: z.string().optional(),
  })
  .strict();

export type DocumentMeta = z.infer<typeof documentMetaSchema>;
export type DocumentPatch = z.infer<typeof documentPatchSchema>;
export type EvidenceRef = z.infer<typeof evidenceRefSchema>;

// Trạng thái xác nhận kỹ năng (ADR-056) — dùng trong wallet_items kind 'skill'.
export const SKILL_SOURCES = ['extracted', 'user_confirmed'] as const;
export type SkillSource = (typeof SKILL_SOURCES)[number];
export const SKILL_LEVELS = ['beginner', 'intermediate', 'advanced'] as const;
export type SkillLevel = (typeof SKILL_LEVELS)[number];
