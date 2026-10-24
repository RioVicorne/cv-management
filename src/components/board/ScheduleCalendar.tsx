import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  CalendarCheckIcon,
  CalendarIcon,
  CalendarPlusIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  InfoIcon,
  Loader2Icon,
  PlusIcon,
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

// Khối Lịch (ADR-080): lịch tháng hành trình ứng tuyển. Sự kiện (hạn nộp /
// phỏng vấn / nhắc theo dõi / lưu ý) gắn vị trí trên bảng hoặc tự do; thêm qua
// dialog nổi, đánh dấu xong / xóa trực tiếp trên timeline ngày, optimistic +
// hoàn nguyên khi lỗi. Bố cục + bảng màu theo asset "Aura Calendar" (Material
// 3, tokens aura-* trong global.css): toolbar tháng + badge tuần/quý, legend
// chấm ring, grid full-bleed hairline (số to giữa ô, ô hôm nay nổi ring),
// bottom strip thống kê + hint row. Mọi số liệu tính từ data thật.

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

/** Màu theo loại sự kiện theo palette asset — chấm (+ring), chip, nền nút chọn. */
const KIND_STYLE: Record<string, { dot: string; ring: string; chip: string; solid: string }> = {
  deadline: {
    dot: 'bg-aura-error',
    ring: 'ring-2 ring-aura-error-container/60',
    chip: 'bg-aura-error-container/70 text-aura-on-error-container',
    solid: 'bg-aura-error text-aura-on-error shadow-sm',
  },
  interview: {
    dot: 'bg-aura-primary',
    ring: 'ring-2 ring-aura-primary-fixed/70',
    chip: 'bg-aura-primary-fixed/80 text-aura-primary',
    solid: 'bg-aura-primary text-aura-on-primary shadow-sm',
  },
  followup: {
    dot: 'bg-aura-secondary',
    ring: 'ring-2 ring-aura-secondary-container/70',
    chip: 'bg-aura-secondary-container/50 text-aura-on-secondary-container',
    solid: 'bg-aura-secondary text-aura-on-secondary shadow-sm',
  },
  reminder: {
    dot: 'bg-aura-outline',
    ring: 'ring-2 ring-aura-surface-highest',
    chip: 'bg-aura-surface-high/70 text-aura-on-surface-variant',
    solid: 'bg-aura-outline text-white shadow-sm',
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

function defaultTimeFor(dayKey: string): string {
  return `${dayKey}T09:00`;
}

function isoWeek(d: Date): number {
  const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - dayNum + 3);
  const firstThursday = new Date(Date.UTC(date.getUTCFullYear(), 0, 4));
  const firstDayNum = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - firstDayNum + 3);
  return 1 + Math.round((date.getTime() - firstThursday.getTime()) / (7 * 86400000));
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

export default function ScheduleCalendar({ events, applications, className }: ScheduleCalendarProps) {
  const today = useMemo(() => new Date(), []);
  const todayKey = toDayKey(today);
  const [eventState, setEventState] = useState<CalendarEventData[]>(events);
  const [viewYear, setViewYear] = useState(today.getFullYear());
  const [viewMonth, setViewMonth] = useState(today.getMonth());
  const [selectedDay, setSelectedDay] = useState(todayKey);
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

  const eventsByDay = useMemo(() => {
    const map = new Map<string, CalendarEventData[]>();
    for (const event of eventState) {
      const key = event.startsAt.slice(0, 10);
      const list = map.get(key);
      if (list) list.push(event);
      else map.set(key, [event]);
    }
    return map;
  }, [eventState]);

  // Lưới 6 tuần tròn: ngày dẫn/đuôi của tháng kề được render mờ (bấm để nhảy
  // sang tháng đó) — Date(y, m, n) tự tràn sang tháng kề với n ngoài 1..days.
  const gridCells = useMemo(() => {
    const first = new Date(viewYear, viewMonth, 1);
    const startOffset = (first.getDay() + 6) % 7; // T2 = 0
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const total = Math.ceil((startOffset + daysInMonth) / 7) * 7;
    const cells: Array<{ key: string; day: number; adjacent: boolean }> = [];
    for (let n = -startOffset; n < total - startOffset; n++) {
      const d = new Date(viewYear, viewMonth, n);
      cells.push({ key: toDayKey(d), day: d.getDate(), adjacent: n < 1 || n > daysInMonth });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const isCurrentMonth = viewYear === today.getFullYear() && viewMonth === today.getMonth();
  const todayCol = (today.getDay() + 6) % 7;

  const monthStats = useMemo(() => {
    const prefix = `${viewYear}-${pad(viewMonth + 1)}`;
    let total = 0;
    let done = 0;
    const days = new Set<string>();
    for (const event of eventState) {
      const key = event.startsAt.slice(0, 10);
      if (!key.startsWith(prefix)) continue;
      total++;
      if (event.done) done++;
      days.add(key);
    }
    return { total, done, days: days.size };
  }, [eventState, viewYear, viewMonth]);

  const dayEvents = useMemo(
    () =>
      (eventsByDay.get(selectedDay) ?? [])
        .slice()
        .sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
    [eventsByDay, selectedDay]
  );

  function shiftMonth(delta: number): void {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  }

  function goToday(): void {
    setViewYear(today.getFullYear());
    setViewMonth(today.getMonth());
    setSelectedDay(todayKey);
  }

  function selectDay(key: string): void {
    setSelectedDay(key);
    setDialogOpen(false);
    const [y, m] = key.split('-').map(Number);
    if (y !== viewYear || m - 1 !== viewMonth) {
      setViewYear(y);
      setViewMonth(m - 1);
    }
  }

  function openForm(): void {
    setDraft({
      kind: 'deadline',
      title: '',
      startsAt: defaultTimeFor(selectedDay),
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

  const selectedDayLabel = useMemo(() => {
    const [y, m, d] = selectedDay.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    return new Intl.DateTimeFormat('vi-VN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(
      date
    );
  }, [selectedDay]);

  const todayShort = `${todayKey.slice(8, 10)}/${todayKey.slice(5, 7)}`;

  return (
    <div className={cn('grid min-h-0 flex-1 gap-4 lg:grid-cols-[minmax(0,1fr)_340px]', className)}>
      {/* Lịch tháng */}
      <section
        className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border border-aura-outline-variant/40 bg-aura-surface-lowest shadow-[0_1px_8px_rgba(11,28,48,0.04)]"
        aria-label="Lịch tháng"
      >
        {/* Toolbar tháng + legend loại sự kiện */}
        <div className="flex shrink-0 flex-col gap-3 border-b border-aura-outline-variant/30 bg-aura-surface-low px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5">
              <div className="flex items-baseline gap-2">
                <h2 className="text-2xl font-bold tracking-tight text-aura-on-surface">Tháng {viewMonth + 1}</h2>
                <span className="text-base font-light text-aura-on-surface-variant">{viewYear}</span>
              </div>
              {isCurrentMonth && (
                <span className="hidden items-center gap-1.5 rounded-full bg-aura-surface-high/60 px-2.5 py-1 text-[11px] font-semibold text-aura-on-surface-variant sm:inline-flex">
                  <span className="size-2 animate-pulse rounded-full bg-aura-secondary" aria-hidden="true" />
                  Tuần {isoWeek(today)} • Quý {Math.floor(viewMonth / 3) + 1}
                </span>
              )}
              <div className="flex items-center rounded-xl border border-aura-outline-variant/40 bg-aura-surface-lowest p-0.5 shadow-sm">
                <button
                  type="button"
                  onClick={() => shiftMonth(-1)}
                  className="grid size-7 place-items-center rounded-lg text-aura-on-surface-variant transition-colors hover:bg-aura-surface-container hover:text-aura-on-surface"
                  aria-label="Tháng trước"
                >
                  <ChevronLeftIcon className="size-4" />
                </button>
                <button
                  type="button"
                  onClick={goToday}
                  className="rounded-lg px-2.5 py-1 text-xs font-medium text-aura-on-surface transition-colors hover:bg-aura-surface-container"
                >
                  Hôm nay
                </button>
                <button
                  type="button"
                  onClick={() => shiftMonth(1)}
                  className="grid size-7 place-items-center rounded-lg text-aura-on-surface-variant transition-colors hover:bg-aura-surface-container hover:text-aura-on-surface"
                  aria-label="Tháng sau"
                >
                  <ChevronRightIcon className="size-4" />
                </button>
              </div>
            </div>
            <Button
              size="sm"
              className="rounded-xl bg-aura-primary text-aura-on-primary shadow-[0_2px_8px_rgba(67,56,202,0.16)] hover:bg-aura-primary-container"
              onClick={openForm}
            >
              <CalendarPlusIcon className="size-3.5" aria-hidden="true" />
              Thêm sự kiện
            </Button>
          </div>
          {/* Legend — chấm ring theo loại + thống kê tháng (data thật) */}
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
            <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-aura-outline">
                Loại sự kiện:
              </span>
              {(Object.keys(EVENT_KIND_LABELS) as EventKind[]).map((kind) => (
                <span
                  key={kind}
                  className="flex items-center gap-1.5 text-[11px] font-medium text-aura-on-surface"
                >
                  <span className={cn('size-2 rounded-full', kindStyle(kind).dot, kindStyle(kind).ring)} aria-hidden="true" />
                  {EVENT_KIND_LABELS[kind]}
                </span>
              ))}
            </div>
            <span className="flex items-center gap-1 text-[11px] font-medium text-aura-on-surface-variant" aria-live="polite">
              <CalendarCheckIcon className="size-3.5 text-aura-secondary" aria-hidden="true" />
              {monthStats.done}/{monthStats.total} đã hoàn tất
            </span>
          </div>
        </div>

        {/* Hàng tiêu đề thứ */}
        <div className="grid shrink-0 grid-cols-7 border-b border-aura-outline-variant/30 bg-aura-surface-low/60">
          {WEEKDAYS_FULL.map((wd, i) => (
            <div
              key={wd}
              className={cn(
                'py-2 text-center text-[11px] font-semibold uppercase tracking-wider',
                isCurrentMonth && i === todayCol
                  ? 'font-bold text-aura-primary'
                  : i === 6
                    ? 'font-medium text-aura-tertiary'
                    : i === 5
                      ? 'text-aura-outline'
                      : 'text-aura-on-surface-variant'
              )}
            >
              <span className="hidden sm:inline">{wd}</span>
              <span className="sm:hidden">{WEEKDAYS_VI[i]}</span>
            </div>
          ))}
        </div>

        {/* Grid ngày giãn hết chiều cao còn lại của khối (fit body) — auto-rows-fr
            chia đều cho mọi hàng tuần, bất kể tháng có 4–6 hàng; gap-px tạo
            hairline liền mạch toàn lưới. Ô ngày = số to giữa + chấm loại sự
            kiện bên dưới. */}
        <div className="grid min-h-0 flex-1 auto-rows-fr grid-cols-7 gap-px bg-aura-outline-variant/25">
          {gridCells.map((cell, i) => {
            const cellEvents = eventsByDay.get(cell.key) ?? [];
            const isToday = cell.key === todayKey;
            const isSelected = selectedDay === cell.key;
            const isWeekend = i % 7 >= 5;
            return (
              <button
                key={cell.key}
                type="button"
                onClick={() => selectDay(cell.key)}
                aria-label={`Ngày ${cell.day} tháng ${viewMonth + 1} năm ${viewYear}${
                  cell.adjacent ? ' (tháng kề)' : ''
                }${isToday ? ', hôm nay' : ''}${cellEvents.length > 0 ? `, ${cellEvents.length} sự kiện` : ''}`}
                aria-pressed={isSelected}
                className={cn(
                  'group flex min-h-14 flex-col items-center justify-center gap-1.5 p-1 transition-colors sm:min-h-20 sm:gap-2 sm:p-2',
                  cell.adjacent
                    ? 'bg-aura-surface/40 opacity-40 hover:opacity-100'
                    : isWeekend
                      ? 'bg-aura-surface/70'
                      : 'bg-aura-surface-lowest',
                  !cell.adjacent && 'hover:bg-aura-surface-low',
                  isSelected && !isToday && 'bg-aura-surface-high/50 ring-1 ring-inset ring-aura-primary/40',
                  isToday && 'bg-aura-primary-fixed/40 ring-2 ring-inset ring-aura-primary'
                )}
              >
                {isToday ? (
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-aura-primary text-lg font-bold tabular-nums text-aura-on-primary sm:size-9 sm:text-xl">
                    {cell.day}
                  </span>
                ) : (
                  <span
                    className={cn(
                      'text-lg font-semibold tabular-nums transition-colors sm:text-2xl',
                      cell.adjacent
                        ? 'text-aura-outline/70'
                        : cell.key < todayKey
                          ? 'text-aura-outline'
                          : 'text-aura-on-surface group-hover:text-aura-primary'
                    )}
                  >
                    {cell.day}
                  </span>
                )}
                {cellEvents.length > 0 && (
                  <span className="flex items-center gap-1" aria-hidden="true">
                    {cellEvents.slice(0, 3).map((event) => (
                      <span
                        key={event.id}
                        className={cn('size-1.5 rounded-full sm:size-2', kindStyle(event.kind).dot)}
                      />
                    ))}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Bottom strip — legend trạng thái + chỉ số tháng (data thật) */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-t border-aura-outline-variant/30 bg-aura-surface-low/50 px-4 py-2 text-[11px] font-medium text-aura-on-surface-variant">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="flex items-center gap-1.5 text-aura-on-surface">
              <span className="size-2 rounded-full bg-aura-error ring-2 ring-aura-error-container/60" aria-hidden="true" />
              Chưa hoàn tất
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-aura-secondary ring-2 ring-aura-secondary-container/70" aria-hidden="true" />
              Đã hoàn tất
            </span>
            <span className="flex items-center gap-1.5">
              <span
                className="size-2.5 rounded-full bg-aura-primary ring-2 ring-aura-primary-fixed/70"
                aria-hidden="true"
              />
              Hôm nay ({todayShort})
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <CalendarCheckIcon className="size-3.5 text-aura-primary" aria-hidden="true" />
              {monthStats.days} ngày có lịch
            </span>
            <span className="size-1 rounded-full bg-aura-outline-variant" aria-hidden="true" />
            <span className="flex items-center gap-1">
              <CheckIcon className="size-3.5 text-aura-secondary" aria-hidden="true" />
              {monthStats.done}/{monthStats.total} mục hoàn thành
            </span>
          </div>
        </div>
      </section>

      {/* Tiến trình ngày — timeline dọc theo giờ */}
      <section
        className="flex min-h-0 min-w-0 flex-col gap-3 rounded-2xl border border-aura-outline-variant/40 bg-aura-surface-lowest p-4 shadow-[0_1px_8px_rgba(11,28,48,0.04)]"
        aria-label="Sự kiện trong ngày"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="min-w-0 text-[13px] font-semibold capitalize text-aura-on-surface">{selectedDayLabel}</h2>
          <span className="shrink-0 rounded-md bg-aura-surface-container px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-aura-on-surface-variant">
            {dayEvents.length}
          </span>
        </div>

        {dayEvents.length === 0 && !dialogOpen && (
          <div className="rounded-lg border border-dashed border-aura-outline-variant/50 bg-aura-surface-low/40 p-4 text-center text-xs text-aura-on-surface-variant">
            Không có sự kiện nào trong ngày.
          </div>
        )}

        <ol className="flex min-h-0 flex-1 flex-col overflow-y-auto pr-1">
          {dayEvents.map((event, idx) => (
            <li key={event.id} className="flex items-stretch gap-2.5">
              <span className="w-10 shrink-0 pt-3 text-right font-mono text-[11px] font-semibold tabular-nums text-aura-on-surface-variant">
                {event.startsAt.slice(11, 16)}
              </span>
              {/* Node trên trục = nút đánh dấu xong; gạch dọc nối các node */}
              <span className="relative flex w-5 shrink-0 flex-col items-center">
                <button
                  type="button"
                  onClick={() => void toggleDone(event)}
                  aria-pressed={event.done}
                  aria-label={event.done ? `Đánh dấu chưa xong: ${event.title}` : `Đánh dấu đã xong: ${event.title}`}
                  className={cn(
                    'z-10 mt-2 grid size-5 shrink-0 place-items-center rounded-full transition-colors',
                    event.done
                      ? 'bg-aura-secondary text-aura-on-secondary hover:opacity-90'
                      : cn(kindStyle(event.kind).dot, kindStyle(event.kind).ring, 'text-transparent hover:text-white/90')
                  )}
                >
                  <CheckIcon className="size-3" />
                </button>
                {idx < dayEvents.length - 1 && (
                  <span className="w-px flex-1 bg-aura-outline-variant/40" aria-hidden="true" />
                )}
              </span>
              <div
                className={cn(
                  'mb-3 min-w-0 flex-1 rounded-xl border border-aura-outline-variant/30 bg-aura-surface-low p-2.5 transition-colors hover:bg-aura-surface-container/70',
                  event.done && 'opacity-60'
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span
                      className={cn(
                        'inline-block rounded-md px-1.5 py-0.5 text-[11px] font-medium',
                        kindStyle(event.kind).chip
                      )}
                    >
                      {isEventKind(event.kind) ? EVENT_KIND_LABELS[event.kind] : event.kind}
                    </span>
                    <p
                      className={cn(
                        'mt-1 text-[13px] font-medium leading-snug text-aura-on-surface',
                        event.done && 'line-through decoration-aura-outline-variant'
                      )}
                    >
                      {event.title}
                    </p>
                    {event.jobTitle && (
                      <p className="mt-0.5 truncate text-xs text-aura-on-surface-variant">
                        Vị trí: {event.jobTitle}
                        {event.jobCompany ? ` — ${event.jobCompany}` : ''}
                      </p>
                    )}
                    {event.notes && (
                      <p className="mt-1 text-xs leading-relaxed text-aura-on-surface-variant">{event.notes}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void removeEvent(event)}
                    aria-label={`Xóa sự kiện ${event.title}`}
                    className="grid size-7 shrink-0 place-items-center rounded-md text-aura-on-surface-variant transition-colors hover:bg-aura-error-container/60 hover:text-aura-on-error-container"
                  >
                    <Trash2Icon className="size-3.5" />
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ol>

        <Button
          variant="outline"
          className="h-9 gap-1.5 rounded-xl border-aura-outline-variant/40 bg-aura-surface-lowest text-aura-on-surface hover:bg-aura-surface-container hover:text-aura-on-surface"
          onClick={openForm}
        >
          <PlusIcon className="size-3.5" />
          Thêm sự kiện vào ngày này
        </Button>
      </section>

      {/* Hint row dưới khối lịch — theo asset */}
      <div className="flex items-center gap-1.5 px-1 text-[11px] text-aura-outline lg:col-start-1">
        <InfoIcon className="size-3.5 shrink-0" aria-hidden="true" />
        Nhấn vào từng ô để xem và thêm sự kiện trong ngày
      </div>

      {/* Dialog thêm sự kiện — asset "Thêm công việc": modal nổi max-w-xl, thanh
          gradient đỉnh, segmented 4 loại theo màu, hàng ngày/giờ trong khung,
          ghi chú tùy chọn; footer meta gắn vị trí động + Hủy/Thêm. */}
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
                Sự kiện hiện trên lưới tháng và timeline của ngày đã chọn.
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
  );
}
