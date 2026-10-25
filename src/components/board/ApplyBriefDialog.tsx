import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  CalendarPlusIcon,
  CheckIcon,
  CircleIcon,
  ExternalLinkIcon,
  FileTextIcon,
  Loader2Icon,
  MoreVerticalIcon,
  PencilIcon,
  PlusIcon,
  PrinterIcon,
  RotateCwIcon,
  SparklesIcon,
  Trash2Icon,
  XCircleIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import CvDocument from '@/components/board/CvDocument';
import type { TailoredCV } from '@/lib/schemas/tailored';
import type { EventKind } from '@/lib/schemas/application';
import { EVENT_KIND_LABELS } from '@/lib/schemas/application';
import { cn } from '@/lib/utils';

// Dialog "Chi tiết ứng tuyển" — LỘ TRÌNH ỨNG TUYỂN làm nội dung chính (góc nhìn
// người đi phỏng vấn: AI sinh từng vòng, nội dung, việc chuẩn bị, khung thời
// gian tương đối; user tick/thêm/sửa/xóa, bước cuối chốt Đậu/Rớt → tự chuyển
// cột). Phần đối chiếu AI thu gọn 1 dòng + link trang việc làm; cột phải giữ
// Bản CV render trong panel + In (print isolation body.cv-printing — CSS nằm
// trong CvDocument). Dùng chung từ board (click thẻ) và lịch (click sự kiện),
// tự fetch theo applicationId qua GET /api/applications/:id.

interface StepData {
  id: string;
  label: string;
  position: number;
  focus: string | null;
  prep: string[];
  timelineHint: string | null;
  state: 'pending' | 'done' | 'skipped';
  doneAt: string | null;
  outcome: 'offer' | 'reject' | null;
}

interface EventData {
  id: string;
  kind: string;
  title: string;
  startsAt: string;
  done: boolean;
}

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
  steps: StepData[];
  events: EventData[];
}

export interface ApplyBriefFallback {
  jobTitle: string;
  jobCompany: string;
  jobUrl: string;
  score: number | null;
}

export interface ScheduleHint {
  applicationId: string;
  jobTitle: string;
  jobCompany: string;
  suggestedKind: EventKind;
  suggestedTitle: string;
}

interface ApplyBriefDialogProps {
  applicationId: string | null;
  /** Đóng dialog — parent set applicationId = null (đóng do parent quản). */
  onClose: () => void;
  /** Hiển thị tên vị trí ngay khi mở (board truyền từ thẻ) trước khi fetch xong. */
  fallback?: ApplyBriefFallback | null;
  /** Mở dialog đặt lịch của trang đang đứng (board/calendar) cho bước này. */
  onSchedule?: (hint: ScheduleHint) => void;
  /** Báo board refetch sau khi bước/outcome thay đổi (thẻ cập nhật progress/stamp). */
  onMutated?: () => void;
}

function scorePillClass(score: number | null): string {
  if (score === null) return 'bg-muted text-muted-foreground';
  if (score >= 80) return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-400/15 dark:text-emerald-300';
  if (score >= 70) return 'bg-primary/10 text-primary';
  return 'bg-muted text-muted-foreground';
}

const EVENT_DOT: Record<string, string> = {
  deadline: 'bg-red-500',
  interview: 'bg-primary',
  followup: 'bg-amber-500',
  reminder: 'bg-slate-400',
};

/** Loại sự kiện gợi ý theo tên bước — user vẫn đổi được trong form đặt lịch. */
function suggestKindForLabel(label: string): EventKind {
  if (/phỏng vấn/i.test(label)) return 'interview';
  if (/nộp|hạn/i.test(label)) return 'deadline';
  if (/test|bài tập/i.test(label)) return 'deadline';
  return 'followup';
}

function formatEventTime(startsAt: string): string {
  const [date, time] = startsAt.split('T');
  if (!date) return startsAt;
  const [y, m, d] = date.split('-');
  return `${d}/${m}${time ? ` · ${time.slice(0, 5)}` : ''}${y && y !== String(new Date().getFullYear()) ? `/${y}` : ''}`;
}

export default function ApplyBriefDialog({ applicationId, onClose, fallback, onSchedule, onMutated }: ApplyBriefDialogProps) {
  const [brief, setBrief] = useState<ApplyBrief | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tailoring, setTailoring] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [busyStepId, setBusyStepId] = useState<string | null>(null);
  const [editingStepId, setEditingStepId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [addingStep, setAddingStep] = useState(false);
  const [newStepLabel, setNewStepLabel] = useState('');
  const [mobileTab, setMobileTab] = useState<'plan' | 'cv'>('plan');

  const open = applicationId !== null;

  useEffect(() => {
    if (!open || !applicationId) return;
    let cancelled = false;
    setBrief(null);
    setError(null);
    setMobileTab('plan');
    setLoading(true);
    fetch(`/api/applications/${applicationId}`)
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
  }, [open, applicationId]);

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

  async function refetchBrief(id: string): Promise<void> {
    try {
      const res = await fetch(`/api/applications/${id}`);
      const data = (await res.json().catch(() => ({}))) as ApplyBrief & { error?: string; message?: string };
      if (!res.ok) throw new Error(data.message ?? data.error ?? `Lỗi ${res.status}`);
      setBrief(data);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function generatePlan(force: boolean): Promise<void> {
    if (!applicationId || planning) return;
    setPlanning(true);
    try {
      const res = await fetch(`/api/applications/${applicationId}/plan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ force }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) throw new Error(data.message ?? data.error ?? `Lỗi ${res.status}`);
      await refetchBrief(applicationId);
      toast.success('Đã tạo lộ trình ứng tuyển theo vị trí này.');
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setPlanning(false);
    }
  }

  async function toggleStep(step: StepData): Promise<void> {
    if (!applicationId || busyStepId) return;
    const nextState = step.state === 'done' ? 'pending' : 'done';
    const snapshot = brief;
    setBusyStepId(step.id);
    // optimistic
    setBrief((prev) =>
      prev
        ? {
            ...prev,
            steps: prev.steps.map((s) =>
              s.id === step.id
                ? { ...s, state: nextState, doneAt: nextState === 'done' ? new Date().toISOString() : null }
                : s
            ),
          }
        : prev
    );
    try {
      const res = await fetch(`/api/steps/${step.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state: nextState }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) throw new Error(data.message ?? data.error ?? `Lỗi ${res.status}`);
      onMutated?.();
    } catch (err) {
      setBrief(snapshot);
      toast.error((err as Error).message);
    } finally {
      setBusyStepId(null);
    }
  }

  async function chooseOutcome(step: StepData, outcome: 'offer' | 'reject'): Promise<void> {
    if (!applicationId || busyStepId) return;
    const snapshot = brief;
    setBusyStepId(step.id);
    setBrief((prev) =>
      prev
        ? {
            ...prev,
            steps: prev.steps.map((s) =>
              s.id === step.id ? { ...s, state: 'done', outcome, doneAt: new Date().toISOString() } : s
            ),
          }
        : prev
    );
    try {
      const res = await fetch(`/api/steps/${step.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ outcome }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        movedToColumnLabel?: string | null;
        message?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(data.message ?? data.error ?? `Lỗi ${res.status}`);
      toast.success(
        data.movedToColumnLabel
          ? `Đã ghi kết quả và chuyển thẻ sang cột "${data.movedToColumnLabel}".`
          : 'Đã ghi kết quả.'
      );
      onMutated?.();
    } catch (err) {
      setBrief(snapshot);
      toast.error((err as Error).message);
    } finally {
      setBusyStepId(null);
    }
  }

  async function saveStepLabel(step: StepData, label: string): Promise<void> {
    setEditingStepId(null);
    const trimmed = label.trim();
    if (!trimmed || trimmed === step.label) return;
    setBrief((prev) =>
      prev ? { ...prev, steps: prev.steps.map((s) => (s.id === step.id ? { ...s, label: trimmed } : s)) } : prev
    );
    try {
      const res = await fetch(`/api/steps/${step.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: trimmed }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) throw new Error(data.message ?? data.error ?? `Lỗi ${res.status}`);
    } catch (err) {
      toast.error((err as Error).message);
      if (applicationId) await refetchBrief(applicationId);
    }
  }

  async function removeStep(step: StepData): Promise<void> {
    if (!applicationId) return;
    setBrief((prev) => (prev ? { ...prev, steps: prev.steps.filter((s) => s.id !== step.id) } : prev));
    try {
      const res = await fetch(`/api/steps/${step.id}`, { method: 'DELETE' });
      const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) throw new Error(data.message ?? data.error ?? `Lỗi ${res.status}`);
      onMutated?.();
    } catch (err) {
      toast.error((err as Error).message);
      await refetchBrief(applicationId);
    }
  }

  async function addStep(): Promise<void> {
    if (!applicationId) return;
    const label = newStepLabel.trim();
    if (!label) return;
    try {
      const res = await fetch(`/api/applications/${applicationId}/steps`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) throw new Error(data.message ?? data.error ?? `Lỗi ${res.status}`);
      setNewStepLabel('');
      setAddingStep(false);
      await refetchBrief(applicationId);
      onMutated?.();
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  async function generateCv(): Promise<void> {
    if (!brief || tailoring) return;
    setTailoring(true);
    toast.info('Đang tạo CV riêng cho vị trí này…');
    try {
      const res = await fetch('/api/tailor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId: brief.application.jobId }),
      });
      const data = (await res.json().catch(() => ({}))) as { id?: string; message?: string; error?: string };
      if (!res.ok || !data.id) throw new Error(data.message ?? data.error ?? `Lỗi ${res.status}`);
      if (applicationId) await refetchBrief(applicationId);
      toast.success('CV riêng đã sẵn sàng — có thể in ngay.');
    } catch (err) {
      toast.error(`Tạo CV thất bại: ${(err as Error).message}`);
    } finally {
      setTailoring(false);
    }
  }

  const app = brief?.application ?? (fallback ? { id: applicationId ?? '', jobId: '', note: null, ...fallback } : null);
  const match = brief?.match ?? null;
  const tailored = brief?.tailoredCv ?? null;
  const steps = brief?.steps ?? [];
  const events = brief?.events ?? [];
  const stepsDone = steps.filter((s) => s.state === 'done').length;
  const hasOutcome = steps.some((s) => s.outcome !== null);
  const isReady = !!match && match.score >= 70;
  const score = match?.score ?? app?.score ?? null;
  const canRegen = steps.length > 0 && stepsDone === 0 && !hasOutcome;
  const isFinal = (index: number) => index === steps.length - 1;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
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
                      Lộ trình ứng tuyển
                    </span>
                    {steps.length > 0 && (
                      <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums text-muted-foreground">
                        {stepsDone}/{steps.length}
                      </span>
                    )}
                    {hasOutcome && (
                      <span
                        className={cn(
                          'folio-stamp font-bold',
                          steps.find((s) => s.outcome)?.outcome === 'offer'
                            ? 'stamp-success'
                            : 'stamp-warning'
                        )}
                      >
                        {steps.find((s) => s.outcome)?.outcome === 'offer' ? '[ĐẬU]' : '[RỚT]'}
                      </span>
                    )}
                    {match && !hasOutcome && (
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
                    className={cn('rounded-md px-2 py-1 font-mono text-[13px] font-bold tabular-nums', scorePillClass(score))}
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
              Lộ trình ứng tuyển {app.jobTitle} tại {app.jobCompany}
            </DialogDescription>

            {/* Mobile: segmented 2 tab — desktop hiện cả hai cột */}
            <div className="no-print flex gap-1 border-b border-border px-4 py-2 md:hidden" role="tablist" aria-label="Phần chi tiết">
              {(
                [
                  ['plan', 'Lộ trình'],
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
              {/* ===== CỘT TRÁI: lộ trình từng bước ===== */}
              <section
                aria-label="Lộ trình ứng tuyển"
                className={cn('min-h-0 overflow-y-auto', mobileTab !== 'plan' ? 'hidden md:block' : 'block')}
              >
                {loading ? (
                  <div className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground">
                    <Loader2Icon className="size-4 animate-spin" /> Đang tải lộ trình…
                  </div>
                ) : error ? (
                  <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
                    <p className="text-sm text-muted-foreground">{error}</p>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 gap-1.5 text-xs"
                      onClick={() => applicationId && void refetchBrief(applicationId)}
                    >
                      <RotateCwIcon className="size-3.5" /> Thử lại
                    </Button>
                  </div>
                ) : (
                  <div className="flex flex-col">
                    {/* Đối chiếu AI thu gọn — chi tiết đầy đủ ở trang việc làm */}
                    {match && (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-4 py-3 text-xs text-muted-foreground sm:px-5">
                        <span className="font-semibold text-foreground">{match.missingSkills.length} kỹ năng còn thiếu</span>
                        <span aria-hidden="true" className="text-border">·</span>
                        <span>{match.matchedSkills.length} đã sẵn sàng</span>
                        {brief?.application.jobId && (
                          <a
                            href={`/jobs/${brief.application.jobId}`}
                            className="ml-auto inline-flex items-center gap-1 font-medium text-foreground underline decoration-border underline-offset-2 transition-colors hover:text-primary"
                          >
                            Phân tích đầy đủ <ExternalLinkIcon className="size-3" />
                          </a>
                        )}
                      </div>
                    )}

                    {steps.length === 0 ? (
                      <div className="flex flex-col items-center justify-center gap-3 p-8 text-center">
                        <span className="grid size-11 place-items-center rounded-xl bg-muted text-muted-foreground">
                          <SparklesIcon className="size-5" aria-hidden="true" />
                        </span>
                        <div>
                          <p className="text-sm font-semibold text-foreground">Chưa có lộ trình cho vị trí này</p>
                          <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
                            AI sẽ phân tích JD + kết quả đối chiếu để gợi ý từng vòng tuyển dụng: nội dung phỏng vấn,
                            kiến thức cần chuẩn bị, khung thời gian — minh bạch theo dữ liệu thật của vị trí.
                          </p>
                        </div>
                        <Button size="sm" className="h-9 gap-1.5 text-xs" onClick={() => void generatePlan(false)} disabled={planning}>
                          {planning ? <Loader2Icon className="size-3.5 animate-spin" /> : <SparklesIcon className="size-3.5" />}
                          {planning ? 'Đang phân tích vị trí… (~10 giây)' : 'Tạo lộ trình bằng AI'}
                        </Button>
                      </div>
                    ) : (
                      <div className="flex flex-col px-4 py-4 sm:px-5">
                        {canRegen && (
                          <div className="mb-2 flex justify-end">
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 gap-1 px-2 text-[11px] text-muted-foreground"
                              onClick={() => void generatePlan(true)}
                              disabled={planning}
                            >
                              {planning ? <Loader2Icon className="size-3 animate-spin" /> : <RotateCwIcon className="size-3" />}
                              Tạo lại lộ trình
                            </Button>
                          </div>
                        )}

                        <ol className="flex flex-col">
                          {steps.map((step, i) => {
                            const done = step.state === 'done';
                            const isLast = isFinal(i);
                            const busy = busyStepId === step.id;
                            return (
                              <li key={step.id} className="flex gap-3">
                                {/* Node + connector dọc */}
                                <div className="flex flex-col items-center pt-0.5">
                                  <span
                                    className={cn(
                                      'grid size-6 shrink-0 place-items-center rounded-full transition-colors',
                                      done
                                        ? step.outcome === 'reject'
                                          ? 'bg-red-600 text-white'
                                          : step.outcome === 'offer'
                                            ? 'bg-emerald-600 text-white'
                                            : 'bg-primary text-primary-foreground'
                                        : 'border-2 border-border bg-card'
                                    )}
                                    aria-hidden="true"
                                  >
                                    {done && <CheckIcon className="size-3.5" />}
                                  </span>
                                  {!isLast && <span className="w-px min-h-6 flex-1 bg-border" aria-hidden="true" />}
                                </div>

                                <div className={cn('min-w-0 flex-1', !isLast && 'pb-6')}>
                                  <div className="flex items-start justify-between gap-2">
                                    {editingStepId === step.id ? (
                                      <input
                                        autoFocus
                                        defaultValue={step.label}
                                        onChange={(e) => setEditLabel(e.target.value)}
                                        onFocus={(e) => e.target.select()}
                                        onBlur={() => saveStepLabel(step, editLabel)}
                                        onKeyDown={(e) => {
                                          if (e.key === 'Enter') saveStepLabel(step, editLabel);
                                          if (e.key === 'Escape') setEditingStepId(null);
                                        }}
                                        className="h-7 min-w-0 flex-1 rounded-md border border-input bg-card px-2 text-[13px] font-semibold text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
                                        aria-label={`Đổi tên bước ${step.label}`}
                                      />
                                    ) : (
                                      <p
                                        className={cn(
                                          'min-w-0 flex-1 text-[13px] font-semibold leading-snug text-foreground',
                                          done && step.outcome === null && 'text-muted-foreground'
                                        )}
                                      >
                                        {step.label}
                                        {done && step.doneAt && (
                                          <span className="ml-2 font-mono text-[10px] font-normal text-muted-foreground">
                                            ✓ {step.doneAt.slice(5, 10).replaceAll('-', '/')}
                                          </span>
                                        )}
                                      </p>
                                    )}
                                    <DropdownMenu>
                                      <DropdownMenuTrigger asChild>
                                        <button
                                          type="button"
                                          className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                                          aria-label={`Tùy chọn bước ${step.label}`}
                                        >
                                          <MoreVerticalIcon className="size-3.5" />
                                        </button>
                                      </DropdownMenuTrigger>
                                      <DropdownMenuContent align="end" className="w-40">
                                        <DropdownMenuItem
                                          onClick={() => {
                                            setEditingStepId(step.id);
                                            setEditLabel(step.label);
                                          }}
                                        >
                                          <PencilIcon className="size-4" /> Đổi tên
                                        </DropdownMenuItem>
                                        <DropdownMenuItem variant="destructive" onClick={() => void removeStep(step)}>
                                          <Trash2Icon className="size-4" /> Xóa bước
                                        </DropdownMenuItem>
                                      </DropdownMenuContent>
                                    </DropdownMenu>
                                  </div>

                                  {step.timelineHint && (
                                    <p className="mt-1 font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
                      ⏱ {step.timelineHint}
                                    </p>
                                  )}
                                  {step.focus && (
                                    <p className="mt-1.5 text-[12.5px] leading-relaxed text-foreground/85">{step.focus}</p>
                                  )}
                                  {step.prep.length > 0 && (
                                    <ul className="mt-1.5 flex flex-col gap-1">
                                      {step.prep.map((item, j) => (
                                        <li key={j} className="flex items-start gap-1.5 text-[12px] leading-relaxed text-muted-foreground">
                                          <CircleIcon className="mt-1 size-2.5 shrink-0 text-border" aria-hidden="true" />
                                          <span>{item}</span>
                                        </li>
                                      ))}
                                    </ul>
                                  )}

                                  {/* Hành động theo bước */}
                                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                                    {isLast && !done ? (
                                      <>
                                        <span className="text-[11px] font-medium text-muted-foreground">Kết quả cuối:</span>
                                        <Button
                                          variant="outline"
                                          size="sm"
                                          className="h-7 gap-1 border-emerald-300 px-2.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800 dark:border-emerald-400/30 dark:text-emerald-300 dark:hover:bg-emerald-400/10"
                                          onClick={() => void chooseOutcome(step, 'offer')}
                                          disabled={busy}
                                        >
                                          {busy ? <Loader2Icon className="size-3 animate-spin" /> : <CheckIcon className="size-3" />}
                                          Đậu — nhận offer
                                        </Button>
                                        <Button
                                          variant="outline"
                                          size="sm"
                                          className="h-7 gap-1 border-red-300 px-2.5 text-[11px] font-semibold text-red-700 hover:bg-red-50 hover:text-red-800 dark:border-red-400/30 dark:text-red-300 dark:hover:bg-red-400/10"
                                          onClick={() => void chooseOutcome(step, 'reject')}
                                          disabled={busy}
                                        >
                                          {busy ? <Loader2Icon className="size-3 animate-spin" /> : <XCircleIcon className="size-3" />}
                                          Rớt
                                        </Button>
                                      </>
                                    ) : isLast && done && step.outcome ? (
                                      <span
                                        className={cn(
                                          'folio-stamp font-bold',
                                          step.outcome === 'offer' ? 'stamp-success' : 'stamp-warning'
                                        )}
                                      >
                                        {step.outcome === 'offer' ? '[ĐẬU — CHÚC MỪNG!]' : '[RỚT]'}
                                        <button
                                          type="button"
                                          className="ml-2 font-normal underline decoration-border underline-offset-2"
                                          onClick={() => {
                                            setBrief((prev) =>
                                              prev
                                                ? { ...prev, steps: prev.steps.map((s) => (s.id === step.id ? { ...s, outcome: null, state: 'pending', doneAt: null } : s)) }
                                                : prev
                                            );
                                            void fetch(`/api/steps/${step.id}`, {
                                              method: 'PATCH',
                                              headers: { 'Content-Type': 'application/json' },
                                              body: JSON.stringify({ state: 'pending' }),
                                            }).then(() => onMutated?.());
                                          }}
                                        >
                                          hoàn tác
                                        </button>
                                      </span>
                                    ) : (
                                      <>
                                        <Button
                                          variant={done ? 'ghost' : 'outline'}
                                          size="sm"
                                          className={cn('h-7 gap-1 px-2.5 text-[11px]', !done && 'font-semibold')}
                                          onClick={() => void toggleStep(step)}
                                          disabled={busy}
                                        >
                                          {busy ? (
                                            <Loader2Icon className="size-3 animate-spin" />
                                          ) : (
                                            <CheckIcon className="size-3" />
                                          )}
                                          {done ? 'Hoàn tác' : 'Hoàn thành'}
                                        </Button>
                                        {onSchedule && (
                                          <Button
                                            variant="ghost"
                                            size="sm"
                                            className="h-7 gap-1 px-2 text-[11px] text-muted-foreground"
                                            onClick={() =>
                                              onSchedule({
                                                applicationId: applicationId ?? '',
                                                jobTitle: app.jobTitle,
                                                jobCompany: app.jobCompany,
                                                suggestedKind: suggestKindForLabel(step.label),
                                                suggestedTitle: step.label,
                                              })
                                            }
                                          >
                                            <CalendarPlusIcon className="size-3" />
                                            Đặt lịch
                                          </Button>
                                        )}
                                      </>
                                    )}
                                  </div>
                                </div>
                              </li>
                            );
                          })}
                        </ol>

                        {/* Thêm bước tùy chỉnh */}
                        <div className="pl-9">
                          {addingStep ? (
                            <div className="flex flex-col gap-1.5">
                              <input
                                autoFocus
                                value={newStepLabel}
                                onChange={(e) => setNewStepLabel(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') void addStep();
                                  if (e.key === 'Escape') setAddingStep(false);
                                }}
                                placeholder="Ví dụ: Phỏng vấn với CTO"
                                maxLength={60}
                                className="h-9 w-full rounded-lg border border-input bg-card px-3 text-[13px] text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25"
                                aria-label="Tên bước mới"
                              />
                              <div className="flex items-center gap-2">
                                <Button size="sm" className="h-7 gap-1 text-[11px]" onClick={() => void addStep()} disabled={!newStepLabel.trim()}>
                                  <PlusIcon className="size-3" /> Thêm
                                </Button>
                                <Button variant="ghost" size="sm" className="h-7 text-[11px]" onClick={() => setAddingStep(false)}>
                                  Hủy
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setAddingStep(true)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-border/70 px-3 py-1.5 text-[12px] font-medium text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground"
                            >
                              <PlusIcon className="size-3.5" />
                              Thêm bước
                            </button>
                          )}
                        </div>

                        {/* Lịch đã đặt của vị trí này — thông tin thời gian THẬT */}
                        {events.length > 0 && (
                          <div className="mt-5 border-t border-border pt-4">
                            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                              Lịch đã đặt ({events.length})
                            </p>
                            <div className="mt-2 flex flex-col gap-1.5">
                              {events.map((ev) => (
                                <div key={ev.id} className="flex items-center gap-2 text-[12px]">
                                  <span className={cn('size-1.5 shrink-0 rounded-full', EVENT_DOT[ev.kind] ?? 'bg-slate-400')} aria-hidden="true" />
                                  <span className="font-mono tabular-nums text-muted-foreground">{formatEventTime(ev.startsAt)}</span>
                                  <span className={cn('min-w-0 flex-1 truncate text-foreground', ev.done && 'line-through opacity-60')}>{ev.title}</span>
                                  <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                                    {EVENT_KIND_LABELS[ev.kind as EventKind] ?? ev.kind}
                                  </span>
                                </div>
                              ))}
                            </div>
                            <p className="mt-2 text-[10.5px] leading-relaxed text-muted-foreground">
                              Khung thời gian của AI chỉ là ước lượng quy trình thường gặp — mốc thật nằm ở đây và trên trang Lịch.
                            </p>
                          </div>
                        )}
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
