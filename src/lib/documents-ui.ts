// Meta hiển thị Ví tài liệu (ADR-056) — thuần UI, không đụng D1. Pattern giống
// wallet-ui.ts: cả trang SSR lẫn island import nhẹ.
import type { DocumentType } from '@/lib/schemas/document';

export interface DocumentTypeMeta {
  type: DocumentType;
  label: string;
  description: string;
}

export const DOCUMENT_TYPE_META: readonly DocumentTypeMeta[] = [
  { type: 'cv', label: 'CV', description: 'Bản CV gốc dạng file — dùng để trích xuất và đối chiếu.' },
  { type: 'degree', label: 'Bằng cấp', description: 'Bằng tốt nghiệp, chứng nhận hoàn thành khoá học.' },
  { type: 'certificate', label: 'Chứng chỉ', description: 'Chứng chỉ nghề nghiệp (AWS, PMP, IELTS…).' },
  { type: 'portfolio', label: 'Portfolio', description: 'Bộ sưu tập tác phẩm, thiết kế, bài viết.' },
  { type: 'project', label: 'Dự án', description: 'Tài liệu mô tả dự án đã làm.' },
  { type: 'reference', label: 'Thư giới thiệu', description: 'Thư xác nhận từ đồng nghiệp, quản lý.' },
  { type: 'other', label: 'Khác', description: 'Giấy tờ khác không thuộc nhóm trên.' },
];

export function documentTypeMeta(type: string): DocumentTypeMeta {
  return DOCUMENT_TYPE_META.find((m) => m.type === type) ?? DOCUMENT_TYPE_META[DOCUMENT_TYPE_META.length - 1];
}

export const DOCUMENT_ACCEPT = '.pdf,.docx,.png,.jpg,.jpeg';
export const DOCUMENT_NO_SENSITIVE_NOTE = 'Không tải CCCD, hộ chiếu hay giấy tờ nhạy cảm lên đây — ví chỉ dành cho giấy tờ nghề nghiệp.';

export function fmtBytes(bytes: number | null | undefined): string {
  if (bytes == null) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Ngày còn lại tới hạn (đếm ngày tròn); quá khứ → số âm. */
export function daysUntil(dateIso: string | null | undefined): number | null {
  if (!dateIso) return null;
  const target = new Date(`${String(dateIso).slice(0, 10)}T00:00:00Z`).getTime();
  if (Number.isNaN(target)) return null;
  const today = new Date(); 
  const start = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  return Math.round((target - start) / 86_400_000);
}

export type ExpiryStatus = 'ok' | 'warn' | 'bad' | null;

/** Trạng thái hạn của giấy tờ: null = không có ngày hạn (không hiển thị). */
export function expiryStatus(expiresAt: string | null | undefined): ExpiryStatus {
  const days = daysUntil(expiresAt);
  if (days == null) return null;
  if (days < 0) return 'bad';
  if (days <= 60) return 'warn';
  return 'ok';
}

export const EXPIRY_LABEL: Record<Exclude<ExpiryStatus, null>, string> = {
  ok: 'Còn hạn',
  warn: 'Sắp hết hạn',
  bad: 'Đã hết hạn',
};
