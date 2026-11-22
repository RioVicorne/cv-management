import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { TOPUP_EXHAUSTED_CODE, apiErrorWithCode, topupToastAction } from '@/lib/topup';
import {
  ArrowLeftIcon,
  CalendarPlusIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  Clock3Icon,
  ClockIcon,
  ExternalLinkIcon,
  FileTextIcon,
  ListChecksIcon,
  Loader2Icon,
  MoreVerticalIcon,
  MoveRightIcon,
  PencilIcon,
  PlusIcon,
  RotateCwIcon,
  ShieldCheckIcon,
  SparklesIcon,
  TicketIcon,
  Trash2Icon,
  TriangleAlertIcon,
  XCircleIcon,
  XIcon,
} from 'lucide-react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { Button } from '@/components/ui/button';
import RegenPlanConfirmDialog from './RegenPlanConfirmDialog';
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
import { CoachLoadingState, CoachReferences, PrepSteps, StagePredictions, StageRing, type CoachStage } from '@/components/board/CoachPlaybook';
import { buildStageEventDraft, googleCalendarEventUrl } from '@/lib/gcal';
import type { TailoredCV } from '@/lib/schemas/tailored';
import type { EventKind, InterviewCoachPrep } from '@/lib/schemas/application';
import { EVENT_KIND_LABELS } from '@/lib/schemas/application';
import { cn } from '@/lib/utils';

// Trang full-page "Lộ trình ứng tuyển" (ADR-096, thay dialog của ADR-094) —
// click thẻ board / sự kiện lịch ĐIỀU HƯỚNG sang /dashboard/board/[id]. Một
// cột FULL-WIDTH (ADR-166). ADR-172 (pattern c-stepper-19 của Reui, trong hệ
// token shadcn của app): MỘT framed stepper bar NGANG trên pane — mỗi vòng là
// MỘT tile (check xanh khi thắng / accent khi xong / đen khi đang chọn /
// dashed-ring khi chưa tới) nối bằng mũi tên; panel bên dưới chỉ hiện nội dung
// Vòng đang chọn: chiến lược phỏng vấn (goal/tiêu chí thắng/câu hỏi STAR)
// + tracker (tick/Đặt lịch/Đậu-Rớt) trong HAI CỘT cạnh nhau (ADR-173): trái
// "Việc cần làm" (prep ĐÁNH SỐ từng bước + hành động), phải "Dự đoán của AI".
// Steps là trục thao tác; stage coach khớp theo index (steps được seed
// từ stages — ADR-163). CV riêng ở /cv/[id] (ADR-166). Fetch GET
// /api/applications/:id — SSR chỉ truyền fallback header. Thang chữ 11/13/15/22
// (ADR-167); tên vòng luôn hiện và tự xuống dòng; bar cuộn ngang khi số vòng
// vượt quá chiều rộng có thể đọc được.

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
    columnId: string | null;
    note: string | null;
    jobTitle: string;
    jobCompany: string;
    jobUrl: string;
    score: number | null;
  };
  columns: Array<{ id: string; label: string }>;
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
  /** Lần sinh chiến lược đang chạy ở server (ADR-308) — null khi không có. */
  coachJob: CoachJobView | null;
}

/** Trạng thái một lần sinh AI (llm_jobs) — GET /api/applications/:id/coach. */
interface CoachJobView {
  id: string;
  status: 'running' | 'done' | 'failed';
  alive: boolean;
  startedAt: string;
  error: string | null;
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

// ADR-308: theo dõi lần sinh đang chạy ở server sau khi bấm tạo HAY sau khi
// tải lại trang giữa chừng — poll nhẹ GET /coach 2.5s/lần tới khi xong/lỗi.
const COACH_POLL_MS = 2500;
// Trần chờ: dài hơn worst-case một lần sinh (5 provider × timeout 120s).
const COACH_WAIT_MAX_MS = 12 * 60_000;
// Poll hỏng nhiều lần liên tiếp (mạng đứt) → dừng chờ, dừng báo "đang tạo".
const COACH_MAX_FAILED_POLLS = 8;

const COACH_INTERRUPTED_MESSAGE =
  'Lần tạo trước bị gián đoạn — có thể bạn đã tải lại trang trong lúc AI đang viết. Job của lần đó được hoàn lại; bấm Thử lại để tạo mới.';
const COACH_LLM_FAILED_MESSAGE = 'AI provider gặp lỗi lúc tạo chiến lược — Job đã hoàn lại. Vui lòng thử lại.';
const COACH_INTERNAL_ERROR_MESSAGE = 'Lỗi hệ thống lúc tạo chiến lược — Job đã hoàn lại. Vui lòng thử lại.';
const COACH_NETWORK_ERROR_MESSAGE = 'Mất kết nối khi tạo chiến lược — kiểm tra mạng rồi thử lại.';

/** Lỗi fetch gãy (mạng đứt) ném TypeError với message tiếng Anh của browser
 *  ("Load failed"/"Failed to fetch"/"NetworkError…") — KHÔNG bao giờ hiện
 *  nguyên văn cho user; map về thông điệp tiếng Việt cùng loại lỗi (ADR-336). */
function friendlyCoachError(err: unknown): string {
  if (err instanceof TypeError) return COACH_NETWORK_ERROR_MESSAGE;
  const msg = (err as Error)?.message ?? '';
  return /Load failed|Failed to fetch|NetworkError/i.test(msg) ? COACH_NETWORK_ERROR_MESSAGE : msg;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function scorePillClass(score: number | null): string {
  if (score === null) return 'bg-muted text-muted-foreground';
  if (score >= 80) return 'bg-emerald-100 text-emerald-800';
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

/** Trạng thái tile của một vòng trong bar (ADR-172) — màu có việc: emerald =
 *  thắng, đỏ = rớt, accent = xong, đen = đang chọn (đồng bộ segmented ADR-171). */
type TileState = 'offer' | 'reject' | 'done' | 'active' | 'todo';

function RoundTile({ state, n }: { state: TileState; n: number }) {
  if (state === 'offer' || state === 'reject' || state === 'done') {
    return (
      <span
        className={cn(
          'grid size-8.5 shrink-0 place-items-center rounded-lg transition-colors',
          state === 'offer' ? 'bg-emerald-600 text-white' : state === 'reject' ? 'bg-red-600 text-white' : 'bg-primary text-primary-foreground'
        )}
        aria-hidden="true"
      >
        {state === 'reject' ? <XIcon className="size-4" /> : <CheckIcon className="size-4" />}
      </span>
    );
  }
  if (state === 'active') {
    return (
      <span className="grid size-8.5 shrink-0 place-items-center rounded-lg bg-background/15 font-mono text-[12px] font-bold text-background motion-safe:animate-[round-pop_240ms_ease-out]" aria-hidden="true">
        {n}
      </span>
    );
  }
  return (
    <span className="relative grid size-8.5 shrink-0 place-items-center rounded-lg" aria-hidden="true">
      <StageRing />
      <span className="absolute inset-0 grid place-items-center font-mono text-[12px] font-bold text-foreground/55">{n}</span>
    </span>
  );
}

/** Một vòng trong luồng ADR-172: step (tracker — nguồn thao tác, null khi chỉ
 *  có coach) + stage (chiến lược phỏng vấn, null khi vòng do user tự thêm). */
interface Round {
  step: StepData | null;
  stage: CoachStage | null;
  label: string;
  hint: string | null;
}

export default function ApplyBriefPage({ applicationId, fallback }: ApplyBriefPageProps) {
  const [brief, setBrief] = useState<ApplyBrief | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tailoring, setTailoring] = useState(false);
  const [planning, setPlanning] = useState(false);
  // ADR-309: dialog xác nhận trước khi regen lộ trình (bộc lộ 1 credit) — nút
  // regen cũ bấm im lặng → trừ credit bất ngờ. creditsLeft=null = đang tải.
  const [planConfirmOpen, setPlanConfirmOpen] = useState(false);
  const [creditsLeft, setCreditsLeft] = useState<number | null>(null);
  const [coaching, setCoaching] = useState(false);
  const [coachError, setCoachError] = useState<string | null>(null);
  const [coachErrorCode, setCoachErrorCode] = useState<string | null>(null);
  // Vòng đang mở trong framed stepper (ADR-172) + refs cho focus handoff.
  const [roundIdx, setRoundIdx] = useState(0);
  // Hướng chuyển vòng gần nhất (ADR-174): +1 = đi tới, -1 = lùi — panel
  // slide theo hướng này (motion), tạo cảm giác "đi" dọc quy trình.
  const [roundDir, setRoundDir] = useState(1);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const prevRef = useRef<HTMLButtonElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const [busyStepId, setBusyStepId] = useState<string | null>(null);
  const [editingStepId, setEditingStepId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [addingStep, setAddingStep] = useState(false);
  const [newStepLabel, setNewStepLabel] = useState('');
  // Form "Đặt lịch" cho một bước (tự chứa trong trang).
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [coachConfirmOpen, setCoachConfirmOpen] = useState(false);
  const [scheduleKind, setScheduleKind] = useState<EventKind>('deadline');
  const [scheduleTitle, setScheduleTitle] = useState('');
  const [scheduleAt, setScheduleAt] = useState('');
  // Notes prefill từ stage coach (draft) — gửi kèm POST /api/events khi có.
  const [scheduleNotes, setScheduleNotes] = useState('');
  // Hint thời điểm của AI (timelineHint) — CHỈ hiển thị trong dialog, không
  // bao giờ parse thành mốc giờ (ADR-005).
  const [scheduleHint, setScheduleHint] = useState<string | null>(null);
  // Lưu xong → dialog chuyển sang trạng thái thành công kèm link Google Calendar.
  const [scheduleSaved, setScheduleSaved] = useState(false);
  const [savingEvent, setSavingEvent] = useState(false);
  // ADR-308: "phiên" của vòng theo dõi lần sinh ở server — bump để hủy mọi vòng
  // poll đang treo (bấm tạo mới / đổi applicationId / rời trang).
  const coachWaitSeq = useRef(0);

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
        if (cancelled) return;
        setBrief(data);
        // ADR-308: mở lại trang giữa chừng có lần sinh đang chạy → hiện tiếp
        // màn "Đang tạo…" và theo dõi job cũ — KHÔNG sinh mới, không trừ credit lần 2.
        if (!data.coach && data.coachJob?.status === 'running') resumeCoachJobFromBrief();
      })
      .catch((err: unknown) => {
        if (!cancelled) setError((err as Error).message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      coachWaitSeq.current += 1;
    };
  }, [applicationId]);

  /** Mở dialog xác nhận regen (ADR-309) + kéo số credit còn lại cho label. */
  function openPlanConfirm(): void {
    setPlanConfirmOpen(true);
    fetch('/api/credits/overview')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const data = d as { balances?: { credits?: number } } | null; // r.json() → unknown
        if (typeof data?.balances?.credits === 'number') setCreditsLeft(data.balances.credits);
      })
      .catch(() => undefined);
  }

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

  /** Hỏi server trạng thái lần sinh mới nhất (null = lỗi mạng / không có job). */
  async function fetchCoachJob(): Promise<CoachJobView | null> {
    try {
      const res = await fetch(`/api/applications/${applicationId}/coach`);
      if (!res.ok) return null;
      const data = (await res.json().catch(() => ({}))) as { job?: CoachJobView | null };
      return data.job ?? null;
    } catch {
      return null;
    }
  }

  /** Job failed → copy + mã lỗi đúng loại (đủ điều kiện hiện panel nạp credit). */
  function failFromJob(job: CoachJobView): void {
    if (job.error === 'credits_exhausted') {
      setCoachErrorCode(TOPUP_EXHAUSTED_CODE);
      setCoachError('Bạn đã dùng hết Job AI của tài khoản này — nạp thêm để tạo chiến lược phỏng vấn.');
      return;
    }
    setCoachErrorCode(null);
    setCoachError(
      job.error === 'llm_failed'
        ? COACH_LLM_FAILED_MESSAGE
        : job.error === 'abandoned'
          ? COACH_INTERRUPTED_MESSAGE
          : COACH_INTERNAL_ERROR_MESSAGE
    );
  }

  /** Yêu cầu server chốt + hoàn credit job chết (tim ngưng) — không sinh mới. */
  async function releaseDeadCoachJob(): Promise<void> {
    await fetch(`/api/applications/${applicationId}/coach`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ release: true }),
    }).catch(() => undefined);
  }

  /**
   * Theo dõi lần sinh đang chạy ở server: poll GET /coach tới khi done (nạp
   * brief — playbook ghép vào UI), failed (báo lỗi — credit đã hoàn), hoặc tim
   * ngưng (job chết → chốt + hoàn NGAY rồi báo gián đoạn). seq hủy được vòng
   * khi user bấm tạo mới / đổi trang giữa chừng.
   */
  async function waitForCoachJob(seq: number): Promise<void> {
    const deadline = Date.now() + COACH_WAIT_MAX_MS;
    let failedPolls = 0;
    try {
      while (seq === coachWaitSeq.current) {
        await sleep(COACH_POLL_MS);
        if (seq !== coachWaitSeq.current) return;
        const job = await fetchCoachJob();
        if (!job) {
          failedPolls += 1;
          if (failedPolls >= COACH_MAX_FAILED_POLLS) {
            // Mạng đứt kéo dài — dừng "đang tạo", nạp lại brief cho chắc.
            await refetchBrief();
            return;
          }
        } else if (job.status === 'done') {
          await refetchBrief();
          return;
        } else if (job.status === 'failed') {
          failFromJob(job);
          return;
        } else if (!job.alive) {
          // Tim ngưng = worker đã bị huỷ (thường do trang đã tải lại giữa chừng
          // lần trước) — chốt + hoàn credit ngay rồi báo gián đoạn, không tự sinh lại.
          await releaseDeadCoachJob();
          setCoachErrorCode(null);
          setCoachError(COACH_INTERRUPTED_MESSAGE);
          return;
        }
        if (Date.now() > deadline) {
          await refetchBrief();
          return;
        }
      }
    } finally {
      if (seq === coachWaitSeq.current) setCoaching(false);
    }
  }

  /** Mở trang thấy job đang chạy (sau reload) — hiện tiếp màn chờ, theo dõi. */
  function resumeCoachJobFromBrief(): void {
    setCoaching(true);
    setCoachError(null);
    setCoachErrorCode(null);
    const seq = ++coachWaitSeq.current;
    void waitForCoachJob(seq);
  }

  async function generateCoach(): Promise<void> {
    if (coaching) return;
    setCoaching(true);
    setCoachError(null);
    setCoachErrorCode(null);
    const seq = ++coachWaitSeq.current;
    try {
      let pending = false;
      try {
        const res = await fetch(`/api/applications/${applicationId}/coach`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        });
        const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string; pending?: boolean };
        if (!res.ok) {
          const failure = new Error(data.message ?? data.error ?? `Lỗi ${res.status}`) as Error & { code?: string };
          failure.code = data.error;
          throw failure;
        }
        // 202 = server đã có job đang chạy (tải lại trang / tab thứ hai) —
        // theo dõi tiếp, KHÔNG trừ credit lần 2.
        pending = data.pending === true;
      } catch (err) {
        // POST gãy (mạng đứt/tải lại) KHÔNG có nghĩa là server đã dừng — hỏi
        // trạng thái job trước khi báo lỗi, để không ai phải bấm lại và bị trừ tiếp.
        const job = await fetchCoachJob();
        if (!job || job.status !== 'running') throw err;
        pending = true;
      }
      if (seq !== coachWaitSeq.current) return;
      if (pending) {
        await waitForCoachJob(seq);
        return;
      }
      await refetchBrief();
    } catch (err) {
      if (seq !== coachWaitSeq.current) return;
      setCoachError(friendlyCoachError(err));
      setCoachErrorCode((err as Error & { code?: string }).code ?? null);
    } finally {
      if (seq === coachWaitSeq.current) setCoaching(false);
    }
  }

  // ADR-285: KHÔNG auto-sinh coach khi mở trang — mọi lần tạo tốn 1 credit,
  // phải là hành động chủ đích qua CTA + dialog xác nhận (supersedes auto-fire
  // ADR-163; hasTicket guard ADR-269/272 đã dỡ theo ADR-285).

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
    setBrief((prev) => (prev ? { ...prev, steps: prev.steps.map((s) => (s.id === step.id ? { ...s, label: trimmed } : s)) } : prev));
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
      if (!res.ok || !data.id) throw apiErrorWithCode(data.message ?? data.error ?? `Lỗi ${res.status}`, data.error);
      // CV đã tách sang trang riêng (ADR-166) — tạo xong mở thẳng bản xem trước/in.
      window.location.assign(`/cv/${data.id}`);
    } catch (err) {
      // Hết credit AI → nút "Nâng cấp" thẳng trang mua trong app (ADR-223/274)
      const e = err as Error & { code?: string };
      toast.error(`Tạo CV thất bại: ${e.message}`, {
        ...(e.code === TOPUP_EXHAUSTED_CODE ? { action: topupToastAction() } : {}),
      });
      setTailoring(false);
    }
  }

  function openSchedule(step: StepData): void {
    setScheduleKind(suggestKindForLabel(step.label));
    setScheduleTitle(step.label);
    setScheduleNotes('');
    setScheduleHint(null);
    setScheduleAt(defaultStartValue());
    setScheduleSaved(false);
    setScheduleOpen(true);
  }

  /** Đặt lịch cho vòng CHỈ có dự đoán AI (chưa có step): prefill từ
   *  buildStageEventDraft — kind interview, tiêu đề "vòng · vị trí", notes
   *  mục tiêu + chiến thuật + checklist prep. Mốc giờ user tự chọn
   *  (timelineHint chỉ là hint hiển thị — ADR-005, không parse). */
  function openStageSchedule(stage: CoachStage): void {
    const draft = buildStageEventDraft(stage, app.jobTitle);
    setScheduleKind('interview');
    setScheduleTitle(draft.title);
    setScheduleNotes(draft.notes);
    setScheduleHint(stage.timelineHint);
    setScheduleAt(defaultStartValue());
    setScheduleSaved(false);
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
          // Chỉ gửi notes khi có nội dung (flow step cũ gửi body y như trước).
          ...(scheduleNotes.trim() ? { notes: scheduleNotes } : {}),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) throw new Error(data.message ?? data.error ?? `Lỗi ${res.status}`);
      toast.success('Đã thêm vào lịch ứng tuyển — xem trên trang Lịch.');
      // Không đóng ngay: dialog chuyển sang trạng thái thành công kèm link
      // "Mở trong Google Calendar" (template URL dựng client-side).
      setScheduleSaved(true);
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
  const coachPrep = brief?.coach?.prep ?? null;
  const needsTopup = coachErrorCode === TOPUP_EXHAUSTED_CODE;
  const steps = brief?.steps ?? [];
  const events = brief?.events ?? [];
  const stepsDone = steps.filter((s) => s.state === 'done').length;
  const hasOutcome = steps.some((s) => s.outcome !== null);
  const isReady = !!match && match.score >= 70;
  const score = match?.score ?? app.score ?? null;
  const canRegen = steps.length > 0 && stepsDone === 0 && !hasOutcome;
  // Link template Google Calendar cho sự kiện VỪA lưu (trạng thái thành công
  // của dialog đặt lịch) — null khi startsAt lỗi shape → UI ẩn link.
  const scheduleGcalUrl = scheduleSaved
    ? googleCalendarEventUrl({
        title: scheduleTitle.trim() || fallback.jobTitle,
        startsAt: scheduleAt,
        kind: scheduleKind,
        notes: scheduleNotes,
      })
    : null;
  // ADR-285: chưa có coach + chưa lỗi → hero CTA chờ user bấm (mở trang không
  // bao giờ tự tốn credit); bấm CTA → dialog xác nhận → coaching → loading.
  const awaitingStart = !loading && !error && steps.length === 0 && !coachPrep && !coachError;
  const generating = awaitingStart && coaching;

  // Vòng của luồng ADR-172: steps làm trục (nguồn thao tác); stage coach khớp
  // theo index (steps seed từ stages). Steps rỗng nhưng có coach → xem được
  // (không thao tác). Clamp index render-time khi danh sách co lại.
  const coachStages = coachPrep?.stages ?? null;
  const rounds: Round[] =
    steps.length > 0
      ? steps.map((step, i) => ({
          step,
          stage: coachStages && i < coachStages.length ? coachStages[i] : null,
          label: step.label,
          hint: step.timelineHint,
        }))
      : coachStages
        ? coachStages.map((stage) => ({ step: null, stage, label: stage.label, hint: stage.timelineHint }))
        : [];
  const idx = Math.min(roundIdx, Math.max(rounds.length - 1, 0));
  const round = rounds[idx] ?? null;
  const isFinalRound = idx === rounds.length - 1;

  function tileStateFor(r: Round, i: number): TileState {
    if (i === idx) return 'active';
    const step = r.step;
    if (!step || step.state !== 'done') return 'todo';
    if (step.outcome === 'offer') return 'offer';
    if (step.outcome === 'reject') return 'reject';
    return 'done';
  }

  /** Chọn vòng (ADR-172/174) — ghi hướng chuyển để panel slide đúng chiều;
   *  focus handoff: nút ‹ › vừa disable ở đầu chuỗi thì chuyển focus sang
   *  nút kia (không mất vòng focus). */
  function selectRound(i: number, fromArrows = false): void {
    const clamped = Math.max(0, Math.min(rounds.length - 1, i));
    setRoundDir(clamped >= idx ? 1 : -1);
    setRoundIdx(clamped);
    if (fromArrows) {
      if (clamped === 0) nextRef.current?.focus();
      else if (clamped === rounds.length - 1) prevRef.current?.focus();
    }
  }

  const jobHeading = (
    <>
      <h1 className="flex items-center gap-1.5 text-[20px] font-bold leading-6 tracking-[-0.015em] text-foreground">
        <span className="truncate">{app.jobTitle}</span>
        <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 group-hover:text-primary" aria-hidden="true" />
      </h1>
      <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1">
        <span className="truncate text-[12px] text-muted-foreground">{app.jobCompany}</span>
        {(score !== null || steps.length > 0 || hasOutcome || (match && !hasOutcome)) && (
          <>
            {score !== null && (
              <span
                className={cn('rounded px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums', scorePillClass(score))}
                title={`Điểm phù hợp ${score}/100`}
              >
                {score}/100
              </span>
            )}
            {steps.length > 0 && (
              <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums text-muted-foreground" title="Tiến độ các bước">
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
          </>
        )}
      </div>
    </>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 sm:gap-5">
      {/* Header gọn: lối về + thông tin vị trí + hành động cùng một hàng trên desktop. */}
      <div className="no-print flex flex-col gap-2.5 border-b border-border pb-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
          <Button variant="ghost" size="sm" href="/dashboard/board" className="h-8 shrink-0 gap-1 px-2 text-xs">
            <ArrowLeftIcon className="size-3.5" />
            <span className="hidden sm:inline">Theo dõi</span>
          </Button>
          {app.jobId ? (
            <a
              href={`/jobs/${app.jobId}`}
              aria-label={`Xem chi tiết việc làm: ${app.jobTitle}`}
              className="group min-w-0 rounded-sm"
            >
              {jobHeading}
            </a>
          ) : (
            <div className="min-w-0">{jobHeading}</div>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {/* CV riêng tách hẳn sang trang /cv/[id] (ADR-166) — nút vào duy nhất
              ở đây. ADR-285: luôn hiển thị; bấm tạo mới = trừ 1 credit như mọi
              tính năng AI (dialog xác nhận ở client tailor chủ động bấm). */}
          {!loading && tailored?.cv ? (
            <Button variant="default" size="sm" href={`/cv/${tailored.id}`} className="h-8 gap-1.5 text-xs font-semibold">
              <FileTextIcon className="size-3.5" />
              <span>Xem CV riêng</span>
            </Button>
          ) : !loading ? (
            <Button
              variant={tailored ? 'outline' : 'default'}
              size="sm"
              className="h-8 gap-1.5 text-xs font-semibold"
              onClick={() => void generateCv()}
              disabled={tailoring}
            >
              {tailoring ? <Loader2Icon className="size-3.5 animate-spin" /> : <SparklesIcon className="size-3.5" />}
              <span>{tailoring ? 'Đang tạo CV…' : tailored ? 'Tạo lại CV riêng' : 'Tạo CV riêng'}</span>
            </Button>
          ) : null}
          {app.jobUrl && (
            <a href={app.jobUrl} target="_blank" rel="noopener noreferrer" className="inline-flex h-8 items-center gap-1.5 px-2 text-xs font-medium text-muted-foreground underline decoration-border underline-offset-4 transition-colors hover:text-foreground">
              <ExternalLinkIcon className="size-3.5" />
              <span>Xem tin gốc</span>
            </a>
          )}
        </div>
      </div>

      {/* Pane thống nhất (ADR-167/172) — MỘT khung chứa toàn bộ: bar vòng ngang
           (tên vòng tự xuống dòng, cuộn khi thiếu chỗ) + panel vòng đang chọn
           + khu phụ hairline. */}
      <div className={cn(
        'no-print flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(0,0,0,0.04)]',
        (loading || generating) && 'min-h-80'
      )}>
        {/* Frame header — stepper bar các vòng */}
        {generating || !round ? null : (
          <div
            className="border-b border-border bg-muted/60 p-1.5"
            role="tablist"
            aria-label="Các vòng ứng tuyển"
            onKeyDown={(e) => {
              if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
              e.preventDefault();
              const dir = e.key === 'ArrowRight' ? 1 : -1;
              const next = Math.max(0, Math.min(rounds.length - 1, idx + dir));
              selectRound(next);
              tabRefs.current[next]?.focus();
            }}
          >
            <div className="flex w-full items-stretch gap-1 overflow-x-auto">
              {rounds.map((r, i) => {
                const state = tileStateFor(r, i);
                return (
                  <div key={r.step?.id ?? `stage-${i}`} className="flex min-w-32 flex-1 items-center gap-1">
                    <button
                      ref={(el) => {
                        tabRefs.current[i] = el;
                      }}
                      type="button"
                      role="tab"
                      aria-selected={i === idx}
                      onClick={() => selectRound(i)}
                      className={cn(
                        'flex min-h-full min-w-0 flex-1 cursor-pointer items-start gap-2 rounded-lg px-2 py-2 text-start transition-colors',
                        // Vòng đang chọn = thumb đen cả nút (ADR-171 "đang chọn
                        // = đen"); các vòng khác chỉ hover nhẹ trên bar muted.
                        state === 'active'
                          ? 'bg-foreground text-background shadow-sm'
                          : 'hover:bg-background/60'
                      )}
                    >
                      <RoundTile state={state} n={i + 1} />
                      <span
                        className={cn(
                          'min-w-0 whitespace-normal break-words pt-0.5 text-[12px] leading-4',
                          state === 'active' ? 'font-bold text-background' : 'font-semibold text-foreground/75'
                        )}
                      >
                        {r.label}
                      </span>
                      {state !== 'active' && (
                        <span className="sr-only">{state === 'todo' ? ', chưa đến' : ', hoàn thành'}</span>
                      )}
                    </button>
                    {i < rounds.length - 1 && (
                      <MoveRightIcon
                        className={cn(
                          'mx-0.5 size-3.5 shrink-0 transition-colors duration-300 rtl:rotate-180',
                          i < idx ? 'text-foreground/50' : 'text-foreground/25'
                        )}
                        aria-hidden="true"
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Frame panel — nội dung VÒNG ĐANG CHỌN */}
        <div
          className={cn('flex min-h-0 flex-1 flex-col p-4 sm:p-6', (loading || generating) && 'p-0')}
          role="tabpanel"
          aria-label="Nội dung vòng đang chọn"
        >
          {loading ? (
            <CoachLoadingState fetching />
          ) : error ? (
            <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
              <p className="text-[13px] text-muted-foreground">{error}</p>
              <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => void refetchBrief()}>
                <RotateCwIcon className="size-3.5" /> Thử lại
              </Button>
            </div>
          ) : generating ? (
            <CoachLoadingState />
          ) : !round ? (
            /* Chưa có gì: chưa tạo lần nào (ADR-285) → hero CTA xác nhận tốn
               1 credit; có lỗi → phân nhánh hết credit (CTA nạp) hay lỗi
               tạm thời (Thử lại). */
            awaitingStart ? (
              <MotionConfig reducedMotion="user">
                <div className="flex flex-1 items-center px-5 py-8 sm:px-8 lg:px-12" role="status" aria-live="polite">
                  <div className="mx-auto grid w-full max-w-4xl items-center gap-7 md:grid-cols-[minmax(13rem,0.8fr)_minmax(0,1.2fr)] md:gap-10">
                    <div className="relative mx-auto h-52 w-60 max-w-full" aria-hidden="true">
                      <div className="absolute inset-3 rounded-[2rem] bg-gradient-to-br from-violet-100 via-sky-50 to-amber-50" />
                      <div className="absolute inset-7 rounded-full border border-dashed border-primary/20" />
                      <div className="absolute left-1/2 top-1/2 size-36 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary/10 blur-2xl" />
                      <motion.div
                        className="absolute left-[4.35rem] top-7 z-10 h-40 w-28 rounded-2xl border border-white/90 bg-white p-3 shadow-xl shadow-violet-900/10"
                        animate={{ y: [0, -7, 0], rotate: [-3, -1, -3] }}
                        transition={{ duration: 4.5, repeat: Infinity, ease: 'easeInOut' }}
                      >
                        <div className="flex items-center gap-2">
                          <span className="grid size-8 place-items-center rounded-xl bg-violet-100 text-violet-700">
                            <FileTextIcon className="size-4" />
                          </span>
                          <span className="text-[11px] font-bold text-foreground">CV riêng</span>
                        </div>
                        <div className="mt-4 flex flex-col gap-2">
                          <span className="h-1.5 w-full rounded-full bg-slate-200" />
                          <span className="h-1.5 w-4/5 rounded-full bg-slate-200" />
                          <span className="h-1.5 w-11/12 rounded-full bg-sky-200" />
                          <span className="h-1.5 w-3/5 rounded-full bg-slate-200" />
                        </div>
                        <div className="mt-4 flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2 py-1.5 text-[10px] font-semibold text-emerald-700">
                          <CheckIcon className="size-3" /> Sẵn sàng ứng tuyển
                        </div>
                      </motion.div>
                      <motion.span
                        className="absolute left-1 top-14 z-20 grid size-11 place-items-center rounded-2xl border border-sky-100 bg-white text-sky-600 shadow-lg shadow-sky-900/10"
                        animate={{ y: [0, 6, 0], rotate: [4, 0, 4] }}
                        transition={{ duration: 3.8, repeat: Infinity, ease: 'easeInOut', delay: 0.3 }}
                      >
                        <ListChecksIcon className="size-5" />
                      </motion.span>
                      <motion.span
                        className="absolute right-0 top-20 z-20 grid size-12 place-items-center rounded-2xl border border-amber-100 bg-white text-amber-600 shadow-lg shadow-amber-900/10"
                        animate={{ y: [0, -6, 0], rotate: [-4, 1, -4] }}
                        transition={{ duration: 4.2, repeat: Infinity, ease: 'easeInOut', delay: 0.6 }}
                      >
                        <SparklesIcon className="size-5" />
                      </motion.span>
                      <span className="absolute bottom-4 left-7 size-2 rounded-full bg-emerald-400" />
                      <span className="absolute right-8 top-5 size-2 rounded-full bg-violet-400" />
                    </div>

                    <div className="min-w-0 text-center md:text-left">
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-200 bg-violet-50 px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.08em] text-violet-700">
                        <SparklesIcon className="size-3.5" /> Theo từng vị trí
                      </span>
                      <h2 className="mt-3 text-xl font-bold tracking-[-0.02em] text-foreground sm:text-2xl">
                        Bắt đầu chuẩn bị cho vị trí này
                      </h2>
                      <p className="mt-2 max-w-xl text-[13px] leading-6 text-muted-foreground">
                        Mỗi lần tạo mới dùng 1 Job AI — xác nhận trước khi tạo. Lỗi hệ thống được hoàn Job.
                      </p>
                      <div className="mt-4 flex flex-wrap justify-center gap-2 md:justify-start">
                        <span className="rounded-md bg-violet-50 px-2.5 py-1.5 text-[11px] font-semibold text-violet-700">CV riêng</span>
                        <span className="rounded-md bg-sky-50 px-2.5 py-1.5 text-[11px] font-semibold text-sky-700">Lộ trình học</span>
                        <span className="rounded-md bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-700">Chiến lược phỏng vấn</span>
                        <span className="rounded-md bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700">Chấm lại điểm</span>
                      </div>
                      <Button size="sm" className="mt-5 h-10 gap-2 px-4 shadow-md shadow-primary/20" onClick={() => setCoachConfirmOpen(true)} disabled={coaching}>
                        {coaching ? <Loader2Icon className="size-4 animate-spin" /> : <SparklesIcon className="size-4" />}
                        {coaching ? 'Đang tạo…' : 'Tạo chiến lược phỏng vấn'}
                      </Button>
                    </div>
                  </div>
                </div>
              </MotionConfig>
            ) : needsTopup ? (
              <MotionConfig reducedMotion="user">
                <div className="flex flex-1 items-center px-5 py-8 sm:px-8 lg:px-12" role="status" aria-live="polite">
                  <div className="mx-auto grid w-full max-w-4xl items-center gap-6 md:grid-cols-[13rem_minmax(0,1fr)] md:gap-10">
                    <div className="relative mx-auto grid h-48 w-52 place-items-center" aria-hidden="true">
                      <div className="absolute inset-3 rounded-[2rem] border border-amber-200 bg-amber-50" />
                      <motion.div
                        className="relative z-10 w-36 rotate-[-3deg] rounded-2xl border border-border bg-white p-3.5 shadow-xl shadow-amber-900/10"
                        animate={{ y: [0, -5, 0], rotate: [-3, -1, -3] }}
                        transition={{ duration: 4, repeat: Infinity, ease: 'easeInOut' }}
                      >
                        <div className="flex items-center justify-between">
                          <span className="grid size-9 place-items-center rounded-xl bg-amber-100 text-amber-700">
                            <TicketIcon className="size-5" />
                          </span>
                          <span className="rounded-md bg-rose-50 px-2 py-1 font-mono text-[10px] font-bold text-rose-700">0 CÒN</span>
                        </div>
                        <p className="mt-3 text-[10px] font-bold uppercase tracking-[0.1em] text-muted-foreground">Job còn lại</p>
                        <div className="mt-2 flex gap-1" aria-hidden="true">
                          <span className="h-1.5 flex-1 rounded-full bg-amber-300" />
                          <span className="h-1.5 flex-1 rounded-full bg-amber-300" />
                          <span className="h-1.5 flex-1 rounded-full bg-amber-300" />
                        </div>
                        <div className="mt-3 flex items-center gap-1.5 rounded-lg bg-rose-50 px-2 py-1.5 text-[10px] font-semibold text-rose-700">
                          <XCircleIcon className="size-3" /> Đã dùng hết Job
                        </div>
                      </motion.div>
                      <motion.span
                        className="absolute left-1 top-12 z-20 grid size-11 place-items-center rounded-2xl border border-sky-100 bg-white text-sky-600 shadow-lg shadow-sky-900/10"
                        animate={{ y: [0, 5, 0], rotate: [4, 0, 4] }}
                        transition={{ duration: 3.6, repeat: Infinity, ease: 'easeInOut', delay: 0.2 }}
                      >
                        <FileTextIcon className="size-5" />
                      </motion.span>
                      <motion.span
                        className="absolute right-0 top-20 z-20 grid size-12 place-items-center rounded-2xl border border-violet-100 bg-white text-violet-700 shadow-lg shadow-violet-900/10"
                        animate={{ y: [0, -5, 0], rotate: [-4, 1, -4] }}
                        transition={{ duration: 4.2, repeat: Infinity, ease: 'easeInOut', delay: 0.5 }}
                      >
                        <SparklesIcon className="size-5" />
                      </motion.span>
                      <span className="absolute bottom-5 left-7 size-2 rounded-full bg-emerald-400" />
                      <span className="absolute right-8 top-5 size-2 rounded-full bg-sky-400" />
                    </div>

                    <div className="min-w-0 text-left">
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-300 bg-rose-50 px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.08em] text-rose-800">
                        <XCircleIcon className="size-3.5" aria-hidden="true" /> Hết Job AI · cần nạp thêm
                      </span>
                      <h2 className="mt-3 text-xl font-bold tracking-[-0.02em] text-foreground sm:text-2xl">
                        {app.jobTitle}
                      </h2>
                      {app.jobCompany && <p className="mt-1 text-[13px] font-semibold text-muted-foreground">{app.jobCompany}</p>}
                      <p className="mt-2 max-w-xl text-[13px] leading-6 text-muted-foreground">
                        <span className="font-bold text-rose-700">Bạn đã dùng hết Job AI.</span>{' '}
                        Nạp thêm Job để tạo chiến lược phỏng vấn cho vị trí này và các công cụ AI khác.
                      </p>
                      <div className="mt-4 flex flex-wrap gap-2">
                        <span className="rounded-md bg-violet-50 px-2.5 py-1.5 text-[11px] font-semibold text-violet-700">Chiến lược phỏng vấn</span>
                        <span className="rounded-md bg-sky-50 px-2.5 py-1.5 text-[11px] font-semibold text-sky-700">Lộ trình học</span>
                        <span className="rounded-md bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700">CV riêng</span>
                      </div>
                      <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
                        <Button size="sm" className="h-10 gap-2 px-4 shadow-md shadow-primary/20" href="/upgrade">
                          <TicketIcon className="size-4" aria-hidden="true" /> Nạp Job
                        </Button>
                        <a href="/pricing" className="text-[12px] font-semibold text-muted-foreground underline decoration-border underline-offset-4 transition-colors hover:text-foreground">
                          Xem gói và giá
                        </a>
                      </div>
                    </div>
                  </div>
                </div>
              </MotionConfig>
            ) : (
              /* Lỗi tạm thời (đã hoàn credit): hero minh họa có animation kể
                  đúng nghĩa "bút bị gãy giữa chừng — thử lại" (ADR-337, cùng
                  ngôn ngữ hero dialog family ADR-281/292) + dòng trấn an hoàn
                  Job; nút Thử lại center trên mobile, phải trên desktop. */
              <div className="flex flex-1 items-center px-5 py-8 sm:px-8 lg:px-12" role="status" aria-live="polite">
                <div className="mx-auto flex w-full max-w-xl flex-col items-stretch">
                  {/* Hero: tài liệu playbook dở dang — dòng cuối đứt quãng kèm
                      con trỏ nháy, bút tia lửa, vòng retry xoay, warning pulse. */}
                  <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-amber-50 via-white to-indigo-50">
                    <span className="pointer-events-none absolute -left-8 -top-10 size-28 rounded-full bg-amber-200/40 blur-2xl" aria-hidden="true" />
                    <span className="pointer-events-none absolute -bottom-10 right-10 size-24 rounded-full bg-primary/10 blur-xl" aria-hidden="true" />
                    <svg viewBox="0 0 520 150" className="relative mx-auto block h-32 w-full sm:h-36" fill="none" aria-hidden="true">
                      <defs>
                        <pattern id="ce-dots" width="12" height="12" patternUnits="userSpaceOnUse">
                          <circle cx="1.5" cy="1.5" r="1.1" className="fill-primary/25" />
                        </pattern>
                      </defs>

                      {/* Trang trí rải: lưới chấm, dấu cộng, vòng, tam giác */}
                      <rect x="418" y="14" width="58" height="38" rx="6" fill="url(#ce-dots)" />
                      <path d="M64 24v10M59 29h10" className="stroke-sky-400/60" strokeWidth="1.5" strokeLinecap="round" />
                      <circle cx="490" cy="118" r="7" className="stroke-violet-400/60" strokeWidth="1.5" />
                      <path d="M30 100l7.5 13h-15Z" className="fill-rose-400/50" />
                      <circle cx="466" cy="52" r="2" className="fill-amber-400/70" />
                      <circle cx="96" cy="126" r="2" className="fill-emerald-400/60" />

                      {/* Tài liệu playbook dở dang: 3 dòng đã viết + dòng cuối
                          đứt quãng (match-dash) + con trỏ nháy (match-pulse) */}
                      <g className="motion-safe:animate-[match-float_3.6s_ease-in-out_infinite]">
                        <rect x="182" y="22" width="152" height="106" rx="10" className="fill-card stroke-border" strokeWidth="2.5" />
                        <rect x="200" y="40" width="52" height="6" rx="3" className="fill-amber-300/70" />
                        <rect x="200" y="56" width="116" height="5" rx="2.5" className="fill-foreground/20" />
                        <rect x="200" y="68" width="96" height="5" rx="2.5" className="fill-foreground/15" />
                        <rect x="200" y="80" width="108" height="5" rx="2.5" className="fill-foreground/10" />
                        <path d="M200 96h70" className="stroke-foreground/25 motion-safe:animate-[match-dash_1.1s_linear_infinite]" strokeWidth="3" strokeDasharray="6 7" strokeLinecap="round" />
                        <rect x="276" y="93" width="9" height="10" rx="1.5" className="fill-primary/70 motion-safe:animate-[match-pulse_1.4s_ease-in-out_infinite]" style={{ transformOrigin: '280px 98px' }} />
                        <circle cx="205" cy="115" r="2" className="fill-primary/40" />
                        <circle cx="213" cy="115" r="2" className="fill-primary/25" />
                      </g>

                      {/* Bút gãy tia lửa + vòng retry xoay quanh */}
                      <g className="motion-safe:animate-[match-float_2.6s_ease-in-out_infinite]" style={{ transformOrigin: '404px 84px' }}>
                        <path d="M394 96l26-26" className="stroke-sky-500" strokeWidth="6" strokeLinecap="round" />
                        <path d="M394 96l-8 8" className="stroke-sky-300" strokeWidth="6" strokeLinecap="round" />
                        <circle cx="422" cy="68" r="2.5" className="fill-sky-400" />
                      </g>
                      <g className="motion-safe:animate-[spin_7s_linear_infinite]" style={{ transformOrigin: '404px 84px' }}>
                        <circle cx="404" cy="84" r="34" className="stroke-primary/35" strokeWidth="2.5" strokeDasharray="8 9" strokeLinecap="round" />
                        <path d="M438 84h10" className="stroke-primary/50" strokeWidth="2.5" strokeLinecap="round" />
                        <path d="m444 79 6 5-6 5" className="stroke-primary/50" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                      </g>

                      {/* Warning bubble pulse */}
                      <g className="motion-safe:animate-[match-pulse_2.2s_ease-in-out_infinite]" style={{ transformOrigin: '360px 32px' }}>
                        <rect x="342" y="14" width="36" height="36" rx="10" className="fill-amber-100 stroke-amber-300" strokeWidth="2.5" />
                        <path d="M360 24l7.5 13h-15Z" className="fill-amber-500" />
                        <rect x="359" y="30" width="2.6" height="5" rx="1.3" className="fill-amber-700" />
                        <circle cx="360.3" cy="37.5" r="1.4" className="fill-amber-700" />
                      </g>

                      {/* Sparkle 4 cánh */}
                      <path
                        d="M120 60c.9 4.7 2.1 5.9 6.8 6.8-4.7.9-5.9 2.1-6.8 6.8-.9-4.7-2.1-5.9-6.8-6.8 4.7-.9 5.9-2.1 6.8-6.8Z"
                        className="fill-amber-400 motion-safe:animate-[match-pulse_2.4s_ease-in-out_infinite]"
                        style={{ transformOrigin: '120px 67px' }}
                      />
                      <path
                        d="M470 84c.8 4 1.8 5 5.8 5.8-4 .8-5 1.8-5.8 5.8-.8-4-1.8-5-5.8-5.8 4-.8 5-1.8 5.8-5.8Z"
                        className="fill-violet-400 motion-safe:animate-[match-pulse_2.8s_ease-in-out_infinite]"
                        style={{ transformOrigin: '470px 90px' }}
                      />
                    </svg>
                  </div>

                  <div className="mt-4 flex min-w-0 items-start gap-3.5">
                    <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-amber-200 bg-amber-50 text-amber-600">
                      <TriangleAlertIcon className="size-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <h2 className="text-[15px] font-semibold leading-6 text-foreground">Chiến lược phỏng vấn chưa tạo được</h2>
                      <p className="mt-1 text-[13px] leading-5 text-muted-foreground">
                        {coachError ?? 'Chưa có dữ liệu cho vị trí này.'}
                      </p>
                      <p className="mt-2 flex items-center gap-1.5 text-[12px] leading-5 text-muted-foreground">
                        <ShieldCheckIcon className="size-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
                        Lỗi tạm thời — Job của lần chạy hỏng đã được hoàn lại, thử lại không tốn thêm Job.
                      </p>
                    </div>
                  </div>

                  <div className="mt-5 flex justify-center sm:justify-end">
                    <Button size="sm" className="h-10 shrink-0 gap-2 px-4" onClick={() => void generateCoach()} disabled={coaching}>
                      {coaching ? <Loader2Icon className="size-4 animate-spin" /> : <RotateCwIcon className="size-4" aria-hidden="true" />}
                      Thử lại
                    </Button>
                  </div>
                </div>
              </div>
            )
          ) : (
            round && (
              <MotionConfig reducedMotion="user">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={round.step?.id ?? `stage-${idx}`}
                    initial={{ opacity: 0, x: 16 * roundDir }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -12 * roundDir }}
                    transition={{ duration: 0.16, ease: 'easeOut' }}
                    className="flex flex-col"
                  >
              {/* Tiêu đề vòng GỌP HÀNG với mono "x/N" (ADR-174 — gọn); ‹ ›
                  chuyển vòng nằm cạnh tiêu đề thay vì hàng riêng dưới panel —
                  khỏi cuộn hết nội dung mới tới nút "Vòng sau". */}
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                    <span className="shrink-0 font-mono text-[11px] font-bold uppercase tracking-[0.08em] text-foreground/55">
                      Vòng {idx + 1}/{rounds.length}
                      {round.step?.state === 'done' && (
                        <span className="text-emerald-600"> · đã xong</span>
                      )}
                    </span>
                    {editingStepId === round.step?.id ? (
                      <input
                        autoFocus
                        defaultValue={round.label}
                        onChange={(e) => setEditLabel(e.target.value)}
                        onFocus={(e) => e.target.select()}
                        onBlur={() => round.step && saveStepLabel(round.step, editLabel)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && round.step) saveStepLabel(round.step, editLabel);
                          if (e.key === 'Escape') setEditingStepId(null);
                        }}
                        className="h-8 min-w-0 max-w-full rounded-md border border-input bg-card px-2 text-[15px] font-bold text-foreground outline-none"
                        aria-label={`Đổi tên bước ${round.label}`}
                      />
                    ) : (
                      <h2 className="min-w-0 text-[15px] font-bold leading-6 text-foreground">{round.label}</h2>
                    )}
                  </div>
                  {round.hint && (
                    <p className="mt-1 flex items-center gap-1 font-mono text-[11px] uppercase tracking-wide text-foreground/60">
                      <ClockIcon className="size-3" aria-hidden="true" />
                      {round.hint}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                  {rounds.length > 1 && (
                    <>
                      <Button
                        ref={prevRef}
                        variant="ghost"
                        size="icon"
                        className="size-7 rounded-md text-muted-foreground hover:text-foreground"
                        disabled={idx === 0}
                        onClick={() => selectRound(idx - 1, true)}
                        aria-label="Vòng trước"
                        title="Vòng trước"
                      >
                        <ChevronLeftIcon className="size-4" />
                      </Button>
                      <Button
                        ref={nextRef}
                        variant="ghost"
                        size="icon"
                        className="size-7 rounded-md text-muted-foreground hover:text-foreground"
                        disabled={idx === rounds.length - 1}
                        onClick={() => selectRound(idx + 1, true)}
                        aria-label="Vòng sau"
                        title="Vòng sau"
                      >
                        <ChevronRightIcon className="size-4" />
                      </Button>
                    </>
                  )}
                  {round.step && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                          aria-label={`Tùy chọn bước ${round.label}`}
                        >
                          <MoreVerticalIcon className="size-4" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-40">
                        <DropdownMenuItem
                          onClick={() => {
                            setEditingStepId(round.step!.id);
                            setEditLabel(round.label);
                          }}
                        >
                          <PencilIcon className="size-4" /> Đổi tên
                        </DropdownMenuItem>
                        <DropdownMenuItem variant="destructive" onClick={() => void removeStep(round.step!)}>
                          <Trash2Icon className="size-4" /> Xóa bước
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
              </div>

              {/* Ngữ cảnh vòng (luôn hiện, trải cả 2 panel) */}
              {(round.stage?.goal ?? round.step?.focus) && (
                <p className="mt-2 text-[13px] leading-relaxed text-foreground/85">
                  <span className="font-semibold text-foreground">Vòng này kiểm tra: </span>
                  {round.stage?.goal ?? round.step?.focus}
                </p>
              )}

              {/* HAI PANEL cạnh nhau (ADR-173): trái "Việc cần làm" (prep ĐÁNH
                  SỐ từng bước + hành động), phải "Dự đoán của AI" (tiêu chí
                  thắng + câu hỏi STAR). Ngăn bằng hairline dọc trên desktop,
                  xếp dọc + hairline ngang trên mobile. Vòng tự thêm (không
                  stage) chỉ có panel trái. */}
              <div className="mt-3 flex flex-col border-t border-border lg:grid lg:grid-cols-2">
                <div className="min-w-0 py-3.5 lg:pr-8">
                  {/* Section header có icon + tint riêng (thay eyebrow mờ) —
                      "Việc cần làm" = indigo (việc CỦA BẠN), đối trọng với
                      "Dự đoán của AI" = violet ở panel phải. */}
                  <div className="flex items-center gap-2">
                    <span className="grid size-6 shrink-0 place-items-center rounded-md bg-primary/10 text-primary">
                      <ListChecksIcon className="size-3.5" aria-hidden="true" />
                    </span>
                    <span className="text-[12px] font-semibold text-foreground">Việc cần làm</span>
                  </div>
                  <PrepSteps prep={round.stage?.prep ?? round.step?.prep ?? []} />

                  {/* Hành động theo vòng — thuộc panel "Việc cần làm" */}
                  {round.step && (
                    <div className="mt-4 flex flex-wrap items-center gap-1.5">
                      {isFinalRound && round.step.state !== 'done' ? (
                        <>
                          <span className="text-[11px] font-medium text-foreground/60">Kết quả cuối:</span>
                          {/* ADR-175: Đậu = hành động thắng → solid emerald (đồng
                              bộ ngôn ngữ "thắng/hồn tất = xanh" của chip Đã xong). */}
                          <Button
                            size="sm"
                            className="h-8 gap-1.5 bg-emerald-600 px-3 text-[12px] font-semibold text-white shadow-sm hover:bg-emerald-700"
                            onClick={() => void chooseOutcome(round.step!, 'offer')}
                            disabled={busyStepId === round.step.id}
                          >
                            {busyStepId === round.step.id ? <Loader2Icon className="size-3.5 animate-spin" /> : <CheckIcon className="size-3.5" />}
                            Đậu — nhận offer
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-8 gap-1.5 border-red-300 px-3 text-[12px] font-semibold text-red-700 hover:bg-red-50 hover:text-red-800"
                            onClick={() => void chooseOutcome(round.step!, 'reject')}
                            disabled={busyStepId === round.step.id}
                          >
                            {busyStepId === round.step.id ? <Loader2Icon className="size-3.5 animate-spin" /> : <XCircleIcon className="size-3.5" />}
                            Rớt
                          </Button>
                        </>
                      ) : isFinalRound && round.step.outcome ? (
                        <span className={cn('folio-stamp font-bold', round.step.outcome === 'offer' ? 'stamp-success' : 'stamp-warning')}>
                          {round.step.outcome === 'offer' ? '[ĐẬU — CHÚC MỪNG!]' : '[RỚT]'}
                          <button
                            type="button"
                            className="ml-2 cursor-pointer font-normal underline decoration-border underline-offset-2"
                            onClick={() => {
                              const stepId = round.step!.id;
                              setBrief((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      steps: prev.steps.map((s) =>
                                        s.id === stepId ? { ...s, outcome: null, state: 'pending', doneAt: null } : s
                                      ),
                                    }
                                  : prev
                              );
                              void fetch(`/api/steps/${stepId}`, {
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
                          {/* ADR-175: hành động vòng rõ ràng — chưa xong: CTA
                              solid emerald "Hoàn thành"; ĐÃ XONG: chip xanh tĩnh
                              (trạng thái nhìn ngay được) + "Hoàn tác" tách
                              riêng, không giấu undo trong cùng nút. */}
                          {round.step.state === 'done' ? (
                            <span className="inline-flex h-8 items-center gap-1.5 rounded-md bg-emerald-600 px-3 text-[12px] font-semibold text-white">
                              <CheckIcon className="size-3.5" aria-hidden="true" /> Đã xong
                            </span>
                          ) : (
                            <Button
                              size="sm"
                              className="h-8 gap-1.5 bg-emerald-600 px-3 text-[12px] font-semibold text-white shadow-sm hover:bg-emerald-700"
                              onClick={() => void toggleStep(round.step!)}
                              disabled={busyStepId === round.step.id}
                            >
                              {busyStepId === round.step.id ? <Loader2Icon className="size-3.5 animate-spin" /> : <CheckIcon className="size-3.5" />}
                              Hoàn thành
                            </Button>
                          )}
                          {round.step.state === 'done' && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 gap-1 px-2 text-[12px] text-muted-foreground"
                              onClick={() => void toggleStep(round.step!)}
                              disabled={busyStepId === round.step.id}
                            >
                              {busyStepId === round.step.id && <Loader2Icon className="size-3.5 animate-spin" />}
                              Hoàn tác
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 gap-1 px-2 text-[12px] text-muted-foreground hover:text-foreground"
                            onClick={() => openSchedule(round.step!)}
                          >
                            <CalendarPlusIcon className="size-3.5" />
                            Đặt lịch
                          </Button>
                        </>
                      )}
                    </div>
                  )}
                  {/* Vòng chỉ có dự đoán AI (chưa có step): vẫn đặt lịch được —
                      prefill từ stage; mốc giờ user chọn, timelineHint chỉ hiển
                      thị (ADR-005). */}
                  {!round.step && round.stage && (
                    <div className="mt-4 flex flex-wrap items-center gap-1.5">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-8 gap-1 px-2 text-[12px] text-muted-foreground hover:text-foreground"
                        onClick={() => openStageSchedule(round.stage!)}
                      >
                        <CalendarPlusIcon className="size-3.5" />
                        Đặt lịch
                      </Button>
                    </div>
                  )}
                </div>
                {round.stage && (
                  <div className="min-w-0 border-t border-border py-3.5 lg:border-l lg:border-t-0 lg:pl-8">
                    {/* Section header violet + icon AI — dễ phân biệt với panel
                        "Việc cần làm" indigo bên trái. */}
                    <div className="flex items-center gap-2">
                      <span className="grid size-6 shrink-0 place-items-center rounded-md bg-violet-500/10 text-violet-600">
                        <SparklesIcon className="size-3.5" aria-hidden="true" />
                      </span>
                      <span className="text-[12px] font-semibold text-foreground">Dự đoán của AI</span>
                    </div>
                    <div className="mt-3">
                      <StagePredictions stage={round.stage} />
                    </div>
                  </div>
                )}
              </div>

              {/* ‹ › chuyển vòng đã lên cạnh tiêu đề (ADR-174) — không còn hàng
                  nav riêng dưới panel. */}
                  </motion.div>
                </AnimatePresence>
              </MotionConfig>
            )
          )}
        </div>

        {/* Khu phụ hairline — đối chiếu, tham chiếu coach, thêm bước, lịch đã đặt */}
        {!loading && !error && !generating ? (
          <div className="divide-y divide-border border-t border-border px-4 sm:px-6">
            {match && (
              <div className="flex flex-wrap items-center gap-2 py-3">
                <span className="inline-flex min-h-9 items-center gap-2 rounded-md bg-muted/60 px-2.5 text-[12px] text-foreground/75">
                  <span className="font-mono text-[13px] font-bold tabular-nums text-foreground">{match.missingSkills.length}</span>
                  kỹ năng cần bổ sung
                </span>
                <span className="inline-flex min-h-9 items-center gap-2 rounded-md bg-muted/60 px-2.5 text-[12px] text-foreground/75">
                  <span className="font-mono text-[13px] font-bold tabular-nums text-foreground">{match.matchedSkills.length}</span>
                  đã sẵn sàng
                </span>
                {brief?.application.jobId && (
                  <a
                    href={`/jobs/${brief.application.jobId}`}
                    className="ml-auto inline-flex min-h-9 items-center gap-1.5 px-1 text-[12px] font-semibold text-foreground underline decoration-border underline-offset-4 transition-colors hover:text-primary"
                  >
                    Phân tích đầy đủ <ExternalLinkIcon className="size-3" />
                  </a>
                )}
              </div>
            )}

            {coachError && rounds.length > 0 ? (
              <div className="flex flex-col gap-2 py-3.5 sm:flex-row sm:items-center sm:gap-3" role="status" aria-live="polite">
                <p className="min-w-0 flex-1 text-[13px] leading-5 text-muted-foreground">
                  <span className="font-semibold text-foreground">Chưa tạo được chiến lược phỏng vấn.</span>
                  <span> {coachError}</span>
                </p>
                {needsTopup ? (
                  <Button size="sm" className="h-9 shrink-0 gap-1.5" href="/upgrade">
                    Nạp Job
                  </Button>
                ) : (
                  <Button variant="outline" size="sm" className="h-9 shrink-0 gap-1.5" onClick={() => void generateCoach()} disabled={coaching}>
                    {coaching ? <Loader2Icon className="size-3.5 animate-spin" /> : <RotateCwIcon className="size-3.5" />}
                    Thử lại
                  </Button>
                )}
              </div>
            ) : coaching && !coachPrep ? (
              <p className="flex items-center gap-1.5 py-3.5 text-[13px] text-muted-foreground">
                <Loader2Icon className="size-3.5 shrink-0 animate-spin" aria-hidden="true" />
                Chiến lược phỏng vấn cho từng vòng đang được viết — xong sẽ ghép vào các vòng ở trên.
              </p>
            ) : coachPrep ? (
              <CoachReferences prep={coachPrep} />
            ) : null}

            {rounds.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 py-3.5">
                {addingStep ? (
                  <div className="flex w-full flex-col gap-1.5">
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
                      className="h-9 w-full rounded-lg border border-input bg-card px-3 text-[13px] text-foreground outline-none placeholder:text-muted-foreground"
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
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-dashed border-border/70 px-3 py-1.5 text-[12px] font-medium text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground"
                  >
                    <PlusIcon className="size-3.5" />
                    Thêm vòng
                  </button>
                )}
                {canRegen && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 gap-1 px-2 text-[11px] text-muted-foreground"
                    onClick={openPlanConfirm}
                    disabled={planning}
                  >
                    {planning ? <Loader2Icon className="size-3 animate-spin" /> : <RotateCwIcon className="size-3" />}
                    Tạo lại lộ trình
                  </Button>
                )}
              </div>
            )}

            {events.length > 0 && (
              <div className="py-3.5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                  Lịch đã đặt ({events.length})
                </p>
                <div className="mt-2 flex flex-col gap-1.5">
                  {events.map((ev) => (
                    <div key={ev.id} className="flex items-center gap-2 text-[13px]">
                      <span className={cn('size-1.5 shrink-0 rounded-full', EVENT_DOT[ev.kind] ?? 'bg-slate-400')} aria-hidden="true" />
                      <span className="font-mono tabular-nums text-muted-foreground">{formatEventTime(ev.startsAt)}</span>
                      <span className={cn('min-w-0 flex-1 truncate text-foreground', ev.done && 'line-through opacity-60')}>{ev.title}</span>
                      <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
                        {EVENT_KIND_LABELS[ev.kind as EventKind] ?? ev.kind}
                      </span>
                    </div>
                  ))}
                </div>
                <p className="mt-2 text-[11px] leading-relaxed text-foreground/60">
                  Khung thời gian của AI chỉ là ước lượng quy trình thường gặp — mốc thật nằm ở đây và trên trang Lịch.
                </p>
              </div>
            )}
          </div>
        ) : null}
      </div>

      {/* Xác nhận tốn 1 credit trước khi tạo chiến lược cho vị trí này (ADR-285). */}
      <Dialog open={coachConfirmOpen} onOpenChange={setCoachConfirmOpen}>
        <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-lg">
          <div className="relative overflow-hidden bg-[#f2f0ff] px-6 pb-5 pt-5 sm:px-7">
            <span className="absolute -left-7 -top-8 size-28 rounded-full bg-sky-200/55" aria-hidden="true" />
            <span className="absolute -right-5 bottom-0 size-24 rounded-full bg-amber-200/60" aria-hidden="true" />
            <div className="relative mx-auto flex h-28 max-w-xs items-center justify-center" aria-hidden="true">
              <span className="absolute left-3 top-8 grid size-12 place-items-center rounded-2xl border border-sky-100 bg-white text-sky-600 shadow-lg shadow-sky-900/10">
                <ListChecksIcon className="size-5" />
              </span>
              <span className="absolute right-3 top-7 grid size-12 place-items-center rounded-2xl border border-amber-100 bg-white text-amber-600 shadow-lg shadow-amber-900/10">
                <Clock3Icon className="size-5" />
              </span>
              <div className="flex items-center gap-2.5 rounded-2xl border border-white bg-white/95 px-3 py-2.5 shadow-xl shadow-violet-900/10">
                <span className="grid size-11 place-items-center rounded-xl bg-violet-100 text-violet-700">
                  <SparklesIcon className="size-5" />
                </span>
                <span className="text-left">
                  <span className="block text-[9px] font-bold uppercase tracking-[0.12em] text-violet-600">AI playbook</span>
                  <span className="block text-[13px] font-bold text-foreground">Phỏng vấn</span>
                </span>
              </div>
              <span className="absolute bottom-1 rounded-full border border-violet-200 bg-white px-2.5 py-1 text-[10px] font-bold tracking-wide text-violet-700 shadow-sm">
                1 JOB / LẦN TẠO
              </span>
            </div>
          </div>
          <div className="p-5 sm:p-6">
            <DialogHeader className="gap-2 text-left">
              <DialogTitle className="text-[18px] font-bold leading-6">Tạo chiến lược phỏng vấn?</DialogTitle>
              <DialogDescription className="text-[13px] leading-5">
                Chiến lược được cá nhân hóa cho <span className="font-semibold text-foreground">{app.jobTitle}</span>
                {app.jobCompany ? ` tại ${app.jobCompany}` : ''}.
              </DialogDescription>
            </DialogHeader>
            <div className="mt-4 grid grid-cols-2 gap-2.5">
              <div className="flex items-center gap-2.5 rounded-xl border border-violet-200 bg-violet-50/80 p-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-white text-violet-700 shadow-sm">
                  <TicketIcon className="size-4" aria-hidden="true" />
                </span>
                <span>
                  <span className="block text-[13px] font-bold text-foreground">1 credit</span>
                  <span className="block text-[10px] text-muted-foreground">mỗi lần tạo mới</span>
                </span>
              </div>
              <div className="flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/80 p-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-white text-emerald-700 shadow-sm">
                  <Clock3Icon className="size-4" aria-hidden="true" />
                </span>
                <span>
                  <span className="block text-[13px] font-bold text-foreground">Lỗi = hoàn credit</span>
                  <span className="block text-[10px] text-muted-foreground">không mất khi hệ thống lỗi</span>
                </span>
              </div>
            </div>
            <p className="mt-3 rounded-lg border border-border bg-muted/40 px-3 py-2.5 text-[12px] leading-5 text-muted-foreground">
              Xác nhận sẽ trừ 1 credit AI để tạo chiến lược phỏng vấn cho vị trí này. Tạo lại sau này cũng tính 1 credit; lỗi hệ thống được hoàn lại credit.
            </p>
            <DialogFooter className="mt-5 flex-col-reverse gap-2 sm:flex-row">
              <Button variant="outline" className="h-11 w-full sm:w-auto" onClick={() => setCoachConfirmOpen(false)}>
                Để sau
              </Button>
              <Button
                className="h-11 w-full gap-2 sm:w-auto"
                disabled={coaching}
                onClick={() => {
                  setCoachConfirmOpen(false);
                  void generateCoach();
                }}
              >
                <SparklesIcon className="size-4" aria-hidden="true" />
                Xác nhận
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      {/* Dialog: Đặt lịch cho một bước / vòng coach (kind/tiêu đề gợi ý sẵn).
          Lưu xong không đóng ngay — chuyển sang trạng thái thành công kèm link
          "Mở trong Google Calendar" (template URL, mở tab mới). */}
      <Dialog
        open={scheduleOpen}
        onOpenChange={(open) => {
          setScheduleOpen(open);
          if (!open) setScheduleSaved(false);
        }}
      >
        <DialogContent className="sm:max-w-md">
          {scheduleSaved ? (
            <>
              <DialogHeader>
                <DialogTitle>Đã thêm vào lịch</DialogTitle>
                <DialogDescription>
                  {app.jobTitle} tại {app.jobCompany}
                </DialogDescription>
              </DialogHeader>
              {scheduleGcalUrl ? (
                <a
                  href={scheduleGcalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-primary underline decoration-primary/30 underline-offset-4 transition-colors hover:text-primary/80"
                >
                  Mở trong Google Calendar
                  <MoveRightIcon className="size-3.5 shrink-0" aria-hidden="true" />
                </a>
              ) : (
                <p className="text-[13px] text-muted-foreground">Xem và chỉnh sửa sự kiện này trên trang Lịch.</p>
              )}
              <DialogFooter>
                <Button onClick={() => setScheduleOpen(false)}>Đóng</Button>
              </DialogFooter>
            </>
          ) : (
            <>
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
                    className="h-10 w-full min-w-0 rounded-lg border border-input bg-card px-3 text-sm text-foreground outline-none"
                    placeholder="Ví dụ: Phỏng vấn kỹ thuật vòng 1"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="step-schedule-at" className="text-[13px] font-medium text-foreground">
                    Thời gian
                  </label>
                  {scheduleHint && (
                    <p className="text-[11px] leading-relaxed text-muted-foreground">
                      Gợi ý của AI: {scheduleHint} — chỉ là ước lượng, bạn chọn mốc giờ thật.
                    </p>
                  )}
                  <input
                    id="step-schedule-at"
                    type="datetime-local"
                    value={scheduleAt}
                    onChange={(e) => setScheduleAt(e.target.value)}
                    className="h-10 w-full min-w-0 rounded-lg border border-input bg-card px-3 text-sm text-foreground outline-none"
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
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* ADR-309: xác nhận chi phí trước khi tạo lại lộ trình (family ADR-280). */}
      <RegenPlanConfirmDialog
        open={planConfirmOpen}
        jobTitle={app.jobTitle}
        creditsLeft={creditsLeft}
        busy={planning}
        onCancel={() => setPlanConfirmOpen(false)}
        onConfirm={() => {
          setPlanConfirmOpen(false);
          void generatePlan(true);
        }}
      />
    </div>
  );
}
