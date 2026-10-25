import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  CheckIcon,
  ExternalLinkIcon,
  FileTextIcon,
  Loader2Icon,
  PrinterIcon,
  RotateCwIcon,
  SparklesIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import CvDocument from '@/components/board/CvDocument';
import type { BoardApplicationData } from '@/components/board/ApplicationBoard';
import type { TailoredCV } from '@/lib/schemas/tailored';
import { cn } from '@/lib/utils';

// Dialog "Chi tiết ứng tuyển" (ADR-080 khối Tiến độ): click thẻ kanban → mọi thứ
// cần để apply vị trí này — đối chiếu AI (đáp ứng/còn thiếu/lý do) + bản CV riêng
// render ngay trong panel kèm nút In (body.cv-printing cô lập vùng in, xem
// CvDocument). Dữ liệu qua GET /api/applications/:id (application + match + CV).

interface ApplyBrief {
  application: {
    id: string;
    jobId: string;
    note: string | null;
    jobTitle: string;
    jobCompany: string;
    jobUrl: string;
    score: number | null;
  };
  match: {
    id: string;
    score: number;
    matchedSkills: string[];
    missingSkills: string[];
    reasons: string;
  } | null;
  tailoredCv: {
    id: string;
    cv: TailoredCV | null;
    provider: string | null;
    createdAt: string;
  } | null;
}

interface ApplyBriefDialogProps {
  application: BoardApplicationData | null;
  onOpenChange: (open: boolean) => void;
}

function scorePillClass(score: number | null): string {
  if (score === null) return 'bg-muted text-muted-foreground';
  if (score >= 80) return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-400/15 dark:text-emerald-300';
  if (score >= 70) return 'bg-primary/10 text-primary';
  return 'bg-muted text-muted-foreground';
}

export default function ApplyBriefDialog({ application, onOpenChange }: ApplyBriefDialogProps) {
  const [brief, setBrief] = useState<ApplyBrief | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tailoring, setTailoring] = useState(false);
  // Mobile: 2 tab (desktop hiển thị cả hai cột) — mặc định đứng ở "Chuẩn bị".
  const [mobileTab, setMobileTab] = useState<'prep' | 'cv'>('prep');

  const open = application !== null;

  // Tải brief mỗi lần mở dialog (match/CV có thể đổi sau lần mở trước).
  useEffect(() => {
    if (!open || !application) return;
    let cancelled = false;
    setBrief(null);
    setError(null);
    setLoading(true);
    fetch(`/api/applications/${application.id}`)
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as ApplyBrief & { error?: string; message?: string };
        if (!res.ok) throw new Error(data.message ?? data.error ?? `Lỗi ${res.status}`);
        return data;
      })
      .then((data) => {
        if (!cancelled) setBrief(data);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError((err as Error).message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, application]);

  // In: beforeprint bật body.cv-printing khi có vùng CV (áp cả Ctrl+P), afterprint gỡ.
  useEffect(() => {
    const before = () => {
      if (document.querySelector('.cv-print-area')) document.body.classList.add('cv-printing');
    };
    const after = () => document.body.classList.remove('cv-printing');
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
      document.body.classList.remove('cv-printing');
    };
  }, []);

  async function loadBrief(id: string): Promise<void> {
    setError(null);
    try {
      const res = await fetch(`/api/applications/${id}`);
      const data = (await res.json().catch(() => ({}))) as ApplyBrief & { error?: string; message?: string };
      if (!res.ok) throw new Error(data.message ?? data.error ?? `Lỗi ${res.status}`);
      setBrief(data);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function generateCv(): Promise<void> {
    if (!application || tailoring) return;
    setTailoring(true);
    toast.info('Đang tạo CV riêng cho vị trí này…');
    try {
      const res = await fetch('/api/tailor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId: application.jobId }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        id?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok || !data.id) throw new Error(data.message ?? data.error ?? `Lỗi ${res.status}`);
      await loadBrief(application.id);
      toast.success('CV riêng đã sẵn sàng — có thể in ngay.');
    } catch (err) {
      toast.error(`Tạo CV thất bại: ${(err as Error).message}`);
    } finally {
      setTailoring(false);
    }
  }

  const app = application ?? undefined;
  const match = brief?.match ?? null;
  const tailored = brief?.tailoredCv ?? null;
  const matchedCount = match?.matchedSkills.length ?? 0;
  const missingCount = match?.missingSkills.length ?? 0;
  const matchTotal = matchedCount + missingCount;
  const fitPct = match && matchTotal > 0 ? Math.round((matchedCount / matchTotal) * 100) : null;
  const isReady = !!match && match.score >= 70;
  const score = match?.score ?? brief?.application.score ?? app?.score ?? null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[min(780px,92dvh)] w-[min(1120px,94vw)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-none">
        {app && (
          <>
            <div className="no-print flex items-start justify-between gap-3 border-b border-border px-4 py-3.5 sm:px-5">
              <div className="flex min-w-0 items-start gap-3">
                <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-secondary text-primary">
                  <FileTextIcon className="size-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                      Chi tiết ứng tuyển
                    </span>
                    {match && (
                      <span className={cn('folio-stamp font-bold', isReady ? 'stamp-success' : 'stamp-warning')}>
                        {isReady ? '[Đủ apply ngay]' : '[Cần bổ sung]'}
                      </span>
                    )}
                  </div>
                  <DialogTitle className="truncate text-[17px] font-bold leading-6 tracking-[-0.015em] text-foreground">
                    {app.jobTitle}
                  </DialogTitle>
                  <p className="truncate text-xs text-muted-foreground">{app.jobCompany}</p>
                </div>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-2">
                {score !== null && (
                  <span
                    className={cn(
                      'rounded-md px-2 py-1 font-mono text-[13px] font-bold tabular-nums',
                      scorePillClass(score)
                    )}
                    title={`Điểm phù hợp ${score}/100`}
                  >
                    {score}/100
                  </span>
                )}
                {app.jobUrl && (
                  <Button
                    variant="outline"
                    size="sm"
                    href={app.jobUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-8 gap-1.5 text-xs"
                  >
                    <ExternalLinkIcon className="size-3.5" />
                    <span>Apply / Xem tin gốc</span>
                  </Button>
                )}
              </div>
            </div>
            <DialogDescription className="sr-only">
              Chi tiết chuẩn bị ứng tuyển {app.jobTitle} tại {app.jobCompany}
            </DialogDescription>

            {/* Mobile: segmented 2 tab — desktop hiện cả hai cột */}
            <div className="no-print flex gap-1 border-b border-border px-4 py-2 md:hidden" role="tablist" aria-label="Phần chi tiết">
              {(
                [
                  ['prep', 'Chuẩn bị'],
                  ['cv', 'Bản CV'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={mobileTab === key}
                  onClick={() => setMobileTab(key)}
                  className={cn(
                    'flex-1 rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors',
                    mobileTab === key
                      ? 'bg-foreground font-semibold text-background'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="grid min-h-0 flex-1 md:grid-cols-[minmax(0,1fr)_minmax(0,430px)]">
              {/* ===== CỘT TRÁI: việc cần chuẩn bị ===== */}
              <section
                aria-label="Chuẩn bị ứng tuyển"
                className={cn(
                  'min-h-0 overflow-y-auto',
                  mobileTab !== 'prep' ? 'hidden md:block' : 'block'
                )}
              >
                {loading ? (
                  <div className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground">
                    <Loader2Icon className="size-4 animate-spin" /> Đang tải chi tiết…
                  </div>
                ) : error ? (
                  <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
                    <p className="text-sm text-muted-foreground">{error}</p>
                    <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => application && void loadBrief(application.id)}>
                      <RotateCwIcon className="size-3.5" /> Thử lại
                    </Button>
                  </div>
                ) : !match ? (
                  <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
                    <p className="text-sm font-medium text-foreground">Chưa có đối chiếu AI cho vị trí này</p>
                    <p className="max-w-sm text-xs text-muted-foreground">
                      Chạy đối chiếu ở khối Quyết định (/dashboard) để biết cần chuẩn bị kỹ năng gì, rồi quay lại đây.
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col">
                    {/* Đối chiếu tổng quan */}
                    <div className="border-b border-border px-4 py-4 sm:px-5">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                        Đối chiếu với Ví hồ sơ
                      </p>
                      {fitPct !== null && (
                        <div className="mt-2 flex items-center gap-3">
                          <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-muted">
                            <div
                              className={cn('h-full rounded-full', isReady ? 'bg-emerald-600 dark:bg-emerald-400' : 'bg-amber-500')}
                              style={{ width: `${fitPct}%` }}
                            />
                          </div>
                          <span className="shrink-0 font-mono text-xs font-bold tabular-nums text-foreground">
                            {fitPct}% kỹ năng
                          </span>
                        </div>
                      )}
                      <p className="mt-1.5 text-xs text-muted-foreground">
                        {matchedCount} kỹ năng đã đáp ứng · {missingCount} còn thiếu
                      </p>
                    </div>

                    {/* Kỹ năng đã đáp ứng */}
                    {matchedCount > 0 && (
                      <div className="border-b border-border px-4 py-4 sm:px-5">
                        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                          Đã sẵn sàng
                        </p>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {match.matchedSkills.map((skill) => (
                            <span
                              key={skill}
                              className="inline-flex items-center gap-1 rounded-md border border-emerald-200/70 bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-800 dark:border-emerald-400/20 dark:bg-emerald-400/10 dark:text-emerald-300"
                            >
                              <CheckIcon className="size-3 shrink-0" aria-hidden="true" />
                              {skill}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Việc cần bổ sung */}
                    {missingCount > 0 && (
                      <div className="border-b border-border px-4 py-4 sm:px-5">
                        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                          Cần chuẩn bị / bổ sung
                        </p>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {match.missingSkills.map((skill) => (
                            <span
                              key={skill}
                              className="inline-flex items-center gap-1 rounded-md border border-amber-200/70 bg-amber-50 px-2 py-1 text-xs font-medium text-amber-800 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-300"
                            >
                              <SparklesIcon className="size-3 shrink-0" aria-hidden="true" />
                              {skill}
                            </span>
                          ))}
                        </div>
                        <p className="mt-2 text-xs text-muted-foreground">
                          Bổ sung các kỹ năng này vào Ví hồ sơ để tăng điểm trước khi nộp.
                        </p>
                      </div>
                    )}

                    {/* Nhận xét AI */}
                    {match.reasons && (
                      <div className="border-b border-border px-4 py-4 sm:px-5">
                        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                          Nhận xét AI
                        </p>
                        <p className="mt-2 text-[13px] leading-relaxed text-foreground">{match.reasons}</p>
                      </div>
                    )}

                    {/* Ghi chú của user trên thẻ */}
                    {app.note && (
                      <div className="px-4 py-4 sm:px-5">
                        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                          Ghi chú của bạn
                        </p>
                        <p className="mt-2 rounded-md bg-muted/60 px-3 py-2 text-[13px] leading-relaxed text-foreground">
                          {app.note}
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </section>

              {/* ===== CỘT PHẢI: bản CV riêng + in ===== */}
              <section
                aria-label="Bản CV cho vị trí"
                className={cn(
                  'cv-scroll min-h-0 overflow-y-auto border-t border-border bg-muted/40 md:border-t-0 md:border-l',
                  mobileTab !== 'cv' ? 'hidden md:block' : 'block'
                )}
              >
                <div className="no-print sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-border bg-card/95 px-4 py-2.5 backdrop-blur">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                      Bản CV riêng
                    </span>
                    {tailored?.cv && (
                      <span className="truncate font-mono text-[10px] text-muted-foreground">
                        {tailored.createdAt.slice(0, 10)}
                        {tailored.provider ? ` · ${tailored.provider}` : ''}
                      </span>
                    )}
                  </div>
                  {tailored?.cv && (
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Button variant="ghost" size="sm" href={`/cv/${tailored.id}`} className="h-7 px-2 text-[11px] text-muted-foreground">
                        Mở trang in
                      </Button>
                      <Button size="sm" className="h-7 gap-1.5 px-2.5 text-[11px] font-semibold" onClick={() => window.print()}>
                        <PrinterIcon className="size-3.5" />
                        In CV
                      </Button>
                    </div>
                  )}
                </div>

                {loading ? (
                  <div className="flex h-full items-center justify-center gap-2 p-6 text-sm text-muted-foreground">
                    <Loader2Icon className="size-4 animate-spin" /> Đang tải CV…
                  </div>
                ) : tailored?.cv ? (
                  <div className="cv-print-area p-3 sm:p-4">
                    <CvDocument cv={tailored.cv} />
                  </div>
                ) : tailored && !tailored.cv ? (
                  <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
                    <p className="text-sm font-medium text-foreground">Dữ liệu CV bị lỗi định dạng</p>
                    <p className="text-xs text-muted-foreground">Tạo lại CV riêng để thay bản bị lỗi.</p>
                    <Button size="sm" className="mt-1 h-8 gap-1.5 text-xs" onClick={() => void generateCv()} disabled={tailoring}>
                      {tailoring ? <Loader2Icon className="size-3.5 animate-spin" /> : <SparklesIcon className="size-3.5" />}
                      Tạo lại CV riêng
                    </Button>
                  </div>
                ) : (
                  <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
                    <p className="text-sm font-medium text-foreground">Chưa có CV riêng cho vị trí này</p>
                    <p className="max-w-xs text-xs text-muted-foreground">
                      CV riêng được viết lại từ Ví hồ sơ, nhấn mạnh đúng điều vị trí này cần — tạo xong in ra là nộp được luôn.
                    </p>
                    <Button size="sm" className="mt-1 h-8 gap-1.5 text-xs" onClick={() => void generateCv()} disabled={tailoring}>
                      {tailoring ? <Loader2Icon className="size-3.5 animate-spin" /> : <SparklesIcon className="size-3.5" />}
                      {tailoring ? 'Đang tạo…' : 'Tạo CV riêng'}
                    </Button>
                  </div>
                )}
              </section>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
