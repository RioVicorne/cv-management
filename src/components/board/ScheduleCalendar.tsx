import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEventHandler } from 'react';
import { createPortal } from 'react-dom';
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
  ExternalLinkIcon,
  Loader2Icon,
  PlusIcon,
  SparklesIcon,
  StickyNoteIcon,
  Trash2Icon,
  XIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { googleCalendarEventUrl } from '@/lib/gcal';
import { EVENT_KIND_LABELS, type EventKind } from '@/lib/schemas/application';
import { cn } from '@/lib/utils';

// Lịch ứng tuyển (ADR-080/084/153/267/280): tháng + upcoming rail; chọn ngày
// mở detail panel nhưng giữ lịch tháng. Tuần có time-grid desktop + panel
// ngày; chế độ Ngày giữ mini-month và time-grid kéo-thả 24h. Mutation/API,
// dialog chi tiết và token folio-* tiếp tục dùng chung.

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

type ViewMode = 'month' | 'week' | 'day';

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
    tint: 'bg-red-500/10 text-red-700',
    solid: 'bg-red-600 text-white shadow-sm',
  },
  interview: {
    dot: 'bg-primary',
    tint: 'bg-primary/10 text-primary',
    solid: 'bg-primary text-primary-foreground shadow-sm',
  },
  followup: {
    dot: 'bg-amber-500',
    tint: 'bg-amber-500/10 text-amber-800',
    solid: 'bg-amber-100 text-amber-950',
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

/** Đặt popover KẾ chip/khối sự kiện: đo card thật (useLayoutEffect), ưu tiên
 *  bên phải neo + đỉnh popup ngang đỉnh neo; tràn đáy đẩy lên, tràn trái sang
 *  phải, mobile (không đủ chỗ) căn giữa — caret bám theo tâm neo. */
function computeDetailPos(anchor: HTMLElement, card: HTMLElement): { top: number; left: number; side: 'left' | 'right' | 'center'; caretTop: number } {
  const r = anchor.getBoundingClientRect();
  const W = card.offsetWidth || 352;
  const H = card.offsetHeight || 320;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const gap = 8;
  let side: 'left' | 'right' | 'center' = 'right';
  let left = r.right + gap;
  if (left + W > vw - 8) {
    left = r.left - W - gap;
    side = 'left';
  }
  if (side === 'left' && left < 8 || side === 'right' && left + W > vw - 8) {
    left = Math.max(8, (vw - W) / 2);
    side = 'center';
  }
  let top = r.top - 6; // kế bên: đỉnh popup ~ đỉnh chip
  if (top + H > vh - 8) top = vh - 8 - H;
  if (top < 8) top = 8;
  const caretTop = Math.min(Math.max(r.top + r.height / 2 - top, 18), Math.max(18, H - 18));
  return { top, left, side, caretTop };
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

function startOfWeek(key: string): Date {
  const [year, month, day] = key.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  return date;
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
  'h-10 w-full min-w-0 rounded-lg border border-input bg-card px-3 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground';

export default function ScheduleCalendar({ events, applications, className }: ScheduleCalendarProps) {
  const today = useMemo(() => new Date(), []);
  const todayKey = toDayKey(today);
  const [eventState, setEventState] = useState<CalendarEventData[]>(events);
  const [view, setView] = useState<ViewMode>('month');
  const [monthOffset, setMonthOffset] = useState(0);
  const [selectedDay, setSelectedDay] = useState(todayKey);
  const [monthDetailOpen, setMonthDetailOpen] = useState(false);
  const [weekDetailOpen, setWeekDetailOpen] = useState(true);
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

  // Popover chi tiết sự kiện (ADR-332v2): hover HOẶC click chip/khối sự kiện
  // → hiện KẾ neo; rời chuột (220ms) / Escape / bấm ngoài / cuộn → đóng.
  // Không ghim — click chip cũng mở aside ngày (bubble lên ô lịch).
  const [detailEvent, setDetailEvent] = useState<CalendarEventData | null>(null);
  const [detailAnchor, setDetailAnchor] = useState<HTMLElement | null>(null);
  const [detailPos, setDetailPos] = useState<{ top: number; left: number; side: 'left' | 'right' | 'center'; caretTop: number } | null>(null);
  const [detailBusy, setDetailBusy] = useState<'done' | 'delete' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const detailHideTimer = useRef<number | null>(null);
  const detailCardRef = useRef<HTMLDivElement>(null);
  // Portal ra body: ancestor .js-reveal giữ `translate` tạo containing block,
  // làm fixed neo sai viewport (lệch hẳn sidebar ~272px — phát hiện 22-11).
  const [portalReady, setPortalReady] = useState(false);
  useEffect(() => setPortalReady(true), []);

  // Đo card thật rồi mới đặt vị trí (frame đầu render tạm ẩn để không nhấp nháy).
  useLayoutEffect(() => {
    if (!detailEvent || !detailAnchor || !detailCardRef.current) return;
    setDetailPos(computeDetailPos(detailAnchor, detailCardRef.current));
  }, [detailEvent, detailAnchor]);

  // Escape / bấm ngoài (ngoài card + neo) → đóng.
  useEffect(() => {
    if (!detailEvent) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeDetail();
    };
    const onPointer = (e: PointerEvent) => {
      const card = detailCardRef.current;
      const target = e.target as Node;
      if (card && !card.contains(target) && detailAnchor && !detailAnchor.contains(target)) closeDetail();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointer);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointer);
    };
    // closeDetail chỉ gọi setters giá trị cố định — stale closure vô hại.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detailEvent, detailAnchor]);

  // Cuộn trang/container là neo trôi — đóng ngay cho khỏi lệch.
  useEffect(() => {
    if (!detailEvent) return;
    const onScroll = () => closeDetail();
    window.addEventListener('scroll', onScroll, true);
    return () => window.removeEventListener('scroll', onScroll, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detailEvent]);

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

  const weekDays = useMemo(
    () => Array.from({ length: 7 }, (_, i) => {
      const date = startOfWeek(selectedDay);
      date.setDate(date.getDate() + i);
      return toDayKey(date);
    }),
    [selectedDay]
  );

  const weekRange = `${weekDays[0].slice(8, 10)}/${weekDays[0].slice(5, 7)} - ${weekDays[6].slice(8, 10)}/${weekDays[6].slice(5, 7)}/${weekDays[6].slice(0, 4)}`;

  const stats = useMemo(() => [
    { label: 'Đơn ứng tuyển', value: applications.length, icon: BriefcaseIcon },
    {
      label: 'Lịch phỏng vấn sắp tới',
      value: eventState.filter((event) => event.kind === 'interview' && !event.done && event.startsAt >= `${todayKey}T00:00`).length,
      icon: CalendarDaysIcon,
    },
    { label: 'Đã hoàn thành', value: eventState.filter((event) => event.done).length, icon: CheckIcon },
  ], [applications.length, eventState, todayKey]);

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

  const weekBlocks = useMemo(() => weekDays.flatMap((key, dayIndex) => {
    const eventsForDay = (filteredByDay.get(key) ?? []).slice().sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    let cluster: Array<DayBlock & { dayIndex: number }> = [];
    let clusterEnd = -1;
    const blocks: Array<DayBlock & { dayIndex: number }> = [];
    const flush = () => {
      const cols = cluster.reduce((max, block) => Math.max(max, block.col + 1), 1);
      for (const block of cluster) block.cols = cols;
      cluster = [];
    };
    for (const event of eventsForDay) {
      const startMin = minutesOf(event.startsAt);
      if (cluster.length && startMin >= clusterEnd) flush();
      const block: DayBlock & { dayIndex: number } = {
        event, dayIndex, col: 0, cols: 1,
        top: (startMin / 60) * HOUR_H, endMin: startMin + 60,
      };
      while (cluster.some((item) => item.col === block.col && startMin < item.endMin)) block.col++;
      cluster.push(block);
      clusterEnd = Math.max(clusterEnd, block.endMin);
      blocks.push(block);
    }
    flush();
    return blocks;
  }), [filteredByDay, weekDays]);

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

  function toggleKind(kind: string): void {
    setKindFilter((prev) => ({ ...prev, [kind]: prev[kind] === false }));
  }

  function goToday(): void {
    setMonthOffset(0);
    setSelectedDay(todayKey);
  }

  function movePeriod(amount: number): void {
    if (view === 'month') setMonthOffset((offset) => offset + amount);
    else {
      const date = startOfWeek(selectedDay);
      date.setDate(date.getDate() + amount * (view === 'week' ? 7 : 1));
      selectDay(toDayKey(date));
    }
  }

  function selectDay(key: string): void {
    setSelectedDay(key);
    const [y, m] = key.split('-').map(Number);
    const target = y * 12 + (m - 1) - (today.getFullYear() * 12 + today.getMonth());
    if (target !== monthOffset) setMonthOffset(target);
  }

  /** Chọn ô ngày ở lịch tháng → mở panel chi tiết cạnh lịch tháng. */
  function openDay(key: string): void {
    selectDay(key);
    setMonthDetailOpen(true);
  }

  function selectWeekDay(key: string): void {
    selectDay(key);
    setWeekDetailOpen(true);
  }

  /** Mở popover chi tiết — hover và click như nhau (không ghim). */
  function openDetail(event: CalendarEventData, anchor: HTMLElement): void {
    if (detailHideTimer.current) {
      window.clearTimeout(detailHideTimer.current);
      detailHideTimer.current = null;
    }
    setDetailEvent(event);
    setDetailAnchor(anchor);
  }

  // Sau CLICK: giữ popover qua layout-shift (mở aside làm lịch co → mouseleave
  // "giả" dù chuột đứng yên); chỉ đóng khi chuột di chuyển thật > 3px.
  const keepUntilMoveRef = useRef(false);
  function pinDetailUntilMove(x: number, y: number): void {
    keepUntilMoveRef.current = true;
    const onMove = (ev: MouseEvent) => {
      if (Math.hypot(ev.clientX - x, ev.clientY - y) > 3) {
        keepUntilMoveRef.current = false;
        window.removeEventListener('mousemove', onMove);
        scheduleDetailHide();
      }
    };
    window.addEventListener('mousemove', onMove);
  }

  /** Rời neo: bỏ qua nếu đang trong grace sau click (layout-shift). */
  function guardDetailLeave(): void {
    if (keepUntilMoveRef.current) return;
    scheduleDetailHide();
  }

  /** Rời chuột khỏi chip/popover — hẹn đóng sau nháp, kịp quay lại bấm nút. */
  function scheduleDetailHide(): void {
    if (detailHideTimer.current) window.clearTimeout(detailHideTimer.current);
    detailHideTimer.current = window.setTimeout(() => {
      detailHideTimer.current = null;
      closeDetail();
    }, 220);
  }

  function cancelDetailHide(): void {
    if (detailHideTimer.current) {
      window.clearTimeout(detailHideTimer.current);
      detailHideTimer.current = null;
    }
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
    cancelDetailHide();
    setDetailEvent(null);
    setDetailAnchor(null);
    setDetailPos(null);
    setConfirmDelete(false);
  }

  const footerLabel = draft.applicationId
    ? `Gắn với vị trí: ${applications.find((a) => a.id === draft.applicationId)?.label ?? ''}`
    : 'Sự kiện tự do, không gắn vị trí nào.';

  const dayInterview = dayEvents.find((event) => event.kind === 'interview' && event.applicationId);
  // Minh họa empty-state mini lịch 3D — dùng chung rail "Sự kiện sắp tới" và panel
  // "Chi tiết ngày" để hai panel thay nhau (ADR-280) mà vẫn cùng một ngôn ngữ thị giác.
  const emptyCalendarArt = (
    <div className="relative mx-auto grid size-[5.5rem] shrink-0 place-items-center rounded-[1.35rem] bg-gradient-to-br from-violet-100 via-sky-50 to-amber-100/80 ring-1 ring-inset ring-violet-200/70 sm:size-24" aria-hidden="true">
      <div className="absolute inset-3 -rotate-6 rounded-xl bg-violet-200/80" />
      <div className="absolute inset-2 rotate-3 rounded-xl border border-white bg-white p-2 shadow-md">
        <div className="grid h-6 place-items-center rounded-md bg-gradient-to-r from-violet-600 via-indigo-500 to-sky-500 text-white">
          <CalendarDaysIcon className="size-4" />
        </div>
        <div className="mt-2 grid grid-cols-3 gap-1.5 px-1">
          <span className="size-1.5 rounded-full bg-violet-400" />
          <span className="size-1.5 rounded-full bg-sky-400" />
          <span className="size-1.5 rounded-full bg-amber-400" />
          <span className="size-1.5 rounded-full bg-slate-200" />
          <span className="size-1.5 rounded-full bg-violet-300" />
          <span className="size-1.5 rounded-full bg-slate-200" />
        </div>
      </div>
      <span className="absolute -right-1 top-3 grid size-7 place-items-center rounded-xl bg-amber-100 text-amber-600 shadow-sm ring-2 ring-white">
        <SparklesIcon className="size-4" />
      </span>
      <span className="absolute -bottom-1 left-1 grid size-6 place-items-center rounded-full bg-emerald-500 text-white shadow-sm ring-2 ring-white">
        <CheckIcon className="size-3.5" />
      </span>
    </div>
  );
  const renderDayDetails = (onClose: () => void) => (
    <aside className="folio-panel flex min-w-0 flex-col self-start overflow-hidden p-4 sm:p-5" aria-label="Chi tiết ngày đã chọn">
      {/* Header đồng bộ nguyên văn pattern rail "Sự kiện sắp tới" (cùng nhịp
          padding + chiều cao) để 2 panel thay nhau không nhảy height — owner
          22-11 chê 2 empty-state cùng art mà cao thấp lệch nhau. */}
      <div className="flex items-center justify-between gap-3 border-b border-border pb-3">
        <div className="flex min-w-0 items-center gap-2">
          <CalendarIcon className="size-4 shrink-0 text-primary" aria-hidden="true" />
          <h2 className="truncate text-[15px] font-semibold text-foreground">{selectedLabel}</h2>
          <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">{dayEvents.length} sự kiện</span>
        </div>
        <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Đóng chi tiết ngày">
          <XIcon className="size-4" aria-hidden="true" />
        </Button>
      </div>

      <div className="flex flex-col gap-4">
        {dayEvents.length > 0 ? (
          <>
            <button
              type="button"
              onClick={(e) => { openDetail(dayEvents[0], e.currentTarget); pinDetailUntilMove(e.clientX, e.clientY); }}
              className={cn('rounded-xl border-l-[3px] border-l-current p-4 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none', kindStyle(dayEvents[0].kind).tint)}
            >
              <span className="block text-[11px] font-semibold uppercase tracking-wide opacity-80">{kindLabel(dayEvents[0].kind)}</span>
              <span className="mt-2 block text-[15px] font-bold leading-snug text-foreground">{dayEvents[0].title}</span>
              <span className="mt-2 flex items-center gap-2 text-[13px] text-foreground/75">
                <ClockIcon className="size-4 shrink-0" aria-hidden="true" />
                {dayEvents[0].startsAt.slice(11, 16)}
              </span>
              {dayEvents[0].jobTitle && <span className="mt-2 block truncate text-xs text-muted-foreground">{dayEvents[0].jobTitle}</span>}
              {dayEvents[0].notes && <span className="mt-2 line-clamp-2 block text-xs leading-relaxed text-muted-foreground">{dayEvents[0].notes}</span>}
              <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-primary">Xem chi tiết <ChevronRightIcon className="size-3.5" aria-hidden="true" /></span>
            </button>
            {dayEvents.length > 1 && (
              <section aria-label="Các sự kiện khác trong ngày">
                <h3 className="mb-2 text-[13px] font-semibold text-foreground">Các sự kiện khác trong ngày</h3>
                <div className="divide-y divide-border">
                  {dayEvents.slice(1).map((event) => (
                    <button
                      key={event.id}
                      type="button"
                      onMouseEnter={(e) => openDetail(event, e.currentTarget)}
                      onMouseLeave={guardDetailLeave}
                      onClick={(e) => { openDetail(event, e.currentTarget); pinDetailUntilMove(e.clientX, e.clientY); }}
                      className="flex w-full items-start gap-3 py-3 text-left hover:bg-muted/30 focus-visible:outline-none"
                    >
                      <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', kindStyle(event.kind).dot)} aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-foreground">{event.title}</span>
                        <span className="mt-1 block text-xs text-muted-foreground">{event.startsAt.slice(11, 16)} · {kindLabel(event.kind)}</span>
                      </span>
                      <ChevronRightIcon className="mt-1 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    </button>
                  ))}
                </div>
              </section>
            )}
            {dayInterview?.applicationId && (
              <section className="rounded-xl bg-primary/[0.06] p-4" aria-label="Gợi ý chuẩn bị">
                <div className="flex items-center gap-2 text-primary">
                  <SparklesIcon className="size-4" aria-hidden="true" />
                  <h3 className="text-[13px] font-bold">Gợi ý cho bạn</h3>
                </div>
                <p className="mt-2 text-sm font-semibold text-foreground">Chuẩn bị cho buổi phỏng vấn</p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">Mở lộ trình ứng tuyển và phần chuẩn bị cho vị trí này.</p>
                <a href={`/dashboard/board/${encodeURIComponent(dayInterview.applicationId)}`} className="mt-3 inline-flex min-h-10 items-center gap-1 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground hover:opacity-90 focus-visible:outline-none">Mở lộ trình <ChevronRightIcon className="size-3.5" aria-hidden="true" /></a>
              </section>
            )}
          </>
        ) : (
          <div className="grid min-h-40 grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-3 py-5 sm:grid-cols-[6rem_minmax(0,1fr)] sm:gap-4 sm:py-6">
            {emptyCalendarArt}
            <div className="min-w-0">
              <h3 className="text-sm font-semibold leading-5 text-foreground">Chưa có sự kiện nào</h3>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">Thêm lịch phỏng vấn hoặc hạn ứng tuyển để dễ theo dõi.</p>
              <Button size="sm" className="mt-3" onClick={() => openFormAt(`${selectedDay}T09:00`)}>
                <CalendarPlusIcon className="size-3.5" aria-hidden="true" /> Thêm sự kiện
              </Button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );

  return (
    <div className={cn('flex flex-col gap-5', className)}>
      {/* Page header: tách tiêu đề khỏi bộ công cụ của lịch. */}
      <section
        className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between"
        aria-label="Điều khiển lịch"
      >
        <div className="flex min-w-0 items-center gap-3.5">
          <div className="grid size-12 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary">
            <CalendarDaysIcon className="size-6" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            {/* ADR-180 a11y: page h1 nằm trong shell; giữ thứ tự heading. */}
            <h2 className="text-[24px] font-bold leading-8 tracking-[-0.02em] text-foreground">
              Lịch của tôi
            </h2>
            <p className="mt-0.5 text-[13px] leading-5 text-muted-foreground">
              Theo dõi lịch phỏng vấn và các sự kiện quan trọng trong hành trình tìm việc của bạn.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 lg:justify-end">
          <div className="flex h-10 items-center rounded-md border border-border bg-muted/40 p-0.5" role="group" aria-label="Chế độ xem lịch">
            {(['month', 'week', 'day'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setView(mode)}
                aria-pressed={view === mode}
                className={cn(
                  'h-9 min-w-12 rounded px-2.5 text-xs font-medium transition-colors focus-visible:outline-none',
                  view === mode ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {mode === 'month' ? 'Tháng' : mode === 'week' ? 'Tuần' : 'Ngày'}
              </button>
            ))}
          </div>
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
                      ? 'border-transparent bg-muted text-foreground'
                      : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground'
                  )}
                >
                  <span
                    className={cn(
                      'size-1.5 rounded-full',
                      kindStyle(kind).dot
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

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-3" aria-label="Tổng quan lịch">
        {stats.map(({ label, value, icon: Icon }) => (
          <div key={label} className="folio-panel flex min-h-[76px] items-center gap-3 px-4 py-3 sm:px-5">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
              <Icon className="size-[18px]" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <span className="block font-mono text-xl font-semibold leading-6 tabular-nums text-foreground">{value}</span>
              <span className="mt-0.5 block truncate text-xs text-muted-foreground">{label}</span>
            </div>
          </div>
        ))}
      </section>

      {view === 'month' ? (
        <div className={cn(
          'grid min-w-0 grid-cols-1 transition-[grid-template-columns,gap] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
          // Hai panel thay nhau DÙNG CHUNG một template cột — aside giữ nguyên
          // chiều rộng khi click ngày (trước đây detail dùng cột rộng hơn khiến
          // panel "kéo dài" ngang + lịch co giật, owner chê 22-11).
          monthDetailOpen
            ? 'gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(17rem,0.95fr)]'
            : 'gap-0 lg:grid-cols-[minmax(0,1fr)_minmax(0,0fr)]'
        )}>
        <section className="folio-panel min-w-0 overflow-hidden" aria-label="Lịch tháng">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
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
              const isSelected = selectedDay === cell.key;
              const isWeekend = i % 7 >= 5;
              return (
                <button
                  key={cell.key}
                  type="button"
                  onClick={() => openDay(cell.key)}
                  aria-pressed={isSelected}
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
                    isToday && 'bg-primary/5',
                    isSelected && !isToday && 'bg-primary/[0.035]'
                  )}
                >
                  <span className="flex shrink-0 items-center justify-between">
                    {isToday ? (
                      <span className="grid size-6 place-items-center rounded-full bg-primary text-xs font-bold tabular-nums text-primary-foreground">
                        {cell.day}
                      </span>
                    ) : isSelected ? (
                      <span className="grid size-6 place-items-center rounded-full bg-primary/10 text-xs font-bold tabular-nums text-primary ring-1 ring-inset ring-primary/50">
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
                        // Hover chip → popover chi tiết (ADR-332); click chip mở
                        // popover + aside ngày (bubble lên ô lịch — owner 22-11).
                        onMouseEnter={(e) => openDetail(event, e.currentTarget)}
                        onMouseLeave={guardDetailLeave}
                        onClick={(e) => { openDetail(event, e.currentTarget); pinDetailUntilMove(e.clientX, e.clientY); }}
                        className={cn(
                          'flex h-[18px] cursor-pointer items-center gap-1 rounded px-1 text-[10px] font-medium sm:h-5 sm:gap-1.5 sm:px-1.5 sm:text-[11px]',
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
        <div
          className={cn(
            'min-h-0 min-w-0 overflow-hidden transition-[max-height,opacity,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
            monthDetailOpen
              ? 'max-h-[80vh] overflow-y-auto translate-y-0 opacity-100 lg:max-h-[calc(100vh-8rem)]'
              : 'pointer-events-none max-h-0 translate-y-2 opacity-0'
          )}
          aria-hidden={!monthDetailOpen}
          inert={!monthDetailOpen}
        >
          {renderDayDetails(() => setMonthDetailOpen(false))}
        </div>
        </div>
      ) : view === 'week' ? (
        <div className={cn('grid min-w-0 grid-cols-1 gap-4', weekDetailOpen && 'lg:grid-cols-[minmax(0,1.6fr)_minmax(17rem,1fr)]')}>
        <section className="folio-panel min-w-0 overflow-hidden" aria-label="Lịch theo tuần">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="icon-sm" onClick={() => movePeriod(-1)} aria-label="Tuần trước"><ChevronLeftIcon className="size-4" /></Button>
              <h2 className="text-sm font-semibold tabular-nums text-foreground">{weekRange}</h2>
              <Button variant="ghost" size="icon-sm" onClick={() => movePeriod(1)} aria-label="Tuần sau"><ChevronRightIcon className="size-4" /></Button>
            </div>
            <Button variant="outline" size="sm" onClick={goToday} disabled={isSelectedToday}>Hôm nay</Button>
          </div>
          <div className="grid grid-cols-7 border-b border-border md:hidden" aria-label="Chọn ngày trong tuần">
            {weekDays.map((key) => {
              const date = new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, Number(key.slice(8, 10)));
              return (
                <button key={key} type="button" onClick={() => selectWeekDay(key)} aria-pressed={selectedDay === key}
                  className={cn('flex min-h-14 flex-col items-center justify-center gap-1 text-xs', selectedDay === key && 'bg-primary/5 text-primary')}>
                  <span className="text-[10px] text-muted-foreground">{WEEKDAYS_VI[(date.getDay() + 6) % 7]}</span>
                  <span className={cn('grid size-7 place-items-center rounded-full tabular-nums', key === todayKey && 'bg-primary text-primary-foreground', selectedDay === key && key !== todayKey && 'ring-1 ring-primary')}>{date.getDate()}</span>
                </button>
              );
            })}
          </div>
          <div className="hidden overflow-x-auto md:block">
            <div className="min-w-[600px]">
              <div className="grid grid-cols-[52px_repeat(7,minmax(0,1fr))] border-b border-border">
                <span aria-hidden="true" />
                {weekDays.map((key, index) => (
                  <button key={key} type="button" onClick={() => selectWeekDay(key)} aria-pressed={selectedDay === key}
                    className={cn('min-h-14 border-l border-border px-2 text-left hover:bg-muted/40', selectedDay === key && 'bg-primary/5')}>
                    <span className="block text-[11px] text-muted-foreground">{WEEKDAYS_VI[index]}</span>
                    <span className={cn('mt-1 inline-grid size-7 place-items-center rounded-full text-sm tabular-nums', key === todayKey && 'bg-primary text-primary-foreground', selectedDay === key && key !== todayKey && 'ring-1 ring-primary')}>{Number(key.slice(8, 10))}</span>
                  </button>
                ))}
              </div>
              <div className="relative grid grid-cols-[52px_repeat(7,minmax(0,1fr))]" style={{ height: HOUR_H * 25 }}>
                {Array.from({ length: 24 }, (_, hour) => (
                  <div key={hour} className="absolute inset-x-0 z-0 grid grid-cols-[52px_repeat(7,minmax(0,1fr))]" style={{ top: hour * HOUR_H }} aria-hidden="true">
                    <span className="-translate-y-1/2 pr-2 text-right text-[10px] tabular-nums text-muted-foreground">{hour > 0 ? `${pad(hour)}:00` : ''}</span>
                    {weekDays.map((key) => <span key={key} className="h-px border-t border-border/60" />)}
                  </div>
                ))}
                <div className="absolute inset-y-0 right-0 left-[52px] grid grid-cols-7">
                  {weekDays.map((key, dayIndex) => (
                    <div key={key} className={cn('relative min-w-0 border-l border-border/70', selectedDay === key && 'bg-primary/[0.025]')}>
                      <button type="button" onClick={() => selectWeekDay(key)} aria-label={`Chọn ${dayLabel(key)}`} className="absolute inset-0 w-full" />
                      {weekBlocks.filter((block) => block.dayIndex === dayIndex).map((block) => (
                        <button
                          key={block.event.id}
                          type="button"
                          onMouseEnter={(e) => openDetail(block.event, e.currentTarget)}
                          onMouseLeave={guardDetailLeave}
                          onClick={(e) => { openDetail(block.event, e.currentTarget);
                        pinDetailUntilMove(e.clientX, e.clientY); pinDetailUntilMove(e.clientX, e.clientY); }}
                          aria-label={`${block.event.title}, ${block.event.startsAt.slice(11, 16)}, ${kindLabel(block.event.kind)}`}
                          className={cn('absolute z-[2] flex min-w-0 flex-col overflow-hidden rounded px-1.5 py-1 text-left text-white focus-visible:outline-none', kindStyle(block.event.kind).solid, block.event.done && 'opacity-60')}
                          style={{ top: block.top, height: HOUR_H - 4, left: `${(block.col / block.cols) * 100}%`, width: `calc(${100 / block.cols}% - 4px)` }}>
                          <span className="w-full truncate text-[11px] font-medium">{block.event.title}</span>
                          <span className="w-full truncate text-[10px] opacity-85">{block.event.startsAt.slice(11, 16)}</span>
                        </button>
                      ))}
                      {key === todayKey && <div className="absolute inset-x-0 z-[3] flex items-center" style={{ top: nowTop }} aria-hidden="true"><span className="h-px w-full bg-red-500/70" /></div>}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
          <div className="divide-y divide-border md:hidden">
            {dayEvents.length ? dayEvents.map((event) => (
              <button key={event.id} type="button" onClick={() => { setConfirmDelete(false); setDetailEvent(event); }} className="flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left focus-visible:outline-none">
                <span className={cn('h-9 w-1 shrink-0 rounded-full', kindStyle(event.kind).dot)} aria-hidden="true" />
                <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium text-foreground">{event.title}</span><span className="mt-1 block text-xs text-muted-foreground">{event.startsAt.slice(11, 16)} · {kindLabel(event.kind)}</span></span>
              </button>
            )) : <p className="px-4 py-6 text-sm text-muted-foreground">Ngày này chưa có sự kiện</p>}
          </div>
        </section>
        {weekDetailOpen && <div className="hidden md:block">{renderDayDetails(() => setWeekDetailOpen(false))}</div>}
        </div>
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
                <Button variant="ghost" size="icon-sm" onClick={() => movePeriod(-1)} aria-label="Ngày trước"><ChevronLeftIcon className="size-4" /></Button>
                <Button variant="outline" size="sm" onClick={goToday} disabled={isSelectedToday}>
                  Hôm nay
                </Button>
                <Button variant="ghost" size="icon-sm" onClick={() => movePeriod(1)} aria-label="Ngày sau"><ChevronRightIcon className="size-4" /></Button>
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
                        openDetail(block.event, e.currentTarget);
                        pinDetailUntilMove(e.clientX, e.clientY);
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
                        'absolute z-[1] flex cursor-grab flex-col justify-center gap-0.5 overflow-hidden rounded-md px-2 py-1 text-left shadow-sm outline-none transition-[filter] hover:z-[2] hover:brightness-105 focus-visible:z-[2]',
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
                  Tiêu đề sự kiện <span className="text-red-600">*</span>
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
                className="w-full resize-none rounded-lg border border-input bg-card px-3 py-2.5 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground"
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
      {/* Popover chi tiết sự kiện (ADR-332) — hover/click hiện KẾ neo, rời chuột đóng. */}
      {portalReady && detailEvent && detailAnchor && (() => {
        // Link template Google Calendar — null khi startsAt lỗi shape (ẩn link, không phá footer).
        const gcalUrl = googleCalendarEventUrl({
          title: detailEvent.title,
          startsAt: detailEvent.startsAt,
          kind: detailEvent.kind,
          notes: detailEvent.notes,
        });
        return createPortal(
          <div
            ref={detailCardRef}
            role="dialog"
            aria-label={`Chi tiết sự kiện: ${detailEvent.title}`}
            onMouseEnter={cancelDetailHide}
            onMouseLeave={guardDetailLeave}
            className={cn(
              'event-pop fixed z-50 w-[min(22rem,calc(100vw-1rem))]',
              !detailPos && 'invisible' // frame đo — useLayoutEffect đặt vị trí trước paint
            )}
            style={detailPos ? { top: detailPos.top, left: detailPos.left } : { top: -9999, left: -9999 }}
          >
            {/* caret chỉ về neo, bám theo tâm neo (bỏ qua mobile căn giữa) */}
            {detailPos && detailPos.side !== 'center' && (
              <span
                aria-hidden="true"
                className={cn(
                  'absolute z-[1] size-3 -translate-y-1/2 rotate-45 border-border bg-card shadow-[0_6px_16px_-6px_rgba(15,23,42,0.25)]',
                  detailPos.side === 'right' ? 'left-[-6px] border-b-[1.5px] border-l-[1.5px]' : 'right-[-6px] border-r-[1.5px] border-t-[1.5px]'
                )}
                style={{ top: detailPos.caretTop }}
              />
            )}
            <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-[0_18px_50px_-12px_rgba(15,23,42,0.28)]">
            <div className={cn('h-1.5 w-full', kindStyle(detailEvent.kind).dot)} aria-hidden="true" />
            <div className="flex items-start gap-3 px-4 pt-3.5 sm:px-5">
              <div className={cn('grid size-9 shrink-0 place-items-center rounded-lg', kindStyle(detailEvent.kind).solid)}>
                <CalendarIcon className="size-[18px]" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <p className={cn('text-[15px] font-bold leading-snug text-foreground', detailEvent.done && 'line-through opacity-70')}>
                  {detailEvent.title}
                </p>
                <span className={cn('mt-1 inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold', kindStyle(detailEvent.kind).tint)}>
                  {kindLabel(detailEvent.kind)}
                </span>
              </div>
              <button
                type="button"
                onClick={closeDetail}
                aria-label="Đóng chi tiết sự kiện"
                className="-mr-1 -mt-1 grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <XIcon className="size-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-3 flex flex-col gap-3 border-t border-border/60 px-4 py-3.5 sm:px-5">
              <div className="flex items-start gap-2.5">
                <ClockIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">{dayLabel(detailEvent.startsAt.slice(0, 10))}</p>
                  <p className="text-[13px] tabular-nums text-muted-foreground">{detailEvent.startsAt.slice(11, 16)}</p>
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
                  <p className="line-clamp-4 min-w-0 whitespace-pre-line text-[13px] leading-relaxed text-muted-foreground">{detailEvent.notes}</p>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-border bg-muted/30 px-4 py-3 sm:px-5">
              <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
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
                {gcalUrl && (
                  <a
                    href={gcalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-w-0 items-center gap-1 text-[11px] font-semibold text-primary transition-colors hover:text-primary/80"
                  >
                    Google Calendar
                    <ExternalLinkIcon className="size-3 shrink-0" aria-hidden="true" />
                  </a>
                )}
              </div>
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
                    <Trash2Icon className="size-3.5" aria-hidden="true" /> Xóa
                  </Button>
                )}
              </div>
            </div>
            </div>
          </div>,
          document.body
        );
      })()}
    </div>
  );
}
