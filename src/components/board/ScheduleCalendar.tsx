import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  CalendarPlusIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  Loader2Icon,
  PlusIcon,
  Trash2Icon,
  XIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EVENT_KIND_LABELS, type EventKind } from '@/lib/schemas/application';
import { cn } from '@/lib/utils';

// Khối Lịch (ADR-080): lịch tháng hành trình ứng tuyển. Sự kiện (hạn nộp /
// phỏng vấn / nhắc theo dõi / lưu ý) gắn vị trí trên bảng hoặc tự do; thêm /
// đánh dấu xong / xóa trực tiếp, optimistic + hoàn nguyên khi lỗi.
// Bố cục theo asset "Aura Calendar": toolbar tháng + legend loại sự kiện,
// grid full-bleed hairline (ô 3 tầng, ô hôm nay nổi ring), panel ngày dạng
// timeline dọc bên phải. Mọi số liệu thống kê tính từ data thật của tháng.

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

/** Màu theo loại sự kiện — chấm trên ô ngày + chip trong panel. */
const KIND_STYLE: Record<string, { dot: string; chip: string }> = {
  deadline: {
    dot: 'bg-red-500 dark:bg-red-400',
    chip: 'bg-red-100 text-red-800 dark:bg-red-400/15 dark:text-red-300',
  },
  interview: {
    dot: 'bg-primary',
    chip: 'bg-primary/10 text-primary',
  },
  followup: {
    dot: 'bg-amber-500 dark:bg-amber-400',
    chip: 'bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300',
  },
  reminder: {
    dot: 'bg-slate-400 dark:bg-slate-500',
    chip: 'bg-muted text-muted-foreground',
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
  const [formOpen, setFormOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<{ kind: EventKind; title: string; startsAt: string; applicationId: string }>({
    kind: 'deadline',
    title: '',
    startsAt: `${todayKey}T09:00`,
    applicationId: '',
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
    setFormOpen(false);
    const [y, m] = key.split('-').map(Number);
    if (y !== viewYear || m - 1 !== viewMonth) {
      setViewYear(y);
      setViewMonth(m - 1);
    }
  }

  function openForm(): void {
    setDraft({ kind: 'deadline', title: '', startsAt: defaultTimeFor(selectedDay), applicationId: '' });
    setFormOpen(true);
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
          notes: null,
          done: false,
          jobTitle: linked ? linked.label.split(' — ')[0] : null,
          jobCompany: null,
        },
      ]);
      toast.success('Đã thêm sự kiện vào lịch.');
      setFormOpen(false);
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

  return (
    <div className={cn('grid min-h-0 flex-1 gap-4 lg:grid-cols-[minmax(0,1fr)_340px]', className)}>
      {/* Lịch tháng */}
      <section
        className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-card shadow-xs"
        aria-label="Lịch tháng"
      >
        {/* Toolbar tháng + legend loại sự kiện */}
        <div className="flex shrink-0 flex-col gap-3 border-b border-border bg-muted/30 px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5">
              <div className="flex items-baseline gap-1.5">
                <h2 className="text-xl font-bold tracking-tight text-foreground">Tháng {viewMonth + 1}</h2>
                <span className="text-sm font-light text-muted-foreground">{viewYear}</span>
              </div>
              {isCurrentMonth && (
                <span className="hidden items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-[11px] font-semibold text-muted-foreground sm:inline-flex">
                  <span
                    className="size-1.5 animate-pulse rounded-full bg-emerald-600 dark:bg-emerald-400"
                    aria-hidden="true"
                  />
                  Tuần {isoWeek(today)} • Quý {Math.floor(viewMonth / 3) + 1}
                </span>
              )}
              <div className="flex items-center rounded-lg border border-border bg-card p-0.5">
                <button
                  type="button"
                  onClick={() => shiftMonth(-1)}
                  className="grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  aria-label="Tháng trước"
                >
                  <ChevronLeftIcon className="size-4" />
                </button>
                <button
                  type="button"
                  onClick={goToday}
                  className="rounded-md px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                >
                  Hôm nay
                </button>
                <button
                  type="button"
                  onClick={() => shiftMonth(1)}
                  className="grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  aria-label="Tháng sau"
                >
                  <ChevronRightIcon className="size-4" />
                </button>
              </div>
            </div>
            <Button size="sm" className="h-8 gap-1.5" onClick={openForm}>
              <CalendarPlusIcon className="size-3.5" aria-hidden="true" />
              Thêm sự kiện
            </Button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">
                Loại sự kiện:
              </span>
              {(Object.keys(EVENT_KIND_LABELS) as EventKind[]).map((kind) => (
                <span key={kind} className="flex items-center gap-1.5 text-[11px] font-medium text-foreground">
                  <span className={cn('size-2 rounded-full', kindStyle(kind).dot)} aria-hidden="true" />
                  {EVENT_KIND_LABELS[kind]}
                </span>
              ))}
            </div>
            <span className="text-[11px] font-medium text-muted-foreground" aria-live="polite">
              {monthStats.days} ngày có lịch • {monthStats.done}/{monthStats.total} đã hoàn tất
            </span>
          </div>
        </div>

        {/* Hàng tiêu đề thứ */}
        <div className="grid shrink-0 grid-cols-7 border-b border-border bg-muted/40">
          {WEEKDAYS_FULL.map((wd, i) => (
            <div
              key={wd}
              className={cn(
                'py-2 text-center text-[11px] font-semibold uppercase tracking-wider',
                isCurrentMonth && i === todayCol
                  ? 'text-primary'
                  : i >= 5
                    ? 'text-muted-foreground/70'
                    : 'text-muted-foreground'
              )}
            >
              <span className="hidden sm:inline">{wd}</span>
              <span className="sm:hidden">{WEEKDAYS_VI[i]}</span>
            </div>
          ))}
        </div>

        {/* Grid ngày giãn hết chiều cao còn lại của khối (fit body) — auto-rows-fr
            chia đều cho mọi hàng tuần, bất kể tháng có 4–6 hàng; gap-px tạo
            hairline liền mạch toàn lưới. */}
        <div className="grid min-h-0 flex-1 auto-rows-fr grid-cols-7 gap-px bg-border/60">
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
                  'group flex min-h-16 flex-col justify-between gap-1 p-1.5 text-left transition-colors sm:min-h-24 sm:p-2',
                  cell.adjacent
                    ? 'bg-muted/10 opacity-50 hover:opacity-100'
                    : isWeekend
                      ? 'bg-muted/20'
                      : 'bg-card',
                  !cell.adjacent && 'hover:bg-muted/50',
                  isSelected && !isToday && 'bg-muted/70 ring-1 ring-inset ring-primary/40',
                  isToday && 'bg-primary/5 ring-2 ring-inset ring-primary'
                )}
              >
                {/* Tầng đầu: số ngày + chấm mini góc phải */}
                <span className="flex items-start justify-between gap-1">
                  {isToday ? (
                    <span className="grid size-6 shrink-0 place-items-center rounded-md bg-primary text-xs font-bold tabular-nums text-primary-foreground">
                      {cell.day}
                    </span>
                  ) : (
                    <span
                      className={cn(
                        'text-[13px] font-semibold tabular-nums transition-colors',
                        cell.adjacent
                          ? 'text-muted-foreground/70'
                          : cell.key < todayKey
                            ? 'text-muted-foreground/60'
                            : 'text-foreground group-hover:text-primary'
                      )}
                    >
                      {cell.day}
                    </span>
                  )}
                  {isToday ? (
                    <span className="text-[9px] font-bold uppercase tracking-wider text-primary">Hôm nay</span>
                  ) : (
                    cellEvents.length > 0 && (
                      <span className="flex items-center gap-0.5 pt-1" aria-hidden="true">
                        {cellEvents.slice(0, 3).map((event) => (
                          <span key={event.id} className={cn('size-1.5 rounded-full', kindStyle(event.kind).dot)} />
                        ))}
                      </span>
                    )
                  )}
                </span>
                {/* Tầng giữa (desktop): chấm to + nhãn số sự kiện khi hover */}
                <span className="hidden flex-col items-center gap-1 sm:flex" aria-hidden="true">
                  {cellEvents.length > 0 ? (
                    <>
                      <span className="flex items-center gap-1.5">
                        {cellEvents.slice(0, 3).map((event) => (
                          <span key={event.id} className={cn('size-2 rounded-full', kindStyle(event.kind).dot)} />
                        ))}
                      </span>
                      <span className="text-[10px] font-medium text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100">
                        {cellEvents.length === 1 ? '1 sự kiện' : `${cellEvents.length} sự kiện`}
                      </span>
                    </>
                  ) : (
                    <span className="text-[10px] italic text-muted-foreground/50">Trống</span>
                  )}
                </span>
                {/* Tầng chân (desktop): nhãn thứ trong ô */}
                <span
                  className="hidden text-center text-[10px] font-medium text-muted-foreground/70 sm:block"
                  aria-hidden="true"
                >
                  {WEEKDAYS_VI[i % 7]}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Tiến trình ngày — timeline dọc theo giờ */}
      <section
        className="flex min-h-0 min-w-0 flex-col gap-3 rounded-xl border border-border bg-card p-4 shadow-xs"
        aria-label="Sự kiện trong ngày"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="min-w-0 text-[13px] font-semibold capitalize text-foreground">{selectedDayLabel}</h2>
          <span className="shrink-0 rounded-md bg-secondary px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
            {dayEvents.length}
          </span>
        </div>

        {dayEvents.length === 0 && !formOpen && (
          <div className="rounded-lg border border-dashed border-border/70 p-4 text-center text-xs text-muted-foreground">
            Không có sự kiện nào trong ngày.
          </div>
        )}

        <ol className="flex min-h-0 flex-1 flex-col overflow-y-auto pr-1">
          {dayEvents.map((event, idx) => (
            <li key={event.id} className="flex items-stretch gap-2.5">
              <span className="w-10 shrink-0 pt-3 text-right font-mono text-[11px] font-semibold tabular-nums text-muted-foreground">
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
                      ? 'bg-emerald-600 text-white hover:bg-emerald-700 dark:bg-emerald-500 dark:hover:bg-emerald-400'
                      : cn(kindStyle(event.kind).dot, 'text-transparent ring-2 ring-card hover:text-white/90')
                  )}
                >
                  <CheckIcon className="size-3" />
                </button>
                {idx < dayEvents.length - 1 && (
                  <span className="w-px flex-1 bg-border" aria-hidden="true" />
                )}
              </span>
              <div
                className={cn(
                  'mb-3 min-w-0 flex-1 rounded-lg border border-border bg-secondary/40 p-2.5',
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
                        'mt-1 text-[13px] font-medium leading-snug text-foreground',
                        event.done && 'line-through decoration-border'
                      )}
                    >
                      {event.title}
                    </p>
                    {event.jobTitle && (
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        Vị trí: {event.jobTitle}
                        {event.jobCompany ? ` — ${event.jobCompany}` : ''}
                      </p>
                    )}
                    {event.notes && (
                      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{event.notes}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void removeEvent(event)}
                    aria-label={`Xóa sự kiện ${event.title}`}
                    className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-400/10 dark:hover:text-red-300"
                  >
                    <Trash2Icon className="size-3.5" />
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ol>

        {/* Form thêm sự kiện — các ô full-width: input datetime-local có bề rộng
            intrinsic ~237px và select lấy min-content theo option dài nhất, để
            auto sẽ tràn panel 340px (sm:w-auto của .select-native phải bị ép lại
            bằng sm:w-full — media query thắng utility thường). */}
        {formOpen ? (
          <div className="flex flex-col gap-2.5 rounded-lg border border-border bg-secondary/40 p-3">
            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor="cal-event-kind" className="text-[12px] font-medium text-foreground">
                Loại
              </label>
              <select
                id="cal-event-kind"
                value={draft.kind}
                onChange={(e) => setDraft((d) => ({ ...d, kind: e.target.value as EventKind }))}
                className="select-native h-9 w-full rounded-lg sm:w-full"
              >
                {(Object.keys(EVENT_KIND_LABELS) as EventKind[]).map((kind) => (
                  <option key={kind} value={kind}>
                    {EVENT_KIND_LABELS[kind]}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor="cal-event-at" className="text-[12px] font-medium text-foreground">
                Thời gian
              </label>
              <input
                id="cal-event-at"
                type="datetime-local"
                value={draft.startsAt}
                onChange={(e) => setDraft((d) => ({ ...d, startsAt: e.target.value }))}
                className="h-9 w-full min-w-0 rounded-lg border border-input bg-card px-2.5 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="cal-event-title" className="text-[12px] font-medium text-foreground">
                Tiêu đề
              </label>
              <input
                id="cal-event-title"
                value={draft.title}
                onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
                maxLength={120}
                placeholder="Ví dụ: Phỏng vấn kỹ thuật vòng 1"
                className="h-9 w-full min-w-0 rounded-lg border border-input bg-card px-2.5 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25"
              />
            </div>
            {applications.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="cal-event-app" className="text-[12px] font-medium text-foreground">
                  Gắn vị trí đang theo dõi
                </label>
                <select
                  id="cal-event-app"
                  value={draft.applicationId}
                  onChange={(e) => setDraft((d) => ({ ...d, applicationId: e.target.value }))}
                  className="select-native h-9 w-full rounded-lg sm:w-full"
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
            <div className="flex items-center gap-2">
              <Button size="sm" className="h-8 flex-1" onClick={() => void addEvent()} disabled={saving || !draft.title.trim() || !draft.startsAt}>
                {saving ? <Loader2Icon className="size-3.5 animate-spin" /> : <CalendarPlusIcon className="size-3.5" />}
                Thêm sự kiện
              </Button>
              <Button size="sm" variant="ghost" className="h-8" onClick={() => setFormOpen(false)}>
                <XIcon className="size-3.5" />
                Hủy
              </Button>
            </div>
          </div>
        ) : (
          <Button variant="outline" className="h-9 gap-1.5" onClick={openForm}>
            <PlusIcon className="size-3.5" />
            Thêm sự kiện vào ngày này
          </Button>
        )}
      </section>
    </div>
  );
}
