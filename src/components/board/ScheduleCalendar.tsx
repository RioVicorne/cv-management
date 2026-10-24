import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  CalendarIcon,
  CalendarPlusIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  Loader2Icon,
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

// Khối Lịch (ADR-080/082): lịch TUẦN time-grid — cột ngày (T2–CN) × trục giờ
// 24h, sự kiện là khối đặt đúng vị trí giờ; now-indicator trên cột hôm nay;
// bấm ô trống bất kỳ để thêm sự kiện đúng giờ đó. Mobile: dải ngày cuộn ngang
// + lưới giờ 1 ngày. Sự kiện gắn vị trí trên bảng hoặc tự do; thêm qua dialog
// nổi, đánh dấu xong / xóa trực tiếp, optimistic + hoàn nguyên khi lỗi. Bảng
// màu aura-* (Material 3, global.css).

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

const WEEKDAYS_VI = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const WEEKDAYS_FULL = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ Nhật'];
const HOURS = Array.from({ length: 24 }, (_, i) => i);
const HOUR_ROW = 44; // px cho 1 giờ — khớp h-11 của ô slot

/** Màu theo loại sự kiện theo palette asset — khối time-grid: viền trái + nền tint. */
const KIND_STYLE: Record<string, { dot: string; ring: string; chip: string; solid: string; edge: string; tint: string }> = {
  deadline: {
    dot: 'bg-aura-error',
    ring: 'ring-2 ring-aura-error-container/60',
    chip: 'bg-aura-error-container/70 text-aura-on-error-container',
    solid: 'bg-aura-error text-aura-on-error shadow-sm',
    edge: 'border-aura-error',
    tint: 'bg-aura-error-container/50',
  },
  interview: {
    dot: 'bg-aura-primary',
    ring: 'ring-2 ring-aura-primary-fixed/70',
    chip: 'bg-aura-primary-fixed/80 text-aura-primary',
    solid: 'bg-aura-primary text-aura-on-primary shadow-sm',
    edge: 'border-aura-primary',
    tint: 'bg-aura-primary-fixed/60',
  },
  followup: {
    dot: 'bg-aura-secondary',
    ring: 'ring-2 ring-aura-secondary-container/70',
    chip: 'bg-aura-secondary-container/50 text-aura-on-secondary-container',
    solid: 'bg-aura-secondary text-aura-on-secondary shadow-sm',
    edge: 'border-aura-secondary',
    tint: 'bg-aura-secondary-container/40',
  },
  reminder: {
    dot: 'bg-aura-outline',
    ring: 'ring-2 ring-aura-surface-highest',
    chip: 'bg-aura-surface-high/70 text-aura-on-surface-variant',
    solid: 'bg-aura-outline text-white shadow-sm',
    edge: 'border-aura-outline',
    tint: 'bg-aura-surface-high/50',
  },
};

function kindStyle(kind: string) {
  return KIND_STYLE[kind] ?? KIND_STYLE.reminder;
}

function isEventKind(value: string): value is EventKind {
  return value in EVENT_KIND_LABELS;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function toDayKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Thứ Hai của tuần chứa d (tuần VN bắt đầu T2). */
function weekStartOf(d: Date): Date {
  const s = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  s.setDate(s.getDate() - ((s.getDay() + 6) % 7));
  return s;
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

interface TimeColumnProps {
  dayKey: string;
  dayEvents: CalendarEventData[];
  isToday: boolean;
  isWeekend: boolean;
  now: Date;
  onSlotClick: (startsAt: string) => void;
  onToggleDone: (event: CalendarEventData) => void;
  onDelete: (event: CalendarEventData) => void;
}

/** Một cột ngày: 24 ô giờ bấm được + khối sự kiện + now-indicator. */
function TimeColumn({ dayKey, dayEvents, isToday, isWeekend, now, onSlotClick, onToggleDone, onDelete }: TimeColumnProps) {
  const evs = useMemo(
    () => dayEvents.slice().sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
    [dayEvents]
  );
  const nowTop = ((now.getHours() * 60 + now.getMinutes()) / 60) * HOUR_ROW;
  return (
    <div
      className={cn(
        'relative min-w-0 flex-1',
        isWeekend && 'bg-aura-surface/40',
        isToday && 'bg-aura-primary-fixed/10'
      )}
    >
      {HOURS.map((h) => (
        <button
          key={h}
          type="button"
          onClick={() => onSlotClick(`${dayKey}T${pad(h)}:00`)}
          aria-label={`Thêm sự kiện lúc ${pad(h)}:00, ngày ${dayKey.slice(8, 10)}/${dayKey.slice(5, 7)}`}
          className="block h-11 w-full border-t border-aura-outline-variant/20 transition-colors first:border-t-0 hover:bg-aura-primary-fixed/25"
        />
      ))}
      {evs.map((event) => {
        const hh = Number(event.startsAt.slice(11, 13));
        const mm = Number(event.startsAt.slice(14, 16));
        const top = ((hh * 60 + mm) / 60) * HOUR_ROW;
        // Cùng giờ bắt đầu → chia bề ngang cột
        const sameStart = evs.filter((o) => o.startsAt === event.startsAt);
        const idx = sameStart.indexOf(event);
        const w = 100 / sameStart.length;
        const label = isEventKind(event.kind) ? EVENT_KIND_LABELS[event.kind] : event.kind;
        return (
          <div
            key={event.id}
            className="group absolute z-10"
            style={{ top: top + 1, height: HOUR_ROW - 5, left: `calc(${idx * w}% + 2px)`, width: `calc(${w}% - 4px)` }}
          >
            <button
              type="button"
              onClick={() => onToggleDone(event)}
              aria-pressed={event.done}
              aria-label={event.done ? `Đánh dấu chưa xong: ${event.title}` : `Đánh dấu đã xong: ${event.title}`}
              title={`${label} · ${event.startsAt.slice(11, 16)} · ${event.title}`}
              className={cn(
                'flex h-full w-full flex-col justify-center gap-0.5 overflow-hidden rounded-lg border-l-[3px] px-1.5 py-1 text-left shadow-[0_1px_4px_rgba(11,28,48,0.08)] transition-opacity',
                kindStyle(event.kind).edge,
                kindStyle(event.kind).tint,
                event.done && 'opacity-55'
              )}
            >
              <span className="font-mono text-[10px] font-bold leading-none tabular-nums text-aura-on-surface-variant">
                {event.startsAt.slice(11, 16)}
              </span>
              <span
                className={cn(
                  'truncate text-[11px] font-semibold leading-tight text-aura-on-surface',
                  event.done && 'line-through decoration-aura-outline-variant'
                )}
              >
                {event.title}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onDelete(event)}
              aria-label={`Xóa sự kiện ${event.title}`}
              className="absolute -right-1 -top-1.5 hidden size-5 place-items-center rounded-full border border-aura-outline-variant/40 bg-aura-surface-lowest text-aura-on-surface-variant shadow-sm group-hover:grid hover:bg-aura-error-container/70 hover:text-aura-on-error-container"
            >
              <Trash2Icon className="size-2.5" />
            </button>
          </div>
        );
      })}
      {isToday && (
        <div className="pointer-events-none absolute inset-x-0 z-20" style={{ top: nowTop }} aria-hidden="true">
          <div className="relative h-0 border-t-2 border-aura-error">
            <span className="absolute -top-[5px] -left-1 size-2.5 rounded-full bg-aura-error shadow-sm" />
          </div>
        </div>
      )}
    </div>
  );
}

export default function ScheduleCalendar({ events, applications, className }: ScheduleCalendarProps) {
  const today = useMemo(() => new Date(), []);
  const todayKey = toDayKey(today);
  const [eventState, setEventState] = useState<CalendarEventData[]>(events);
  const [weekOffset, setWeekOffset] = useState(0);
  const [mobileDay, setMobileDay] = useState(todayKey);
  const [kindFilter, setKindFilter] = useState<Record<string, boolean>>({});
  const [dialogOpen, setDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [miniMonthOffset, setMiniMonthOffset] = useState(0);
  const desktopScrollRef = useRef<HTMLDivElement>(null);
  const mobileScrollRef = useRef<HTMLDivElement>(null);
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

  // Now-indicator đi theo phút thật.
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(id);
  }, []);

  // Mở lưới ở khung giờ hiện tại (trừ hôm sau 2 giờ).
  useEffect(() => {
    const target = Math.max(0, (today.getHours() - 2) * HOUR_ROW);
    if (desktopScrollRef.current) desktopScrollRef.current.scrollTop = target;
    if (mobileScrollRef.current) mobileScrollRef.current.scrollTop = target;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const weekDays = useMemo(() => {
    const start = weekStartOf(today);
    start.setDate(start.getDate() + weekOffset * 7);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      return { key: toDayKey(d), day: d.getDate(), weekday: i, date: d };
    });
  }, [weekOffset, today]);

  // Đổi tuần trên mobile → ngày đang chọn không thuộc tuần mới thì nhảy về đầu tuần.
  useEffect(() => {
    if (!weekDays.some((d) => d.key === mobileDay)) setMobileDay(weekDays[0].key);
  }, [weekDays, mobileDay]);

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

  // Mini-month (widget kiểu iOS): tháng đang mở — ô trống cho ngày tháng kề.
  const miniMonth = useMemo(() => {
    const base = new Date(today.getFullYear(), today.getMonth() + miniMonthOffset, 1);
    return {
      year: base.getFullYear(),
      month: base.getMonth(),
      startOffset: (base.getDay() + 6) % 7,
      days: new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate(),
    };
  }, [miniMonthOffset, today]);

  // Mini-month bám theo tuần đang xem trên lưới chính.
  useEffect(() => {
    const mid = weekDays[3].date;
    setMiniMonthOffset(mid.getFullYear() * 12 + mid.getMonth() - (today.getFullYear() * 12 + today.getMonth()));
  }, [weekDays, today]);

  function jumpToWeek(dayKey: string): void {
    const [y, m, d] = dayKey.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    const weeks = Math.round((weekStartOf(date).getTime() - weekStartOf(today).getTime()) / (7 * 86400000));
    setWeekOffset(weeks);
    setMobileDay(dayKey);
  }

  const isCurrentWeek = weekDays.some((d) => d.key === todayKey);
  const ws = weekDays[0];
  const we = weekDays[6];
  const weekLabel =
    ws.date.getMonth() === we.date.getMonth()
      ? `${ws.day} – ${we.day} tháng ${we.date.getMonth() + 1}, ${we.date.getFullYear()}`
      : `${ws.day}/${ws.date.getMonth() + 1} – ${we.day}/${we.date.getMonth() + 1}`;

  function toggleKind(kind: string): void {
    setKindFilter((prev) => ({ ...prev, [kind]: prev[kind] === false }));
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
      toast.success('Đã thêm sự kiện vào lịch.');
      setDialogOpen(false);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function toggleDone(event: CalendarEventData): Promise<void> {
    const next = !event.done;
    const snapshot = eventState;
    setEventState((prev) => prev.map((e) => (e.id === event.id ? { ...e, done: next } : e)));
    try {
      await api(`/api/events/${event.id}`, 'PATCH', { done: next });
    } catch (err) {
      setEventState(snapshot);
      toast.error((err as Error).message);
    }
  }

  async function removeEvent(event: CalendarEventData): Promise<void> {
    const snapshot = eventState;
    setEventState((prev) => prev.filter((e) => e.id !== event.id));
    try {
      await api(`/api/events/${event.id}`, 'DELETE');
    } catch (err) {
      setEventState(snapshot);
      toast.error((err as Error).message);
    }
  }

  const columnProps = {
    now,
    onSlotClick: (startsAt: string) => openFormAt(startsAt),
    onToggleDone: (event: CalendarEventData) => void toggleDone(event),
    onDelete: (event: CalendarEventData) => void removeEvent(event),
  };

  return (
    <div className={cn('grid min-h-0 flex-1 gap-3 lg:grid-cols-[248px_minmax(0,1fr)] lg:gap-4', className)}>
      {/* Toolbar: khoảng tuần + stepper + nút thêm */}
      <section className="flex flex-wrap items-center justify-between gap-3 lg:col-span-2" aria-label="Điều khiển lịch tuần">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-baseline gap-2">
            <h2 className="text-xl font-bold tracking-tight text-aura-on-surface">Lịch tuần</h2>
            <span className="text-[13px] font-medium text-aura-on-surface-variant">{weekLabel}</span>
          </div>
          <div className="flex items-center rounded-xl border border-aura-outline-variant/40 bg-aura-surface-lowest p-0.5 shadow-sm">
            <button
              type="button"
              onClick={() => setWeekOffset((w) => w - 1)}
              className="grid size-7 place-items-center rounded-lg text-aura-on-surface-variant transition-colors hover:bg-aura-surface-container hover:text-aura-on-surface"
              aria-label="Tuần trước"
            >
              <ChevronLeftIcon className="size-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setWeekOffset(0);
                setMobileDay(todayKey);
              }}
              className={cn(
                'rounded-lg px-2.5 py-1 text-xs font-medium transition-colors hover:bg-aura-surface-container',
                isCurrentWeek ? 'text-aura-outline' : 'text-aura-on-surface'
              )}
            >
              Tuần này
            </button>
            <button
              type="button"
              onClick={() => setWeekOffset((w) => w + 1)}
              className="grid size-7 place-items-center rounded-lg text-aura-on-surface-variant transition-colors hover:bg-aura-surface-container hover:text-aura-on-surface"
              aria-label="Tuần sau"
            >
              <ChevronRightIcon className="size-4" />
            </button>
          </div>
        </div>
        <Button
          size="sm"
          className="rounded-xl bg-aura-primary text-aura-on-primary shadow-[0_2px_8px_rgba(67,56,202,0.16)] hover:bg-aura-primary-container"
          onClick={() => openFormAt(`${todayKey}T09:00`)}
        >
          <CalendarPlusIcon className="size-3.5" aria-hidden="true" />
          Thêm sự kiện
        </Button>
      </section>

      {/* Pill lọc loại sự kiện */}
      <section className="flex flex-wrap items-center gap-1.5 lg:col-span-2" aria-label="Lọc theo loại sự kiện">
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
                  : 'border-aura-outline-variant/50 bg-aura-surface-lowest text-aura-on-surface-variant hover:bg-aura-surface-container/60'
              )}
            >
              <span
                className={cn('size-2 rounded-full', active ? 'bg-white/70' : cn(kindStyle(kind).dot, kindStyle(kind).ring))}
                aria-hidden="true"
              />
              {EVENT_KIND_LABELS[kind]}
            </button>
          );
        })}
        <span className="ml-auto hidden items-center gap-1 text-[11px] text-aura-outline sm:flex">
          <ClockIcon className="size-3" aria-hidden="true" />
          Bấm ô trống để thêm sự kiện tại giờ đó
        </span>
      </section>

      {/* Mini-month lịch thu gọn (widget kiểu iOS, theo ảnh user gửi): trắng
          tối giản, chỉ số ngày (ô tháng kề để trống), hôm nay nền tròn đặc,
          tuần đang xem tô nhạt, chấm nhỏ = có sự kiện; bấm ngày nhảy lưới tuần
          tới tuần đó. Tự bám theo tuần đang xem. */}
      <aside className="flex flex-col" aria-label="Lịch tháng thu gọn">
        <div className="rounded-2xl border border-aura-outline-variant/40 bg-aura-surface-lowest p-3.5 shadow-[0_1px_8px_rgba(11,28,48,0.04)]">
          <div className="mb-2 flex items-center justify-between">
            <button
              type="button"
              onClick={() => setMiniMonthOffset((m) => m - 1)}
              className="grid size-7 place-items-center rounded-lg text-aura-on-surface-variant transition-colors hover:bg-aura-surface-container"
              aria-label="Tháng trước"
            >
              <ChevronLeftIcon className="size-4" />
            </button>
            <span className="text-[13px] font-bold text-aura-on-surface">
              Tháng {miniMonth.month + 1}, {miniMonth.year}
            </span>
            <button
              type="button"
              onClick={() => setMiniMonthOffset((m) => m + 1)}
              className="grid size-7 place-items-center rounded-lg text-aura-on-surface-variant transition-colors hover:bg-aura-surface-container"
              aria-label="Tháng sau"
            >
              <ChevronRightIcon className="size-4" />
            </button>
          </div>
          <div className="grid grid-cols-7">
            {WEEKDAYS_VI.map((wd) => (
              <div key={wd} className="pb-1 text-center text-[10px] font-semibold uppercase tracking-wide text-aura-outline">
                {wd}
              </div>
            ))}
            {Array.from({ length: miniMonth.startOffset }, (_, i) => (
              <div key={`blank-${i}`} aria-hidden="true" />
            ))}
            {Array.from({ length: miniMonth.days }, (_, i) => i + 1).map((day) => {
              const key = `${miniMonth.year}-${pad(miniMonth.month + 1)}-${pad(day)}`;
              const isToday = key === todayKey;
              const inActiveWeek = weekDays.some((d) => d.key === key);
              const hasEvents = filteredByDay.has(key);
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => jumpToWeek(key)}
                  title={`${WEEKDAYS_FULL[(new Date(miniMonth.year, miniMonth.month, day).getDay() + 6) % 7]}, ngày ${day}/${miniMonth.month + 1}`}
                  aria-label={`Xem tuần của ngày ${day} tháng ${miniMonth.month + 1} năm ${miniMonth.year}`}
                  aria-current={isToday ? 'date' : undefined}
                  className={cn(
                    'flex h-9 flex-col items-center justify-center rounded-full transition-colors',
                    isToday
                      ? 'bg-aura-primary font-bold text-aura-on-primary'
                      : inActiveWeek
                        ? 'bg-aura-primary-fixed/60 font-semibold text-aura-on-surface'
                        : 'text-aura-on-surface-variant hover:bg-aura-surface-container'
                  )}
                >
                  <span className="text-[12.5px] leading-none tabular-nums">{day}</span>
                  <span
                    className={cn('mt-1 size-1 rounded-full bg-current', hasEvents ? 'opacity-70' : 'opacity-0')}
                    aria-hidden="true"
                  />
                </button>
              );
            })}
          </div>
        </div>
      </aside>

      {/* Cột phải: lưới tuần (desktop + mobile) + dialog */}
      <div className="flex min-h-0 flex-col">
        {/* Lưới tuần desktop: 7 cột ngày × 24 giờ */}
        <div
          ref={desktopScrollRef}
        className="hidden min-h-0 flex-1 overflow-y-auto rounded-2xl border border-aura-outline-variant/40 bg-aura-surface-lowest shadow-[0_1px_8px_rgba(11,28,48,0.04)] lg:block"
      >
        <div className="sticky top-0 z-30 grid grid-cols-[3rem_repeat(7,minmax(0,1fr))] border-b border-aura-outline-variant/40 bg-aura-surface-low">
          <div className="border-r border-aura-outline-variant/20" aria-hidden="true" />
          {weekDays.map((d) => {
            const isToday = d.key === todayKey;
            return (
              <div
                key={d.key}
                className={cn(
                  'flex items-center justify-center gap-1.5 border-r border-aura-outline-variant/20 py-2 last:border-r-0',
                  d.weekday >= 5 && 'bg-aura-surface-container/40'
                )}
              >
                <span
                  className={cn(
                    'text-[11px] font-semibold uppercase tracking-wider',
                    isToday ? 'text-aura-primary' : d.weekday >= 5 ? 'text-aura-outline' : 'text-aura-on-surface-variant'
                  )}
                >
                  {WEEKDAYS_VI[d.weekday]}
                </span>
                <span
                  className={cn(
                    'grid size-6 place-items-center rounded-lg text-[13px] font-bold tabular-nums',
                    isToday ? 'bg-aura-primary text-aura-on-primary' : 'text-aura-on-surface'
                  )}
                >
                  {d.day}
                </span>
              </div>
            );
          })}
        </div>
        <div className="grid grid-cols-[3rem_repeat(7,minmax(0,1fr))]">
          <div className="border-r border-aura-outline-variant/20" aria-hidden="true">
            {HOURS.map((h) => (
              <div key={h} className="h-11 pr-1.5 pt-0.5 text-right font-mono text-[10px] tabular-nums text-aura-outline">
                {h === 0 ? '' : `${pad(h)}:00`}
              </div>
            ))}
          </div>
          {weekDays.map((d) => (
            <div key={d.key} className="border-r border-aura-outline-variant/20 last:border-r-0">
              <TimeColumn
                dayKey={d.key}
                dayEvents={filteredByDay.get(d.key) ?? []}
                isToday={d.key === todayKey}
                isWeekend={d.weekday >= 5}
                {...columnProps}
              />
            </div>
          ))}
        </div>
      </div>

      {/* Mobile: dải ngày của tuần + lưới giờ 1 ngày */}
      <div className="flex min-h-0 flex-1 flex-col gap-2 lg:hidden">
        <div className="flex gap-1 overflow-x-auto pb-1" role="tablist" aria-label="Chọn ngày trong tuần">
          {weekDays.map((d) => {
            const isToday = d.key === todayKey;
            const selected = d.key === mobileDay;
            const count = (filteredByDay.get(d.key) ?? []).length;
            return (
              <button
                key={d.key}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setMobileDay(d.key)}
                className={cn(
                  'flex min-w-[3.25rem] flex-col items-center gap-0.5 rounded-xl border px-2 py-1.5 transition-colors',
                  selected
                    ? 'border-transparent bg-aura-primary text-aura-on-primary shadow-sm'
                    : 'border-aura-outline-variant/40 bg-aura-surface-lowest text-aura-on-surface-variant hover:bg-aura-surface-container/60'
                )}
              >
                <span className="text-[10px] font-semibold uppercase tracking-wider">{WEEKDAYS_VI[d.weekday]}</span>
                <span className={cn('text-base font-bold tabular-nums', isToday && !selected && 'text-aura-primary')}>
                  {d.day}
                </span>
                <span
                  className={cn(
                    'flex h-1 items-center gap-0.5',
                    count === 0 && (isToday ? 'w-1' : 'w-0')
                  )}
                  aria-hidden="true"
                >
                  {count > 0 &&
                    (filteredByDay.get(d.key) ?? []).slice(0, 3).map((event) => (
                      <span key={event.id} className={cn('size-1 rounded-full', selected ? 'bg-white/80' : kindStyle(event.kind).dot)} />
                    ))}
                </span>
              </button>
            );
          })}
        </div>
        <div
          ref={mobileScrollRef}
          className="min-h-0 flex-1 overflow-y-auto rounded-2xl border border-aura-outline-variant/40 bg-aura-surface-lowest shadow-[0_1px_8px_rgba(11,28,48,0.04)]"
        >
          <div className="sticky top-0 z-30 flex items-center justify-between border-b border-aura-outline-variant/40 bg-aura-surface-low px-3 py-2">
            <span className="text-[13px] font-semibold text-aura-on-surface">
              {WEEKDAYS_VI[weekDays.find((d) => d.key === mobileDay)?.weekday ?? 0]}, ngày{' '}
              {mobileDay.slice(8, 10)}/{mobileDay.slice(5, 7)}
            </span>
            {mobileDay === todayKey && (
              <span className="rounded-full bg-aura-primary px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-aura-on-primary">
                Hôm nay
              </span>
            )}
          </div>
          <div className="grid grid-cols-[3rem_1fr]">
            <div className="border-r border-aura-outline-variant/20" aria-hidden="true">
              {HOURS.map((h) => (
                <div key={h} className="h-11 pr-1.5 pt-0.5 text-right font-mono text-[10px] tabular-nums text-aura-outline">
                  {h === 0 ? '' : `${pad(h)}:00`}
                </div>
              ))}
            </div>
            <TimeColumn
              dayKey={mobileDay}
              dayEvents={filteredByDay.get(mobileDay) ?? []}
              isToday={mobileDay === todayKey}
              isWeekend={(weekDays.find((d) => d.key === mobileDay)?.weekday ?? 0) >= 5}
              {...columnProps}
            />
          </div>
        </div>
      </div>

      {/* Dialog thêm sự kiện: gradient đỉnh, segmented 4 loại màu, ngày/giờ
          tách ô (click slot giờ sẽ mở sẵn đúng giờ), ghi chú tùy chọn. */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="gap-0 overflow-hidden border-aura-outline-variant/40 bg-aura-surface-lowest p-0 sm:max-w-xl">
          <div
            className="h-1.5 w-full bg-gradient-to-r from-aura-error via-aura-primary to-aura-secondary"
            aria-hidden="true"
          />
          <div className="flex items-center gap-3 px-5 pt-4 sm:px-6 sm:pt-5">
            <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-aura-primary-fixed text-aura-primary shadow-sm">
              <CalendarPlusIcon className="size-5" aria-hidden="true" />
            </div>
            <div className="flex min-w-0 flex-col gap-0.5">
              <DialogTitle className="text-left text-base font-bold tracking-tight text-aura-on-surface">
                Thêm sự kiện lịch
              </DialogTitle>
              <DialogDescription className="text-left text-xs text-aura-on-surface-variant">
                Sự kiện hiện trên lưới tuần đúng vị trí giờ đã chọn.
              </DialogDescription>
            </div>
          </div>

          <div className="flex flex-col gap-4 px-5 py-4 sm:px-6">
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="cal-event-title"
                className="flex items-center justify-between text-[13px] font-semibold text-aura-on-surface"
              >
                <span>
                  Tiêu đề sự kiện <span className="text-aura-error">*</span>
                </span>
                <span className="text-[11px] font-normal text-aura-on-surface-variant">Tối đa 120 ký tự</span>
              </label>
              <input
                id="cal-event-title"
                value={draft.title}
                onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
                maxLength={120}
                autoFocus
                placeholder="Ví dụ: Phỏng vấn kỹ thuật vòng 1"
                className="h-11 w-full min-w-0 rounded-xl border-0 bg-aura-surface-low px-3.5 text-sm text-aura-on-surface outline-none transition-colors placeholder:text-aura-on-surface-variant hover:bg-aura-surface-container focus-visible:bg-aura-surface-lowest focus-visible:ring-2 focus-visible:ring-aura-primary"
              />
            </div>

            {/* Hàng ngày + giờ trong khung nền */}
            <div className="grid grid-cols-1 gap-3 rounded-xl bg-aura-surface-low p-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <label htmlFor="cal-event-date" className="text-[11px] font-medium text-aura-on-surface-variant">
                  Ngày
                </label>
                <div className="flex h-10 items-center gap-2 rounded-xl bg-aura-surface-lowest px-3 shadow-xs">
                  <CalendarIcon className="size-4 shrink-0 text-aura-primary" aria-hidden="true" />
                  <input
                    id="cal-event-date"
                    type="date"
                    value={draft.startsAt.slice(0, 10)}
                    onChange={(e) =>
                      e.target.value &&
                      setDraft((d) => ({ ...d, startsAt: `${e.target.value}T${d.startsAt.slice(11, 16)}` }))
                    }
                    className="w-full min-w-0 bg-transparent text-sm text-aura-on-surface outline-none"
                  />
                </div>
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="cal-event-time" className="text-[11px] font-medium text-aura-on-surface-variant">
                  Giờ
                </label>
                <div className="flex h-10 items-center gap-2 rounded-xl bg-aura-surface-lowest px-3 shadow-xs">
                  <ClockIcon className="size-4 shrink-0 text-aura-primary" aria-hidden="true" />
                  <input
                    id="cal-event-time"
                    type="time"
                    value={draft.startsAt.slice(11, 16)}
                    onChange={(e) =>
                      e.target.value &&
                      setDraft((d) => ({ ...d, startsAt: `${d.startsAt.slice(0, 10)}T${e.target.value}` }))
                    }
                    className="w-full min-w-0 bg-transparent text-sm text-aura-on-surface outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Segmented chọn loại sự kiện */}
            <div className="flex flex-col gap-1.5" role="group" aria-labelledby="cal-event-kind-label">
              <span id="cal-event-kind-label" className="text-[13px] font-semibold text-aura-on-surface">
                Loại sự kiện
              </span>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                {(Object.keys(EVENT_KIND_LABELS) as EventKind[]).map((kind) => (
                  <label key={kind} className="cursor-pointer">
                    <input
                      type="radio"
                      name="cal-event-kind"
                      className="sr-only"
                      checked={draft.kind === kind}
                      onChange={() => setDraft((d) => ({ ...d, kind }))}
                    />
                    <div
                      className={cn(
                        'flex h-9 items-center justify-center rounded-lg bg-aura-surface-container/60 text-xs font-semibold text-aura-on-surface-variant transition-colors',
                        draft.kind === kind && kindStyle(kind).solid
                      )}
                    >
                      {EVENT_KIND_LABELS[kind]}
                    </div>
                  </label>
                ))}
              </div>
            </div>

            {applications.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="cal-event-app" className="text-[13px] font-semibold text-aura-on-surface">
                  Gắn vị trí đang theo dõi
                </label>
                <select
                  id="cal-event-app"
                  value={draft.applicationId}
                  onChange={(e) => setDraft((d) => ({ ...d, applicationId: e.target.value }))}
                  className="select-native h-10 w-full rounded-xl"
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
                className="flex items-center justify-between text-[13px] font-semibold text-aura-on-surface"
              >
                Ghi chú
                <span className="text-[11px] font-normal text-aura-on-surface-variant">Tùy chọn, tối đa 500 ký tự</span>
              </label>
              <textarea
                id="cal-event-notes"
                rows={3}
                maxLength={500}
                value={draft.notes}
                onChange={(e) => setDraft((d) => ({ ...d, notes: e.target.value }))}
                placeholder="Link họp, người gặp, việc cần chuẩn bị…"
                className="w-full resize-none rounded-xl border-0 bg-aura-surface-low px-3.5 py-2.5 text-sm text-aura-on-surface outline-none transition-colors placeholder:text-aura-on-surface-variant hover:bg-aura-surface-container focus-visible:bg-aura-surface-lowest focus-visible:ring-2 focus-visible:ring-aura-primary"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-aura-outline-variant/30 bg-aura-surface-low/60 px-5 py-3 sm:px-6">
            <p className="min-w-0 flex-1 truncate text-[11px] text-aura-on-surface-variant">
              {draft.applicationId
                ? `Gắn với vị trí: ${applications.find((a) => a.id === draft.applicationId)?.label ?? ''}`
                : 'Sự kiện tự do, không gắn vị trí nào.'}
            </p>
            <div className="flex shrink-0 items-center gap-2">
              <Button
                variant="ghost"
                className="h-9 text-aura-on-surface-variant hover:bg-aura-surface-container hover:text-aura-on-surface"
                onClick={() => setDialogOpen(false)}
              >
                Hủy
              </Button>
              <Button
                className="h-9 gap-1.5 rounded-xl bg-aura-primary text-aura-on-primary shadow-[0_4px_16px_rgba(42,20,180,0.24)] hover:bg-aura-primary-container"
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
      </div>
    </div>
  );
}
