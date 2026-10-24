import { useRef, useState } from 'react';
import {
  ArrowDownToLineIcon,
  ChevronDownIcon,
  FileTextIcon,
  PaperclipIcon,
  TrashIcon,
} from 'lucide-react';

// Island Ví tài liệu (ADR-056): danh sách + lọc loại + tải lên (chọn file) + lịch sử
// phiên bản + xóa 2 tầng. Nghiệp vụ nằm ở /api/documents và src/lib/documents.ts —
// island chỉ giữ state hiển thị và gọi API theo envelope ADR-037.

import { Button } from '@/components/ui/button';
import StatusBadge from '@/components/shared/StatusBadge';
import {
  DOCUMENT_ACCEPT,
  DOCUMENT_NO_SENSITIVE_NOTE,
  DOCUMENT_TYPE_META,
  documentTypeMeta,
  expiryStatus,
  fmtBytes,
  EXPIRY_LABEL,
} from '@/lib/documents-ui';
import type { DocumentListItem, DocumentDetail } from '@/lib/documents';
import type { DocumentType } from '@/lib/schemas/document';

interface Props {
  initialDocuments: DocumentListItem[];
}

interface VersionRow {
  id: string;
  fileName: string;
  versionNo: number;
  sizeBytes: number | null;
  createdAt: string;
}

export default function DocumentBoard({ initialDocuments }: Props) {
  const [documents, setDocuments] = useState<DocumentListItem[]>(initialDocuments);
  const [filter, setFilter] = useState<DocumentType | 'all'>('all');
  const [uploadType, setUploadType] = useState<DocumentType>('cv');
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [versions, setVersions] = useState<Record<string, VersionRow[]>>({});
  const [armDeleteId, setArmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const visible = filter === 'all' ? documents : documents.filter((d) => d.type === filter);
  const typeCounts = new Map<DocumentType, number>();
  for (const d of documents) typeCounts.set(d.type, (typeCounts.get(d.type) ?? 0) + 1);

  async function refresh() {
    const res = await fetch('/api/documents', { headers: { Accept: 'application/json' } });
    if (res.ok) {
      const body = (await res.json()) as { documents: DocumentListItem[] };
      setDocuments(body.documents);
    }
  }

  async function upload(file: File) {
    setUploading(true);
    setNotice(null);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('meta', JSON.stringify({ type: uploadType, title: file.name.replace(/\.[^.]+$/, '') }));
      const res = await fetch('/api/documents', { method: 'POST', body: form });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        setNotice({ kind: 'error', text: body?.message ?? 'Tải lên thất bại — thử lại sau.' });
        return;
      }
      await refresh();
      setNotice({ kind: 'ok', text: `Đã lưu "${file.name}" vào ví.` });
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  }

  async function toggleVersions(id: string) {
    if (expandedId === id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(id);
    if (!versions[id]) {
      const res = await fetch(`/api/documents/${id}`, { headers: { Accept: 'application/json' } });
      if (res.ok) {
        const body = (await res.json()) as { document: DocumentDetail };
        setVersions((prev) => ({ ...prev, [id]: body.document.versions }));
      }
    }
  }

  async function remove(id: string, purge: boolean) {
    setBusyId(id);
    try {
      const res = await fetch(`/api/documents/${id}${purge ? '?purge=1' : ''}`, { method: 'DELETE' });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        setNotice({ kind: 'error', text: body?.message ?? 'Xóa thất bại.' });
        return;
      }
      setArmDeleteId(null);
      await refresh();
      setNotice({ kind: 'ok', text: purge ? 'Đã xóa vĩnh viễn tài liệu và file gốc.' : 'Đã bỏ tài liệu khỏi ví (có thể khôi phục bằng cách tải lại).' });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      {/* Tải lên — flush trên mobile theo constraint #12, panel chỉ ở md trở lên */}
      <section className="border-b border-border pb-4 md:rounded-lg md:border md:bg-card md:p-5">
        <div className="flex flex-col gap-3">
          <label className="block sm:max-w-72">
            <span className="folio-kicker mb-1 block">Phân loại hồ sơ đầu vào</span>
            <select className="select-native" value={uploadType} onChange={(e) => setUploadType(e.target.value as DocumentType)}>
              {DOCUMENT_TYPE_META.map((m) => (
                <option key={m.type} value={m.type}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>
          <input
            ref={fileInput}
            type="file"
            accept={DOCUMENT_ACCEPT}
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void upload(file);
            }}
          />
          {/* Vùng tiếp nhận: bấm để chọn file (Stitch ADR-061) */}
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInput.current?.click()}
            className="group flex cursor-pointer flex-col items-center justify-center rounded-lg bg-muted/50 p-6 text-center transition-colors hover:bg-muted sm:p-8 disabled:cursor-not-allowed disabled:opacity-70"
          >
            <span className="mb-3 grid size-12 place-items-center rounded-lg bg-card text-foreground shadow-sm transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
              <PaperclipIcon className="size-6" aria-hidden="true" />
            </span>
            <span className="text-[15px] font-semibold leading-6">
              {uploading ? 'Đang tải lên…' : 'Bấm để chọn file từ thiết bị'}
            </span>
            <span className="mt-1 max-w-md text-[13px] leading-5 text-muted-foreground">
              Định dạng hỗ trợ: <strong className="font-medium text-foreground">PDF, DOCX, PNG, JPG</strong> — tối đa{' '}
              <span className="font-mono text-[11px]">10MB/tập tin</span>.
            </span>
          </button>
        </div>
        <p className="mt-2 text-xs leading-5 text-muted-foreground">{DOCUMENT_NO_SENSITIVE_NOTE}</p>
        {notice && (
          <p role="status" className={`mt-2 text-sm ${notice.kind === 'error' ? 'text-destructive' : 'text-foreground'}`}>
            {notice.text}
          </p>
        )}
      </section>

      {/* Lọc theo loại */}
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Lọc theo loại giấy tờ">
        <button
          type="button"
          onClick={() => setFilter('all')}
          className={`rounded px-3 py-1.5 text-[13px] font-medium transition-colors ${filter === 'all' ? 'bg-primary text-primary-foreground' : 'bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground'}`}
        >
          Tất cả <span className="ml-1 font-mono text-[10px] font-bold">{documents.length}</span>
        </button>
        {DOCUMENT_TYPE_META.filter((m) => (typeCounts.get(m.type) ?? 0) > 0).map((m) => (
          <button
            key={m.type}
            type="button"
            onClick={() => setFilter(m.type)}
            className={`rounded px-3 py-1.5 text-[13px] font-medium transition-colors ${filter === m.type ? 'bg-primary text-primary-foreground' : 'bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground'}`}
          >
            {m.label} <span className="ml-1 font-mono text-[10px] font-bold">{typeCounts.get(m.type)}</span>
          </button>
        ))}
      </div>

      {/* Danh sách */}
      {visible.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border bg-card p-6 text-center text-sm text-muted-foreground">
          Chưa có tài liệu nào — tải lên CV, bằng cấp, chứng chỉ để dùng làm bằng chứng khi đối chiếu.
        </p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">
          {visible.map((doc) => {
            const expiry = expiryStatus(doc.expiresAt);
            return (
              <li key={doc.id} className="p-4 sm:px-5">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <span className="grid size-9 shrink-0 place-items-center rounded-md border border-border bg-muted/40 text-muted-foreground">
                    <FileTextIcon className="size-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-foreground">{doc.title}</span>
                    <span className="mt-0.5 block font-mono text-[10px] text-muted-foreground">
                      {documentTypeMeta(doc.type).label}
                      {doc.issuer ? ` · ${doc.issuer}` : ''}
                      {doc.sizeBytes != null ? ` · ${fmtBytes(doc.sizeBytes)}` : ''}
                      {` · ${doc.versionCount} phiên bản`}
                    </span>
                  </span>
                  {expiry && (
                    <StatusBadge status={expiry}>
                      {EXPIRY_LABEL[expiry]}
                      {doc.expiresAt ? ` · ${String(doc.expiresAt).slice(0, 10)}` : ''}
                    </StatusBadge>
                  )}
                  <div className="flex items-center gap-1">
                    <a
                      href={`/api/documents/${doc.id}/download`}
                      className="inline-flex size-8 items-center justify-center rounded-md border border-border text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground"
                      aria-label={`Tải xuống ${doc.title}`}
                    >
                      <ArrowDownToLineIcon className="size-4" aria-hidden="true" />
                    </a>
                    <button
                      type="button"
                      onClick={() => void toggleVersions(doc.id)}
                      aria-expanded={expandedId === doc.id}
                      aria-label={`Lịch sử phiên bản của ${doc.title}`}
                      className="inline-flex size-8 items-center justify-center rounded-md border border-border text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground"
                    >
                      <ChevronDownIcon className={`size-4 transition-transform ${expandedId === doc.id ? 'rotate-180' : ''}`} aria-hidden="true" />
                    </button>
                    {armDeleteId === doc.id ? (
                      <span className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={busyId === doc.id}
                          onClick={() => void remove(doc.id, true)}
                          className="rounded-md bg-destructive px-2.5 py-1 text-xs font-semibold text-white hover:opacity-90"
                        >
                          Xóa vĩnh viễn?
                        </button>
                        <button type="button" onClick={() => setArmDeleteId(null)} className="rounded-md px-2 py-1 text-xs text-muted-foreground hover:text-foreground">
                          Thôi
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setArmDeleteId(doc.id)}
                        aria-label={`Xóa ${doc.title}`}
                        className="inline-flex size-8 items-center justify-center rounded-md border border-border text-muted-foreground transition-colors hover:border-destructive/40 hover:text-destructive"
                      >
                        <TrashIcon className="size-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                {expandedId === doc.id && (
                  <div className="mt-3 rounded-md border border-border bg-muted/30 p-3">
                    {versions[doc.id] === undefined ? (
                      <p className="text-xs text-muted-foreground">Đang tải lịch sử phiên bản…</p>
                    ) : (versions[doc.id] ?? []).length === 0 ? (
                      <p className="text-xs text-muted-foreground">Chưa có phiên bản nào.</p>
                    ) : (
                      <ul className="space-y-1.5">
                        {(versions[doc.id] ?? []).map((v) => (
                          <li key={v.id} className="flex items-center gap-3 text-xs">
                            <span className="font-mono tabular-nums text-muted-foreground">v{v.versionNo}</span>
                            <span className="min-w-0 flex-1 truncate">{v.fileName}</span>
                            <span className="font-mono text-muted-foreground">{fmtBytes(v.sizeBytes)}</span>
                            <span className="font-mono text-muted-foreground">{String(v.createdAt).slice(0, 10)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
