import { useEffect, useMemo, useRef, useState, type PointerEventHandler } from 'react';
import { toast } from 'sonner';
import {
  BriefcaseIcon,
  CalendarDaysIcon,
  CalendarIcon,
  CalendarPlusIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  Loader2Icon,
  PlusIcon,
  StickyNoteIcon,
  Trash2Icon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { EVENT_KIND_LABELS, type EventKind } from '@/lib/schemas/application';
import { cn } from '@/lib/utils';

// Khối Lịch (ADR-080/084 → ADR-153): workflow Google Calendar — mặc định lịch
// tháng FULL-WIDTH (không panel agenda bên phải). Click ô ngày → chuyển day
// view: mini-month nằm sidebar trái (điều hướng nhanh + chấm có sự kiện),
// phải là time-grid 24h với khối sự kiện 1 giờ (overlap xếp cột), vạch "bây
// giờ" đỏ khi xem hôm nay. Click khối sự kiện → dialog chi tiết (đánh dấu
// hoàn thành / xóa 2 bước). Thêm sự kiện qua dialog nổi, optimistic + hoàn
// nguyên khi lỗi. Token folio-* đồng bộ với trang Tiến độ.

export interface CalendarEventData {
  id: string;
  applicationId: string | null;
  kind: string;
  title: string;
  startsAt: string; // ISO local "YYYY-MM-DDTHH:mm"
  notes: string | null;
  done: boolean;
  jobTitle: string | null;
  jobCompany: string | null;
}

export interface CalendarApplicationOption {
  id: string;
  label: string;
}

interface ScheduleCalendarProps {
  events: CalendarEventData[];
  applications: CalendarApplicationOption[];
  className?: string;
}

/** Chiều cao 1 giờ trong time-grid day view (px) — khớm utility h-14. */
const HOUR_H = 56;

// ===== DnD di chuyển sự kiện trong time-grid (day view) — pointer events =====
// Mouse: kéo ngay khi di chuyển ≥ 4px. Touch: long-press ~260ms (giữ yên) để
// "nhấc" khối — rung nhẹ + chặn touchmove non-passive để trang không cuộn theo
// tay (React onTouchMove passive ở root nên phải addEventListener tay). Thả →
// snap 5 phút → PATCH startsAt optimistic. Cuộn mép (56px) tự trôi khi kéo.
const DRAG_SNAP_MIN = 5;
const LONG_PRESS_MS = 260;
const DRAG_ENGAGE_PX = 4;
const TOUCH_SLOP_PX = 10;
const EDGE_SCROLL_ZONE = 56;
const EDGE_SCROLL_STEP = 12;

type ViewMode = 'month' | 'day';

/** Sự kiện đã xếp cột trong time-grid (mặc định chiếm 1 giờ, overlap chia cột). */
interface DayBlock {
  event: CalendarEventData;
  col: number;
  cols: number;
  top: number;
  endMin: number;
}

const WEEKDAYS_VI = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const WEEKDAYS_FULL_VI = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];

/** Màu theo loại sự kiện: chấm, tint chip, nền pill đặc, nền khối time-grid. */
const KIND_STYLE: Record<string, { dot: string; tint: string; solid: string }> = {
  deadline: {
    dot: 'bg-red-500',
    tint: 'bg-red-500/10 text-red-700 dark:text-red-300',
    solid: 'bg-red-600 text-white shadow-sm',
  },
  interview: {
    dot: 'bg-primary',
    tint: 'bg-primary/10 text-primary',
    solid: 'bg-primary text-primary-foreground shadow-sm',
  },
  followup: {
    dot: 'bg-amber-500',
    tint: 'bg-amber-500/10 text-amber-800 dark:text-amber-300',
    solid: 'bg-amber-500 text-white shadow-sm',
  },
  reminder: {
    dot: 'bg-slate-400',
    tint: 'bg-muted text-muted-foreground',
    solid: 'bg-slate-600 text-white shadow-sm',
  },
};

function kindStyle(kind: string) {
  return KIND_STYLE[kind] ?? KIND_STYLE.reminder;
}

function kindLabel(kind: string): string {
  return EVENT_KIND_LABELS[kind as EventKind] ?? kind;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function toDayKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** "Thứ Hai, 25/10/2026" từ key YYYY-MM-DD. */
function dayLabel(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return `${WEEKDAYS_FULL_VI[date.getDay()]}, ${pad(d)}/${pad(m)}/${y}`;
}

async function api(path: string, method: string, body?: unknown): Promise<Record<string, unknown>> {
  const res = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
  if (!res.ok) throw new Error(data.message ?? data.error ?? `Lỗi ${res.status}`);
  return data as Record<string, unknown>;
}

const FIELD_CLASS =
  'h-10 w-full min-w-0 rounded-lg border border-input bg-card px-3 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30';

export default function ScheduleCalendar({ events, applications, className }: ScheduleCalendarProps) {
  const today = useMemo(() => new Date(), []);
  const todayKey = toDayKey(today);
  const [eventState, setEventState] = useState<CalendarEventData[]>(events);
  const [view, setView] = useState<ViewMode>('month');
  const [monthOffset, setMonthOffset] = useState(0);
  const [selectedDay, setSelectedDay] = useState(todayKey);
  // Mobile: mini-month thu gọn mặc định (day view nổi lên đầu), mở bằng toggle — lg luôn hiện.
  const [miniOpen, setMiniOpen] = useState(false);
  const [kindFilter, setKindFilter] = useState<Record<string, boolean>>({});
  const [dialogOpen, setDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<{
    kind: EventKind;
    title: string;
    startsAt: string;
    applicationId: string;
    notes: string;
  }>({
    kind: 'deadline',
    title: '',
    startsAt: `${todayKey}T09:00`,
    applicationId: '',
    notes: '',
  });

  // Dialog chi tiết sự kiện (click khối trong time-grid).
  const [detailEvent, setDetailEvent] = useState<CalendarEventData | null>(null);
  const [detailBusy, setDetailBusy] = useState<'done' | 'delete' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const dayScrollRef = useRef<HTMLDivElement>(null);

  // ===== DnD di chuyển sự kiện (xem hằng số đầu file cho cơ chế) =====
  const [drag, setDrag] = useState<{ id: string; dy: number } | null>(null);
  const dragInfoRef = useRef<null | {
    id: string;
    pointerId: number;
    pointerType: string;
    startX: number;
    startY: number;
    scrollAdj: number;
    startMin: number;
    engaged: boolean;
    el: HTMLElement;
    stopTouchScroll: ((ev: TouchEvent) => void) | null;
  }>(null);
  const longPressRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);
  const skipAutoScrollRef = useRef(false);

  function minutesOf(startsAt: string): number {
    return Number(startsAt.slice(11, 13)) * 60 + Number(startsAt.slice(14, 16));
  }
  function clampSnapMin(min: number): number {
    return Math.max(0, Math.min(23 * 60, Math.round(min / DRAG_SNAP_MIN) * DRAG_SNAP_MIN));
  }

  function cleanupDrag(): void {
    const info = dragInfoRef.current;
    if (info?.stopTouchScroll) info.el.removeEventListener('touchmove', info.stopTouchScroll);
    if (longPressRef.current !== null) {
      window.clearTimeout(longPressRef.current);
      longPressRef.current = null;
    }
    dragInfoRef.current = null;
    setDrag(null);
    window.setTimeout(() => {
      suppressClickRef.current = false;
    }, 250);
  }

  function engageDrag(): void {
    const info = dragInfoRef.current;
    if (!info || info.engaged) return;
    info.engaged = true;
    if (info.pointerType !== 'mouse') {
      const stop = (ev: TouchEvent) => ev.preventDefault();
      info.stopTouchScroll = stop;
      info.el.addEventListener('touchmove', stop, { passive: false });
      navigator.vibrate?.(12);
    }
  }

  /** Thả khối: snap + PATCH startsAt optimistic (lỗi thì hoàn tác). */
  async function commitMove(id: string, deltaMin: number): Promise<void> {
    const event = eventState.find((ev) => ev.id === id);
    if (!event) return;
    const newMin = clampSnapMin(minutesOf(event.startsAt) + deltaMin);
    const nextStart = `${event.startsAt.slice(0, 11)}${pad(Math.floor(newMin / 60))}:${pad(newMin % 60)}`;
    if (nextStart === event.startsAt) return;
    skipAutoScrollRef.current = true; // drop làm dayBlocks đổi — đừng cuộn lại đầu
    const prevEvents = eventState;
    setEventState((prev) => prev.map((ev) => (ev.id === id ? { ...ev, startsAt: nextStart } : ev)));
    try {
      await api(`/api/events/${id}`, 'PATCH', { startsAt: nextStart });
      toast.success(`Đã chuyển sự kiện tới ${nextStart.slice(11, 16)}.`);
    } catch (err) {
      setEventState(prevEvents);
      toast.error((err as Error).message);
    }
  }

  /** Bộ handler pointer cho 1 khối sự kiện trong time-grid. */
  function dragHandlers(block: DayBlock): {
    onPointerDown: PointerEventHandler<HTMLButtonElement>;
    onPointerMove: PointerEventHandler<HTMLButtonElement>;
    onPointerUp: PointerEventHandler<HTMLButtonElement>;
    onPointerCancel: PointerEventHandler<HTMLButtonElement>;
  } {
    return {
      onPointerDown: (e) => {
        if (dialogOpen || detailEvent || saving) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        const el = e.currentTarget;
        try {
          el.setPointerCapture(e.pointerId);
        } catch {
          // pointer không còn active (event tổng hợp/test) — vẫn cho kéo bình thường
        }
        const info = {
          id: block.event.id,
          pointerId: e.pointerId,
          pointerType: e.pointerType,
          startX: e.clientX,
          startY: e.clientY,
          scrollAdj: 0,
          startMin: minutesOf(block.event.startsAt),
          engaged: false,
          el,
          stopTouchScroll: null,
        };
        dragInfoRef.current = info;
        if (e.pointerType !== 'mouse') {
          // touch: chờ giữ yên để nhấc — di chuyển sớm là cuộn trang như thường.
          longPressRef.current = window.setTimeout(() => {
            longPressRef.current = null;
            if (dragInfoRef.current === info) {
              engageDrag();
              setDrag({ id: info.id, dy: 0 });
            }
          }, LONG_PRESS_MS);
        }
      },
      onPointerMove: (e) => {
        const info = dragInfoRef.current;
        if (!info || info.pointerId !== e.pointerId) return;
        const rawDy = e.clientY - info.startY + info.scrollAdj;
        if (!info.engaged) {
          if (info.pointerType === 'mouse') {
            if (Math.abs(rawDy) >= DRAG_ENGAGE_PX) {
              engageDrag();
              setDrag({ id: info.id, dy: rawDy });
            }
          } else if (
            Math.abs(rawDy) >= TOUCH_SLOP_PX ||
            Math.abs(e.clientX - info.startX) >= TOUCH_SLOP_PX
          ) {
            cleanupDrag(); // user muốn cuộn — nhường cử chỉ cho trình duyệt
          }
          return;
        }
        // Kéo gần mép trên/dưới → tự trôi container, bù offset vào dy.
        const cont = dayScrollRef.current;
        if (cont) {
          const r = cont.getBoundingClientRect();
          const before = cont.scrollTop;
          if (e.clientY < r.top + EDGE_SCROLL_ZONE) cont.scrollTop = before - EDGE_SCROLL_STEP;
          else if (e.clientY > r.bottom - EDGE_SCROLL_ZONE) cont.scrollTop = before + EDGE_SCROLL_STEP;
          info.scrollAdj += cont.scrollTop - before;
        }
        setDrag({ id: info.id, dy: e.clientY - info.startY + info.scrollAdj });
      },
      onPointerUp: (e) => {
        const info = dragInfoRef.current;
        if (!info || info.pointerId !== e.pointerId) return;
        if (info.engaged) {
          suppressClickRef.current = true;
          const dy = e.clientY - info.startY + info.scrollAdj;
          const deltaMin = clampSnapMin(info.startMin + (dy / HOUR_H) * 60) - info.startMin;
          const { id } = info;
          cleanupDrag();
          if (deltaMin !== 0) void commitMove(id, deltaMin);
        } else {
          cleanupDrag();
        }
      },
      onPointerCancel: () => {
        if (dragInfoRef.current?.engaged) suppressClickRef.current = true;
        cleanupDrag();
      },
    };
  }

  // Sự kiện theo ngày sau khi áp pill lọc loại (mặc định hiện tất cả).
  const filteredByDay = useMemo(() => {
    const map = new Map<string, CalendarEventData[]>();
    for (const event of eventState) {
      if (kindFilter[event.kind] === false) continue;
      const key = event.startsAt.slice(0, 10);
      const list = map.get(key);
      if (list) list.push(event);
      else map.set(key, [event]);
    }
    return map;
  }, [eventState, kindFilter]);

  // Tháng đang xem + lưới tuần tròn (ngày tháng kề hiện mờ, bấm để nhảy).
  const month = useMemo(() => {
    const base = new Date(today.getFullYear(), today.getMonth() + monthOffset, 1);
    const startOffset = (base.getDay() + 6) % 7; // T2 = 0
    const daysInMonth = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate();
    const total = Math.ceil((startOffset + daysInMonth) / 7) * 7;
    const cells: Array<{ key: string; day: number; adjacent: boolean }> = [];
    for (let n = -startOffset; n < total - startOffset; n++) {
      const d = new Date(base.getFullYear(), base.getMonth(), n);
      cells.push({ key: toDayKey(d), day: d.getDate(), adjacent: n < 1 || n > daysInMonth });
    }
    return { year: base.getFullYear(), month: base.getMonth(), cells };
  }, [monthOffset, today]);

  const isCurrentMonth = monthOffset === 0;
  const todayCol = (today.getDay() + 6) % 7;
  const selectedLabel = dayLabel(selectedDay);
  const isSelectedToday = selectedDay === todayKey;

  // Agenda ngày đang chọn — sắp theo giờ.
  const dayEvents = useMemo(
    () => (filteredByDay.get(selectedDay) ?? []).slice().sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
    [filteredByDay, selectedDay]
  );

  // Xếp khối sự kiện vào time-grid: mỗi khối 1 giờ; nhóm overlap chia cột
  // ngang (thuật toán greedy xếp cột đầu tiên trống trong cụm chồng lấn).
  const dayBlocks = useMemo<DayBlock[]>(() => {
    const blocks: DayBlock[] = [];
    let cluster: DayBlock[] = [];
    let clusterEnd = -1;
    const flush = () => {
      const cols = cluster.reduce((max, b) => Math.max(max, b.col + 1), 1);
      for (const b of cluster) b.cols = cols;
      cluster = [];
    };
    for (const event of dayEvents) {
      const startMin = Number(event.startsAt.slice(11, 13)) * 60 + Number(event.startsAt.slice(14, 16));
      if (cluster.length > 0 && startMin >= clusterEnd) flush();
      const block: DayBlock = {
        event,
        col: 0,
        cols: 1,
        top: (startMin / 60) * HOUR_H,
        endMin: startMin + 60,
      };
      let col = 0;
      while (cluster.some((b) => b.col === col && startMin < b.endMin)) col++;
      block.col = col;
      cluster.push(block);
      clusterEnd = Math.max(clusterEnd, block.endMin);
      blocks.push(block);
    }
    if (cluster.length > 0) flush();
    return blocks;
  }, [dayEvents]);

  const nowTop = (today.getHours() + today.getMinutes() / 60) * HOUR_H;

  // Vào day view (hoặc đổi ngày) → cuộn tới sự kiện đầu tiên, mặc định 08:00.
  // Trừ thêm 14px để nhãn giờ (căn giữa vạch) không bị cắt nửa trên mép cuộn.
  useEffect(() => {
    if (view !== 'day') return;
    if (skipAutoScrollRef.current) {
      skipAutoScrollRef.current = false;
      return;
    }
    const el = dayScrollRef.current;
    if (!el) return;
    const firstTop = dayBlocks.length > 0 ? Math.min(...dayBlocks.map((b) => b.top)) : 8 * HOUR_H;
    el.scrollTo({ top: Math.max(firstTop - HOUR_H - 14, 0) });
  }, [view, selectedDay, dayBlocks]);

  const upcomingCount = useMemo(
    () => eventState.filter((e) => !e.done && e.startsAt.slice(0, 10) >= todayKey).length,
    [eventState, todayKey]
  );
  const upcomingLabel =
    upcomingCount > 0 ? `${upcomingCount} sự kiện sắp tới` : 'Chưa có sự kiện sắp tới';

  function toggleKind(kind: string): void {
    setKindFilter((prev) => ({ ...prev, [kind]: prev[kind] === false }));
  }

  function goToday(): void {
    setMonthOffset(0);
    setSelectedDay(todayKey);
  }

  function selectDay(key: string): void {
    setSelectedDay(key);
    const [y, m] = key.split('-').map(Number);
    const target = y * 12 + (m - 1) - (today.getFullYear() * 12 + today.getMonth());
    if (target !== monthOffset) setMonthOffset(target);
  }

  /** Click ô ngày ở lịch tháng → mở day view của ngày đó (ADR-153). */
  function openDay(key: string): void {
    selectDay(key);
    setView('day');
  }

  function openFormAt(startsAt: string): void {
    setDraft({
      kind: 'deadline',
      title: '',
      startsAt,
      applicationId: '',
      notes: '',
    });
    setDialogOpen(true);
  }

  async function addEvent(): Promise<void> {
    if (!draft.title.trim() || !draft.startsAt) return;
    setSaving(true);
    try {
      const data = await api('/api/events', 'POST', {
        applicationId: draft.applicationId || null,
        kind: draft.kind,
        title: draft.title.trim(),
        startsAt: draft.startsAt,
        notes: draft.notes.trim() || null,
      });
      const linked = draft.applicationId
        ? applications.find((a) => a.id === draft.applicationId)
        : undefined;
      setEventState((prev) => [
        ...prev,
        {
          id: data.id as string,
          applicationId: draft.applicationId || null,
          kind: draft.kind,
          title: draft.title.trim(),
          startsAt: draft.startsAt,
          notes: draft.notes.trim() || null,
          done: false,
          jobTitle: linked ? linked.label.split(' — ')[0] : null,
          jobCompany: null,
        },
      ]);
      setSelectedDay(draft.startsAt.slice(0, 10));
      toast.success('Đã thêm sự kiện vào lịch.');
      setDialogOpen(false);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function toggleEventDone(event: CalendarEventData): Promise<void> {
    setDetailBusy('done');
    try {
      await api(`/api/events/${event.id}`, 'PATCH', { done: !event.done });
      setEventState((prev) =>
        prev.map((e) => (e.id === event.id ? { ...e, done: !event.done } : e))
      );
      setDetailEvent((d) => (d && d.id === event.id ? { ...d, done: !event.done } : d));
      toast.success(event.done ? 'Đã bỏ đánh dấu hoàn thành.' : 'Đã đánh dấu hoàn thành.');
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setDetailBusy(null);
    }
  }

  async function removeEvent(event: CalendarEventData): Promise<void> {
    setDetailBusy('delete');
    try {
      await api(`/api/events/${event.id}`, 'DELETE');
      setEventState((prev) => prev.filter((e) => e.id !== event.id));
      toast.success('Đã xóa sự kiện khỏi lịch.');
      setDetailEvent(null);
      setConfirmDelete(false);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setDetailBusy(null);
    }
  }

  function closeDetail(): void {
    setDetailEvent(null);
    setConfirmDelete(false);
  }

  const footerLabel = draft.applicationId
    ? `Gắn với vị trí: ${applications.find((a) => a.id === draft.applicationId)?.label ?? ''}`
    : 'Sự kiện tự do, không gắn vị trí nào.';

  return (
    <div className={cn('flex flex-col gap-5', className)}>
      {/* Header: tiêu đề + lọc loại + nút thêm (đồng bộ header trang Tiến độ) */}
      <section
        className="folio-panel flex flex-col gap-4 p-5 xl:flex-row xl:items-center xl:justify-between"
        aria-label="Điều khiển lịch"
      >
        <div className="flex min-w-0 items-center gap-3.5">
          <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-secondary text-primary">
            <CalendarDaysIcon className="size-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                Ứng tuyển
              </span>
              <span className="size-1 rounded-full bg-border" aria-hidden="true" />
              <span className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                <span
                  className={cn(
                    'size-1.5 rounded-full',
                    upcomingCount > 0 ? 'bg-emerald-500' : 'bg-muted-foreground/40'
                  )}
                  aria-hidden="true"
                />
                {upcomingLabel}
              </span>
            </div>
            {/* ADR-180 a11y: trang /dashboard/calendar đã có h1 sr-only —
                tiêu đề panel này hạ xuống h2 tránh 2 h1 "Lịch ứng tuyển". */}
            <h2 className="text-[22px] font-bold leading-8 tracking-[-0.015em] text-foreground">
              Lịch ứng tuyển
            </h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Lọc theo loại sự kiện">
            {(Object.keys(EVENT_KIND_LABELS) as EventKind[]).map((kind) => {
              const active = kindFilter[kind] !== false;
              return (
                <button
                  key={kind}
                  type="button"
                  onClick={() => toggleKind(kind)}
                  aria-pressed={active}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors',
                    active
                      ? cn('border-transparent', kindStyle(kind).solid)
                      : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground'
                  )}
                >
                  <span
                    className={cn(
                      'size-1.5 rounded-full',
                      active ? 'bg-white/80' : kindStyle(kind).dot
                    )}
                    aria-hidden="true"
                  />
                  {EVENT_KIND_LABELS[kind]}
                </button>
              );
            })}
          </div>
          <span className="mx-1 hidden h-6 w-px bg-border sm:block" aria-hidden="true" />
          <Button size="sm" onClick={() => openFormAt(`${selectedDay}T09:00`)}>
            <CalendarPlusIcon className="size-3.5" aria-hidden="true" />
            Thêm sự kiện
          </Button>
        </div>
      </section>

      {view === 'month' ? (
        /* MONTH: lịch tháng full-width (ADR-153) — click ô ngày mở day view. */
        <section className="folio-panel overflow-hidden" aria-label="Lịch tháng">
          <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
            <div className="flex items-baseline gap-2">
              <h2 className="text-lg font-bold tracking-tight text-foreground">
                Tháng {month.month + 1}
              </h2>
              <span className="text-sm font-medium text-muted-foreground">{month.year}</span>
            </div>
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => setMonthOffset((m) => m - 1)}
                aria-label="Tháng trước"
              >
                <ChevronLeftIcon className="size-4" />
              </Button>
              <Button variant="outline" size="sm" onClick={goToday} disabled={isCurrentMonth}>
                Hôm nay
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => setMonthOffset((m) => m + 1)}
                aria-label="Tháng sau"
              >
                <ChevronRightIcon className="size-4" />
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-7 border-b border-border bg-muted/40">
            {WEEKDAYS_VI.map((wd, i) => (
              <div
                key={wd}
                className={cn(
                  'py-2 text-center text-[11px] font-semibold uppercase tracking-wider',
                  isCurrentMonth && i === todayCol
                    ? 'text-primary'
                    : i >= 5
                      ? 'text-muted-foreground/60'
                      : 'text-muted-foreground'
                )}
              >
                {wd}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-px bg-border/60">
            {month.cells.map((cell, i) => {
              const cellEvents = filteredByDay.get(cell.key) ?? [];
              const isToday = cell.key === todayKey;
              const isWeekend = i % 7 >= 5;
              return (
                <button
                  key={cell.key}
                  type="button"
                  onClick={() => openDay(cell.key)}
                  aria-current={isToday ? 'date' : undefined}
                  aria-label={`Xem ngày ${cell.day} tháng ${Number(cell.key.slice(5, 7))} năm ${Number(cell.key.slice(0, 4))}${
                    cell.adjacent ? ' (tháng kề)' : ''
                  }${isToday ? ', hôm nay' : ''}${cellEvents.length > 0 ? `, ${cellEvents.length} sự kiện` : ''}`}
                  className={cn(
                    'group flex h-[72px] flex-col items-stretch gap-1 p-1.5 text-left transition-colors sm:h-[96px] sm:p-2',
                    cell.adjacent
                      ? 'bg-muted/15'
                      : isWeekend
                        ? 'bg-muted/30'
                        : 'bg-card',
                    !cell.adjacent && !isToday && 'hover:bg-muted/50',
                    isToday && 'bg-primary/5'
                  )}
                >
                  <span className="flex shrink-0 items-center justify-between">
                    {isToday ? (
                      <span className="grid size-6 place-items-center rounded-full bg-primary text-xs font-bold tabular-nums text-primary-foreground">
                        {cell.day}
                      </span>
                    ) : (
                      <span
                        className={cn(
                          'text-xs font-semibold tabular-nums sm:text-[13px]',
                          cell.adjacent
                            ? 'text-muted-foreground/40'
                            : cell.key < todayKey
                              ? 'text-muted-foreground/70'
                              : 'text-foreground'
                        )}
                      >
                        {cell.day}
                      </span>
                    )}
                    {cellEvents.length > 1 && (
                      <span className="text-[10px] font-semibold text-primary sm:hidden" aria-hidden="true">
                        +{cellEvents.length - 1}
                      </span>
                    )}
                  </span>

                  <span className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-hidden" aria-hidden="true">
                    {cellEvents.slice(0, 2).map((event, idx) => (
                      <span
                        key={event.id}
                        className={cn(
                          'flex h-[18px] items-center gap-1 rounded px-1 text-[10px] font-medium sm:h-5 sm:gap-1.5 sm:px-1.5 sm:text-[11px]',
                          kindStyle(event.kind).tint,
                          event.done && 'opacity-55 line-through',
                          idx > 0 && 'hidden sm:flex'
                        )}
                      >
                        <span className={cn('size-1.5 shrink-0 rounded-full', kindStyle(event.kind).dot)} />
                        <span className="truncate">{event.title}</span>
                      </span>
                    ))}
                    {cellEvents.length > 2 && (
                      <span className="hidden px-1 text-[10px] font-semibold text-primary sm:block">
                        +{cellEvents.length - 2}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      ) : (
        /* DAY VIEW (ADR-153): mini-month sidebar trái + time-grid chi tiết ngày. */
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[248px_minmax(0,1fr)]">
          <aside className="folio-panel flex flex-col gap-3 p-3 lg:sticky lg:top-20" aria-label="Lịch tháng thu gọn">
            {/* Toggle chỉ hiện ở mobile (< lg): thu gọn/ mở lịch tháng */}
            <button
              type="button"
              onClick={() => setMiniOpen((v) => !v)}
              aria-expanded={miniOpen}
              aria-controls="mini-month-body"
              className="flex w-full items-center justify-between gap-2 px-1 lg:hidden"
            >
              <span className="text-[13px] font-bold text-foreground">
                Lịch tháng {month.month + 1} <span className="font-medium text-muted-foreground">{month.year}</span>
              </span>
              <ChevronDownIcon
                className={cn('size-4 shrink-0 text-muted-foreground transition-transform', miniOpen && 'rotate-180')}
                aria-hidden="true"
              />
            </button>

            <Button
              variant="outline"
              size="sm"
              className={cn('w-full justify-start gap-2 rounded-full', !miniOpen && 'hidden lg:inline-flex')}
              onClick={() => openFormAt(`${selectedDay}T09:00`)}
            >
              <PlusIcon className="size-4" aria-hidden="true" />
              Thêm sự kiện
            </Button>

            <div id="mini-month-body" className={cn(!miniOpen && 'hidden lg:block')}>
              <div className="flex items-center justify-between gap-1 px-1">
                <p className="min-w-0 truncate text-[13px] font-bold text-foreground">
                  tháng {month.month + 1} <span className="font-medium text-muted-foreground">{month.year}</span>
                </p>
                <span className="flex shrink-0 items-center gap-0.5">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => setMonthOffset((m) => m - 1)}
                    aria-label="Tháng trước"
                  >
                    <ChevronLeftIcon className="size-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => setMonthOffset((m) => m + 1)}
                    aria-label="Tháng sau"
                  >
                    <ChevronRightIcon className="size-3.5" />
                  </Button>
                </span>
              </div>

              <div className="mt-1.5 grid grid-cols-7">
                {WEEKDAYS_VI.map((wd, i) => (
                  <div
                    key={wd}
                    className={cn(
                      'pb-1 text-center text-[10px] font-semibold',
                      isCurrentMonth && i === todayCol ? 'text-primary' : 'text-muted-foreground'
                    )}
                  >
                    {wd}
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-7">
                {month.cells.map((cell) => {
                  const isToday = cell.key === todayKey;
                  const isSelected = selectedDay === cell.key;
                  const hasEvents = (filteredByDay.get(cell.key) ?? []).length > 0;
                  return (
                    <button
                      key={cell.key}
                      type="button"
                      onClick={() => selectDay(cell.key)}
                      aria-pressed={isSelected}
                      aria-current={isToday ? 'date' : undefined}
                      aria-label={`Ngày ${cell.day} tháng ${Number(cell.key.slice(5, 7))} năm ${Number(cell.key.slice(0, 4))}${
                        cell.adjacent ? ' (tháng kề)' : ''
                      }${isToday ? ', hôm nay' : ''}`}
                      className={cn(
                        'relative mx-auto grid size-8 place-items-center rounded-full text-xs font-semibold tabular-nums transition-colors',
                        cell.adjacent ? 'text-muted-foreground/40' : 'text-foreground',
                        !isToday && !isSelected && 'hover:bg-muted',
                        isToday && !isSelected && 'bg-primary text-primary-foreground',
                        isSelected && !isToday && 'bg-primary/10 font-bold text-primary ring-2 ring-inset ring-primary/60'
                      )}
                    >
                      {cell.day}
                      {hasEvents && !isToday && !isSelected && (
                        <span className="absolute bottom-0.5 size-1 rounded-full bg-primary/70" aria-hidden="true" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </aside>

          <section className="folio-panel flex min-w-0 flex-col overflow-hidden" aria-label="Chi tiết ngày đã chọn">
            <div className="flex items-center gap-2 border-b border-border px-3 py-3 sm:px-4">
              <Button
                variant="ghost"
                size="sm"
                className="-ml-1 gap-1 px-2"
                onClick={() => setView('month')}
              >
                <ChevronLeftIcon className="size-4" aria-hidden="true" />
                Tháng
              </Button>
              <span className="h-5 w-px shrink-0 bg-border" aria-hidden="true" />
              <h2 className="min-w-0 truncate text-[15px] font-bold text-foreground">{selectedLabel}</h2>
              <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
                {dayEvents.length}
              </span>
              <div className="ml-auto flex shrink-0 items-center gap-1.5">
                <Button variant="outline" size="sm" onClick={goToday} disabled={isSelectedToday}>
                  Hôm nay
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => openFormAt(`${selectedDay}T09:00`)}
                  aria-label="Thêm sự kiện cho ngày này"
                >
                  <PlusIcon className="size-4" />
                </Button>
              </div>
            </div>

            <div ref={dayScrollRef} className="min-h-0 flex-1 overscroll-contain overflow-y-auto" style={{ maxHeight: '70vh' }}>
              <div className="relative" style={{ height: HOUR_H * 25 }}>
                {Array.from({ length: 24 }, (_, h) => (
                  <div key={h} className="absolute inset-x-0 flex" style={{ top: h * HOUR_H }} aria-hidden="true">
                    <span className="w-11 shrink-0 -translate-y-1/2 pr-2 text-right text-[10px] font-medium tabular-nums text-muted-foreground/80 sm:w-12">
                      {h > 0 ? `${pad(h)}:00` : ''}
                    </span>
                    <div className="min-w-0 flex-1 border-t border-border/60" />
                  </div>
                ))}

                <div className="absolute inset-y-0 right-1 left-11 sm:left-12 sm:right-2">
                  {dayBlocks.map((block) => {
                    const handlers = dragHandlers(block);
                    const isDragging = drag?.id === block.event.id;
                    const previewMin = isDragging
                      ? clampSnapMin(minutesOf(block.event.startsAt) + ((drag!.dy / HOUR_H) * 60))
                      : null;
                    return (
                    <button
                      key={block.event.id}
                      type="button"
                      onPointerDown={handlers.onPointerDown}
                      onPointerMove={handlers.onPointerMove}
                      onPointerUp={handlers.onPointerUp}
                      onPointerCancel={handlers.onPointerCancel}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (suppressClickRef.current) return; // vừa thả sau khi kéo — không mở chi tiết
                        setConfirmDelete(false);
                        setDetailEvent(block.event);
                      }}
                      style={{
                        top: block.top,
                        height: HOUR_H - 4,
                        left: `${(block.col / block.cols) * 100}%`,
                        width: `calc(${100 / block.cols}% - 4px)`,
                        transform: isDragging ? `translateY(${drag!.dy}px)` : undefined,
                        zIndex: isDragging ? 30 : undefined,
                        touchAction: isDragging ? 'none' : undefined,
                      }}
                      className={cn(
                        'absolute z-[1] flex cursor-grab flex-col justify-center gap-0.5 overflow-hidden rounded-md px-2 py-1 text-left shadow-sm outline-none transition-[filter] hover:z-[2] hover:brightness-105 focus-visible:z-[2] focus-visible:ring-2 focus-visible:ring-ring/50',
                        kindStyle(block.event.kind).solid,
                        block.event.done && 'opacity-60',
                        isDragging &&
                          'scale-[1.02] cursor-grabbing shadow-lg ring-2 ring-white/70 brightness-105 select-none'
                      )}
                    >
                      <span className={cn('truncate text-[11px] font-semibold leading-tight', block.event.done && 'line-through')}>
                        {block.event.title}
                      </span>
                      <span className="truncate text-[10px] font-medium leading-tight opacity-80">
                        {previewMin !== null
                          ? `${pad(Math.floor(previewMin / 60))}:${pad(previewMin % 60)}`
                          : block.event.startsAt.slice(11, 16)}{' '}
                        · {kindLabel(block.event.kind)}
                      </span>
                    </button>
                    );
                  })}

                  {isSelectedToday && (
                    <div className="absolute inset-x-0 z-[3] flex items-center" style={{ top: nowTop }} aria-hidden="true">
                      <span className="-ml-1.5 size-2 shrink-0 rounded-full bg-red-500" />
                      <span className="h-px flex-1 bg-red-500/80" />
                    </div>
                  )}
                </div>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* Dialog thêm sự kiện — cùng ngôn ngữ form với dialog của trang Tiến độ */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-lg">
          <div className="flex items-start gap-3 border-b border-border px-5 py-4">
            <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-secondary text-primary">
              <CalendarPlusIcon className="size-[18px]" aria-hidden="true" />
            </div>
            <div className="min-w-0 pr-6">
              <DialogTitle className="text-left text-[15px] font-bold text-foreground">
                Thêm sự kiện
              </DialogTitle>
              <DialogDescription className="mt-0.5 text-left text-xs text-muted-foreground">
                Sự kiện hiện trên lịch của ngày {dayLabel(draft.startsAt.slice(0, 10))}.
              </DialogDescription>
            </div>
          </div>

          <div className="flex flex-col gap-4 px-5 py-4">
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="cal-event-title"
                className="flex items-center justify-between text-[13px] font-semibold text-foreground"
              >
                <span>
                  Tiêu đề sự kiện <span className="text-red-600 dark:text-red-400">*</span>
                </span>
                <span className="text-[11px] font-normal text-muted-foreground">Tối đa 120 ký tự</span>
              </label>
              <input
                id="cal-event-title"
                value={draft.title}
                onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
                maxLength={120}
                autoFocus
                placeholder="Ví dụ: Phỏng vấn kỹ thuật vòng 1"
                className={cn(FIELD_CLASS, 'h-11')}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="cal-event-date" className="text-[13px] font-semibold text-foreground">
                  Ngày
                </label>
                <input
                  id="cal-event-date"
                  type="date"
                  value={draft.startsAt.slice(0, 10)}
                  onChange={(e) =>
                    e.target.value &&
                    setDraft((d) => ({ ...d, startsAt: `${e.target.value}T${d.startsAt.slice(11, 16)}` }))
                  }
                  className={FIELD_CLASS}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="cal-event-time" className="text-[13px] font-semibold text-foreground">
                  Giờ
                </label>
                <input
                  id="cal-event-time"
                  type="time"
                  value={draft.startsAt.slice(11, 16)}
                  onChange={(e) =>
                    e.target.value &&
                    setDraft((d) => ({ ...d, startsAt: `${d.startsAt.slice(0, 10)}T${e.target.value}` }))
                  }
                  className={FIELD_CLASS}
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5" role="group" aria-labelledby="cal-event-kind-label">
              <span id="cal-event-kind-label" className="text-[13px] font-semibold text-foreground">
                Loại sự kiện
              </span>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                {(Object.keys(EVENT_KIND_LABELS) as EventKind[]).map((kind) => {
                  const active = draft.kind === kind;
                  return (
                    <label key={kind} className="cursor-pointer">
                      <input
                        type="radio"
                        name="cal-event-kind"
                        className="sr-only"
                        checked={active}
                        onChange={() => setDraft((d) => ({ ...d, kind }))}
                      />
                      <span
                        className={cn(
                          'flex h-9 items-center justify-center gap-1.5 rounded-lg border text-xs font-semibold transition-colors',
                          active
                            ? cn('border-transparent', kindStyle(kind).solid)
                            : 'border-border bg-card text-muted-foreground hover:bg-muted'
                        )}
                      >
                        <span
                          className={cn(
                            'size-1.5 rounded-full',
                            active ? 'bg-white/80' : kindStyle(kind).dot
                          )}
                          aria-hidden="true"
                        />
                        {EVENT_KIND_LABELS[kind]}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            {applications.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="cal-event-app" className="text-[13px] font-semibold text-foreground">
                  Gắn vị trí đang theo dõi
                </label>
                <select
                  id="cal-event-app"
                  value={draft.applicationId}
                  onChange={(e) => setDraft((d) => ({ ...d, applicationId: e.target.value }))}
                  className={cn(FIELD_CLASS, 'select-native w-full')}
                >
                  <option value="">Không gắn vị trí</option>
                  {applications.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="cal-event-notes"
                className="flex items-center justify-between text-[13px] font-semibold text-foreground"
              >
                Ghi chú
                <span className="text-[11px] font-normal text-muted-foreground">
                  Tùy chọn, tối đa 500 ký tự
                </span>
              </label>
              <textarea
                id="cal-event-notes"
                rows={3}
                maxLength={500}
                value={draft.notes}
                onChange={(e) => setDraft((d) => ({ ...d, notes: e.target.value }))}
                placeholder="Link họp, người gặp, việc cần chuẩn bị…"
                className="w-full resize-none rounded-lg border border-input bg-card px-3 py-2.5 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/30 px-5 py-3">
            <p className="hidden min-w-0 flex-1 truncate text-[11px] text-muted-foreground sm:block">
              {footerLabel}
            </p>
            <div className="ml-auto flex shrink-0 items-center gap-2">
              <Button variant="ghost" onClick={() => setDialogOpen(false)}>
                Hủy
              </Button>
              <Button
                onClick={() => void addEvent()}
                disabled={saving || !draft.title.trim() || !draft.startsAt}
              >
                {saving ? (
                  <Loader2Icon className="size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <CheckIcon className="size-3.5" aria-hidden="true" />
                )}
                Thêm sự kiện
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Dialog chi tiết sự kiện (ADR-153): xem + hoàn thành + xóa 2 bước. */}
      <Dialog open={detailEvent !== null} onOpenChange={(open) => !open && closeDetail()}>
        {detailEvent && (
          <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-md">
            <div className="flex items-start gap-3 border-b border-border px-5 py-4">
              <div
                className={cn(
                  'grid size-10 shrink-0 place-items-center rounded-lg',
                  kindStyle(detailEvent.kind).solid
                )}
              >
                <CalendarIcon className="size-5" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1 pr-6">
                <DialogTitle
                  className={cn(
                    'text-left text-[15px] font-bold leading-snug text-foreground',
                    detailEvent.done && 'line-through opacity-70'
                  )}
                >
                  {detailEvent.title}
                </DialogTitle>
                <DialogDescription className="mt-0.5 text-left text-xs">
                  Sự kiện · {kindLabel(detailEvent.kind)}
                </DialogDescription>
              </div>
            </div>

            <div className="flex flex-col gap-3.5 px-5 py-4">
              <div className="flex items-start gap-2.5">
                <ClockIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">
                    {dayLabel(detailEvent.startsAt.slice(0, 10))}
                  </p>
                  <p className="text-[13px] tabular-nums text-muted-foreground">
                    {detailEvent.startsAt.slice(11, 16)}
                  </p>
                </div>
              </div>

              {detailEvent.jobTitle && (
                <div className="flex items-start gap-2.5">
                  <BriefcaseIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <p className="min-w-0 text-[13px] text-foreground">
                    {detailEvent.jobTitle}
                    {detailEvent.jobCompany ? ` — ${detailEvent.jobCompany}` : ''}
                  </p>
                </div>
              )}

              {detailEvent.notes && (
                <div className="flex items-start gap-2.5">
                  <StickyNoteIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <p className="min-w-0 whitespace-pre-line text-[13px] leading-relaxed text-muted-foreground">
                    {detailEvent.notes}
                  </p>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/30 px-5 py-3">
              {detailEvent.applicationId ? (
                <a
                  href={`/dashboard/board/${detailEvent.applicationId}`}
                  className="inline-flex min-w-0 items-center gap-1 text-[11px] font-semibold text-primary transition-colors hover:text-primary/80"
                >
                  Xem lộ trình ứng tuyển
                  <ChevronRightIcon className="size-3 shrink-0" aria-hidden="true" />
                </a>
              ) : (
                <span className="min-w-0 text-[11px] text-muted-foreground">Sự kiện tự do, không gắn vị trí.</span>
              )}
              <div className="ml-auto flex shrink-0 items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={detailBusy !== null}
                  onClick={() => void toggleEventDone(detailEvent)}
                >
                  {detailBusy === 'done' ? (
                    <Loader2Icon className="size-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <CheckIcon className="size-3.5" aria-hidden="true" />
                  )}
                  {detailEvent.done ? 'Bỏ hoàn thành' : 'Hoàn thành'}
                </Button>
                {confirmDelete ? (
                  <Button
                    variant="destructive"
                    size="sm"
                    disabled={detailBusy !== null}
                    onClick={() => void removeEvent(detailEvent)}
                  >
                    {detailBusy === 'delete' ? (
                      <Loader2Icon className="size-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Trash2Icon className="size-3.5" aria-hidden="true" />
                    )}
                    Xác nhận xóa
                  </Button>
                ) : (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-destructive hover:text-destructive"
                    disabled={detailBusy !== null}
                    onClick={() => setConfirmDelete(true)}
                  >
                    <Trash2Icon className="size-3.5" aria-hidden="true" />
                    Xóa
                  </Button>
                )}
              </div>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
