import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  ArrowLeftIcon,
  CalendarPlusIcon,
  CheckIcon,
  CircleIcon,
  ExternalLinkIcon,
  Loader2Icon,
  MoreVerticalIcon,
  PencilIcon,
  PlusIcon,
  PrinterIcon,
  RotateCwIcon,
  SparklesIcon,
  SwordIcon,
  Trash2Icon,
  XCircleIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import CvDocument from '@/components/board/CvDocument';
import CoachPlaybook from '@/components/board/CoachPlaybook';
import type { TailoredCV } from '@/lib/schemas/tailored';
import type { EventKind, InterviewCoachPrep } from '@/lib/schemas/application';
import { EVENT_KIND_LABELS } from '@/lib/schemas/application';
import { cn } from '@/lib/utils';

// Trang full-page "Lộ trình ứng tuyển" (ADR-096, thay dialog của ADR-094) —
// click thẻ board / sự kiện lịch ĐIỀU HƯỚNG sang /dashboard/board/[id]. Nội
// dung giữ nguyên ADR-094: stepper lộ trình AI (tick/Đậu/Rớt), đối chiếu thu
// gọn, cột CV + In A4; form "Đặt lịch" tự chứa trong trang (loại/tiêu đề gợi ý
// theo bước). Fetch GET /api/applications/:id — SSR chỉ truyền fallback header.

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
  coach: {
    id: string;
    prep: InterviewCoachPrep;
    provider: string | null;
    createdAt: string;
  } | null;
}

export interface ApplyBriefFallback {
  jobTitle: string;
  jobCompany: string;
  jobUrl: string;
  score: number | null;
}

interface ApplyBriefPageProps {
  applicationId: string;
  fallback: ApplyBriefFallback;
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

/** Ngày mai 09:00 — mặc định cho form đặt lịch. */
function defaultStartValue(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(9, 0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function ApplyBriefPage({ applicationId, fallback }: ApplyBriefPageProps) {
  const [brief, setBrief] = useState<ApplyBrief | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tailoring, setTailoring] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [coaching, setCoaching] = useState(false);
  const [coachError, setCoachError] = useState<string | null>(null);
  // Auto-sinh chiến lược phỏng vấn đúng 1 lần mỗi application (ADR-163) —
  // ref chặn fire lại sau refetch/failed, tránh loop và double-spend quota.
  const autoCoachedFor = useRef<string | null>(null);
  const [busyStepId, setBusyStepId] = useState<string | null>(null);
  const [editingStepId, setEditingStepId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [addingStep, setAddingStep] = useState(false);
  const [newStepLabel, setNewStepLabel] = useState('');
  const [mobileTab, setMobileTab] = useState<'plan' | 'coach' | 'cv'>('plan');
  // Form "Đặt lịch" cho một bước (tự chứa trong trang).
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduleKind, setScheduleKind] = useState<EventKind>('deadline');
  const [scheduleTitle, setScheduleTitle] = useState('');
  const [scheduleAt, setScheduleAt] = useState('');
  const [savingEvent, setSavingEvent] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setBrief(null);
    setError(null);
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
  }, [applicationId]);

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

  async function refetchBrief(): Promise<void> {
    try {
      const res = await fetch(`/api/applications/${applicationId}`);
      const data = (await res.json().catch(() => ({}))) as ApplyBrief & { error?: string; message?: string };
      if (!res.ok) throw new Error(data.message ?? data.error ?? `Lỗi ${res.status}`);
      setBrief(data);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function generatePlan(force: boolean): Promise<void> {
    if (planning) return;
    setPlanning(true);
    try {
      const res = await fetch(`/api/applications/${applicationId}/plan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ force }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) throw new Error(data.message ?? data.error ?? `Lỗi ${res.status}`);
      await refetchBrief();
      toast.success('Đã tạo lộ trình ứng tuyển theo vị trí này.');
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setPlanning(false);
    }
  }

  async function generateCoach(): Promise<void> {
    if (coaching) return;
    setCoaching(true);
    setCoachError(null);
    try {
      const res = await fetch(`/api/applications/${applicationId}/coach`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) throw new Error(data.message ?? data.error ?? `Lỗi ${res.status}`);
      await refetchBrief();
    } catch (err) {
      setCoachError((err as Error).message);
    } finally {
      setCoaching(false);
    }
  }

  // ADR-163: mở thẻ là có ngay chiến lược phỏng vấn — tự sinh 1 lần khi chưa
  // có (lần sau cache trả ngay). Lỗi hiện khối Thử lại, không toast spam.
  useEffect(() => {
    if (loading || !brief || brief.coach) return;
    if (autoCoachedFor.current === applicationId) return;
    autoCoachedFor.current = applicationId;
    void generateCoach();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brief, loading, applicationId]);

  async function toggleStep(step: StepData): Promise<void> {
    if (busyStepId) return;
    const nextState = step.state === 'done' ? 'pending' : 'done';
    const snapshot = brief;
    setBusyStepId(step.id);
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
    } catch (err) {
      setBrief(snapshot);
      toast.error((err as Error).message);
    } finally {
      setBusyStepId(null);
    }
  }

  async function chooseOutcome(step: StepData, outcome: 'offer' | 'reject'): Promise<void> {
    if (busyStepId) return;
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
      await refetchBrief();
    }
  }

  async function removeStep(step: StepData): Promise<void> {
    setBrief((prev) => (prev ? { ...prev, steps: prev.steps.filter((s) => s.id !== step.id) } : prev));
    try {
      const res = await fetch(`/api/steps/${step.id}`, { method: 'DELETE' });
      const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) throw new Error(data.message ?? data.error ?? `Lỗi ${res.status}`);
    } catch (err) {
      toast.error((err as Error).message);
      await refetchBrief();
    }
  }

  async function addStep(): Promise<void> {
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
      await refetchBrief();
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
      await refetchBrief();
      toast.success('CV riêng đã sẵn sàng — có thể in ngay.');
    } catch (err) {
      toast.error(`Tạo CV thất bại: ${(err as Error).message}`);
    } finally {
      setTailoring(false);
    }
  }

  function openSchedule(step: StepData): void {
    setScheduleKind(suggestKindForLabel(step.label));
    setScheduleTitle(step.label);
    setScheduleAt(defaultStartValue());
    setScheduleOpen(true);
  }

  async function addSchedule(): Promise<void> {
    if (!scheduleAt) return;
    setSavingEvent(true);
    try {
      const res = await fetch('/api/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          applicationId,
          kind: scheduleKind,
          title: scheduleTitle.trim() || fallback.jobTitle,
          startsAt: scheduleAt,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) throw new Error(data.message ?? data.error ?? `Lỗi ${res.status}`);
      toast.success('Đã thêm vào lịch ứng tuyển — xem trên trang Lịch.');
      setScheduleOpen(false);
      await refetchBrief();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSavingEvent(false);
    }
  }

  const app = brief?.application ?? { id: applicationId, jobId: '', note: null, ...fallback };
  const match = brief?.match ?? null;
  const tailored = brief?.tailoredCv ?? null;
  const steps = brief?.steps ?? [];
  const events = brief?.events ?? [];
  const stepsDone = steps.filter((s) => s.state === 'done').length;
  const hasOutcome = steps.some((s) => s.outcome !== null);
  const isReady = !!match && match.score >= 70;
  const score = match?.score ?? app.score ?? null;
  const canRegen = steps.length > 0 && stepsDone === 0 && !hasOutcome;
  const isFinal = (index: number) => index === steps.length - 1;

  return (
    <div className="flex flex-col gap-4 sm:gap-5">
      {/* Header trang: quay lại bảng + tiêu đề + stamps + score + Apply */}
      <div className="no-print flex flex-col gap-3 border-b border-border pb-4 xl:flex-row xl:items-start xl:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <Button variant="outline" size="sm" href="/dashboard/board" className="mt-0.5 h-8 shrink-0 gap-1.5 text-xs">
            <ArrowLeftIcon className="size-3.5" />
            <span className="hidden sm:inline">Bảng Theo dõi</span>
          </Button>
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
                    steps.find((s) => s.outcome)?.outcome === 'offer' ? 'stamp-success' : 'stamp-warning'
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
            <h1 className="mt-0.5 text-[22px] font-bold leading-8 tracking-[-0.015em] text-foreground">{app.jobTitle}</h1>
            <p className="truncate text-xs text-muted-foreground">{app.jobCompany}</p>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2.5">
          {score !== null && (
            <span
              className={cn('rounded-md px-2.5 py-1.5 font-mono text-[13px] font-bold tabular-nums', scorePillClass(score))}
              title={`Điểm phù hợp ${score}/100`}
            >
              {score}/100
            </span>
          )}
          {app.jobUrl && (
            <Button variant="outline" size="sm" href={app.jobUrl} target="_blank" rel="noopener noreferrer" className="h-8 gap-1.5 text-xs">
              <ExternalLinkIcon className="size-3.5" />
              <span>Apply / Xem tin gốc</span>
            </Button>
          )}
        </div>
      </div>

      {/* Mobile: segmented 3 tab — desktop hiện cả hai cột */}
      <div className="no-print flex gap-1 md:hidden" role="tablist" aria-label="Phần chi tiết">
        {(
          [
            ['plan', 'Lộ trình'],
            ['coach', 'Phỏng vấn'],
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
              mobileTab === key ? 'bg-foreground font-semibold text-background' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 items-start gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,440px)]">
        {/* ===== CỘT TRÁI: chiến lược phỏng vấn (ADR-163) + lộ trình từng bước
             (no-print — bản in chỉ chứa CV) ===== */}
        <div
          className={cn(
            'no-print flex flex-col gap-5',
            mobileTab === 'cv' ? 'hidden md:flex' : 'flex'
          )}
        >
          {/* ===== Chiến lược phỏng vấn — tự sinh khi mở thẻ, cache 7 ngày ===== */}
          <section aria-label="Chiến lược phỏng vấn" className={mobileTab !== 'coach' ? 'hidden md:block' : 'block'}>
            <div className="mb-3 flex items-center gap-1.5">
              <SwordIcon className="size-3.5 text-muted-foreground" aria-hidden="true" />
              <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                Chiến lược phỏng vấn
              </span>
              {brief?.coach && (
                <span className="truncate font-mono text-[10px] text-muted-foreground">
                  {brief.coach.createdAt.slice(0, 10)}
                  {brief.coach.provider ? ` · ${brief.coach.provider}` : ''}
                </span>
              )}
            </div>
            {coaching ? (
              <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border py-12 text-center">
                <Loader2Icon className="size-5 animate-spin text-muted-foreground" aria-hidden="true" />
                <p className="text-sm font-semibold text-foreground">Đang phân tích quy trình + viết chiến lược…</p>
                <p className="max-w-md text-xs leading-relaxed text-muted-foreground">
                  AI đọc JD của vị trí này, bám quy trình phỏng vấn công ty đặt ra (hoặc dự kiến theo chuẩn vị trí) và
                  so với hồ sơ của bạn — thường mất ~10–30 giây.
                </p>
              </div>
            ) : brief?.coach ? (
              <CoachPlaybook prep={brief.coach.prep} />
            ) : coachError ? (
              <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border py-10 text-center">
                <p className="text-sm text-muted-foreground">{coachError}</p>
                <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => void generateCoach()}>
                  <RotateCwIcon className="size-3.5" /> Thử lại
                </Button>
              </div>
            ) : null}
          </section>

          {/* ===== Lộ trình từng bước ===== */}
          <section
            aria-label="Lộ trình ứng tuyển"
            className={mobileTab !== 'plan' ? 'hidden md:block' : 'block'}
          >
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
              <Loader2Icon className="size-4 animate-spin" /> Đang tải lộ trình…
            </div>
          ) : error ? (
            <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
              <p className="text-sm text-muted-foreground">{error}</p>
              <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => void refetchBrief()}>
                <RotateCwIcon className="size-3.5" /> Thử lại
              </Button>
            </div>
          ) : (
            <div className="flex flex-col">
              {/* Đối chiếu AI thu gọn — chi tiết đầy đủ ở trang việc làm */}
              {match && (
                <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border bg-card px-4 py-3 text-xs text-muted-foreground">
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
                <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border py-12 text-center">
                  <span className="grid size-11 place-items-center rounded-xl bg-muted text-muted-foreground">
                    <SparklesIcon className="size-5" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-foreground">Chưa có lộ trình cho vị trí này</p>
                    <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-muted-foreground">
                      AI sẽ phân tích JD + kết quả đối chiếu để gợi ý từng vòng tuyển dụng: nội dung phỏng vấn, kiến thức
                      cần chuẩn bị, khung thời gian — minh bạch theo dữ liệu thật của vị trí.
                    </p>
                  </div>
                  {coaching ? (
                    <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Loader2Icon className="size-3.5 animate-spin" aria-hidden="true" />
                      Chiến lược phỏng vấn đang được tạo — các vòng của nó sẽ thành lộ trình ngay sau đó.
                    </p>
                  ) : (
                    <Button size="sm" className="h-9 gap-1.5 text-xs" onClick={() => void generatePlan(false)} disabled={planning}>
                      {planning ? <Loader2Icon className="size-3.5 animate-spin" /> : <SparklesIcon className="size-3.5" />}
                      {planning ? 'Đang phân tích vị trí… (~10 giây)' : 'Tạo lộ trình bằng AI'}
                    </Button>
                  )}
                </div>
              ) : (
                <div className="flex flex-col">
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

                          <div className={cn('min-w-0 flex-1', !isLast && 'pb-7')}>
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
                                    'min-w-0 flex-1 text-[13.5px] font-semibold leading-snug text-foreground',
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
                                          ? {
                                              ...prev,
                                              steps: prev.steps.map((s) =>
                                                s.id === step.id ? { ...s, outcome: null, state: 'pending', doneAt: null } : s
                                              ),
                                            }
                                          : prev
                                      );
                                      void fetch(`/api/steps/${step.id}`, {
                                        method: 'PATCH',
                                        headers: { 'Content-Type': 'application/json' },
                                        body: JSON.stringify({ state: 'pending' }),
                                      });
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
                                    {busy ? <Loader2Icon className="size-3 animate-spin" /> : <CheckIcon className="size-3" />}
                                    {done ? 'Hoàn tác' : 'Hoàn thành'}
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-7 gap-1 px-2 text-[11px] text-muted-foreground"
                                    onClick={() => openSchedule(step)}
                                  >
                                    <CalendarPlusIcon className="size-3" />
                                    Đặt lịch
                                  </Button>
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
                    <div className="mt-6 border-t border-border pt-4">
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
        </div>

        {/* ===== CỘT PHẢI: bản CV riêng + in (sticky desktop, cuộn ngầm) ===== */}
        <section
          aria-label="Bản CV cho vị trí"
          className={cn(
            'cv-scroll md:sticky md:top-20 md:max-h-[calc(100dvh-6.5rem)] overflow-y-auto rounded-lg border border-border bg-muted/40',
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
            <div className="flex items-center justify-center gap-2 p-6 text-sm text-muted-foreground">
              <Loader2Icon className="size-4 animate-spin" /> Đang tải CV…
            </div>
          ) : tailored?.cv ? (
            <div className="cv-print-area p-3 sm:p-4">
              <CvDocument cv={tailored.cv} />
            </div>
          ) : tailored && !tailored.cv ? (
            <div className="flex flex-col items-center justify-center gap-2 p-6 text-center">
              <p className="text-sm font-medium text-foreground">Dữ liệu CV bị lỗi định dạng</p>
              <p className="text-xs text-muted-foreground">Tạo lại CV riêng để thay bản bị lỗi.</p>
              <Button size="sm" className="mt-1 h-8 gap-1.5 text-xs" onClick={() => void generateCv()} disabled={tailoring}>
                {tailoring ? <Loader2Icon className="size-3.5 animate-spin" /> : <SparklesIcon className="size-3.5" />}
                Tạo lại CV riêng
              </Button>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center gap-2 p-6 text-center">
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

      {/* Dialog: Đặt lịch cho một bước (kind/tiêu đề gợi ý sẵn) */}
      <Dialog open={scheduleOpen} onOpenChange={setScheduleOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Đặt lịch cho bước này</DialogTitle>
            <DialogDescription>
              {app.jobTitle} tại {app.jobCompany}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="step-schedule-kind" className="text-[13px] font-medium text-foreground">
                Loại
              </label>
              <select
                id="step-schedule-kind"
                value={scheduleKind}
                onChange={(e) => setScheduleKind(e.target.value as EventKind)}
                className="select-native h-10 w-full rounded-lg"
              >
                {(Object.keys(EVENT_KIND_LABELS) as EventKind[]).map((kind) => (
                  <option key={kind} value={kind}>
                    {EVENT_KIND_LABELS[kind]}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="step-schedule-title" className="text-[13px] font-medium text-foreground">
                Tiêu đề
              </label>
              <input
                id="step-schedule-title"
                value={scheduleTitle}
                onChange={(e) => setScheduleTitle(e.target.value)}
                maxLength={120}
                className="h-10 w-full min-w-0 rounded-lg border border-input bg-card px-3 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25"
                placeholder="Ví dụ: Phỏng vấn kỹ thuật vòng 1"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="step-schedule-at" className="text-[13px] font-medium text-foreground">
                Thời gian
              </label>
              <input
                id="step-schedule-at"
                type="datetime-local"
                value={scheduleAt}
                onChange={(e) => setScheduleAt(e.target.value)}
                className="h-10 w-full min-w-0 rounded-lg border border-input bg-card px-3 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setScheduleOpen(false)}>
              Hủy
            </Button>
            <Button onClick={() => void addSchedule()} disabled={savingEvent || !scheduleAt}>
              {savingEvent ? <Loader2Icon className="size-4 animate-spin" /> : <CalendarPlusIcon className="size-4" />}
              Thêm vào lịch
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
