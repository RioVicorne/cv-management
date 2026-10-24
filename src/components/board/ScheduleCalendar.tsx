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

  const gridCells = useMemo(() => {
    const first = new Date(viewYear, viewMonth, 1);
    const startOffset = (first.getDay() + 6) % 7; // T2 = 0
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: Array<{ key: string; day: number } | null> = [];
    for (let i = 0; i < startOffset; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ key: `${viewYear}-${pad(viewMonth + 1)}-${pad(d)}`, day: d });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const dayEvents = eventsByDay.get(selectedDay) ?? [];

  function shiftMonth(delta: number): void {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  }

  function selectDay(key: string): void {
    setSelectedDay(key);
    setFormOpen(false);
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
      <section className="flex min-h-0 min-w-0 flex-col rounded-xl border border-border bg-card p-4 shadow-xs" aria-label="Lịch tháng">
        <div className="mb-3 flex shrink-0 items-center justify-between">
          <h2 className="font-mono text-[13px] font-semibold tabular-nums text-foreground">
            Tháng {viewMonth + 1}, {viewYear}
          </h2>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              className="grid size-8 place-items-center rounded-lg border border-border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              aria-label="Tháng trước"
            >
              <ChevronLeftIcon className="size-4" />
            </button>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              className="grid size-8 place-items-center rounded-lg border border-border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              aria-label="Tháng sau"
            >
              <ChevronRightIcon className="size-4" />
            </button>
          </div>
        </div>
        <div className="grid shrink-0 grid-cols-7 gap-1">
          {WEEKDAYS_VI.map((wd) => (
            <div key={wd} className="py-1 text-center text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              {wd}
            </div>
          ))}
        </div>
        {/* Grid ngày giãn hết chiều cao còn lại của khối (fit body) — auto-rows-fr
            chia đều cho mọi hàng tuần, bất kể tháng có 4–6 hàng. */}
        <div className="grid min-h-0 flex-1 auto-rows-fr grid-cols-7 gap-1">
          {gridCells.map((cell, i) =>
            cell === null ? (
              <div key={`empty-${i}`} aria-hidden="true" />
            ) : (
              <button
                key={cell.key}
                type="button"
                onClick={() => selectDay(cell.key)}
                aria-label={`Ngày ${cell.day} tháng ${viewMonth + 1}, ${viewYear}`}
                aria-pressed={selectedDay === cell.key}
                className={cn(
                  'flex min-h-12 flex-col items-center justify-center gap-1 rounded-lg py-1.5 transition-colors',
                  cell.key === todayKey
                    ? 'bg-primary font-bold text-primary-foreground'
                    : selectedDay === cell.key
                      ? 'bg-secondary font-semibold text-foreground ring-1 ring-primary/50'
                      : 'text-foreground hover:bg-muted/60'
                )}
              >
                <span className={cn('text-[13px] tabular-nums', cell.key !== todayKey && cell.key < todayKey && 'text-muted-foreground/60')}>
                  {cell.day}
                </span>
                <span className="flex h-1.5 items-center gap-0.5" aria-hidden="true">
                  {(eventsByDay.get(cell.key) ?? []).slice(0, 3).map((event) => (
                    <span key={event.id} className={cn('size-1.5 rounded-full', kindStyle(event.kind).dot)} />
                  ))}
                </span>
              </button>
            )
          )}
        </div>
      </section>

      {/* Sự kiện trong ngày */}
      <section className="flex min-h-0 min-w-0 flex-col gap-3 rounded-xl border border-border bg-card p-4 shadow-xs" aria-label="Sự kiện trong ngày">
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

        <ul className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
          {dayEvents
            .slice()
            .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
            .map((event) => (
              <li
                key={event.id}
                className={cn(
                  'flex items-start gap-2.5 rounded-lg border border-border bg-secondary/40 p-3',
                  event.done && 'opacity-60'
                )}
              >
                <button
                  type="button"
                  onClick={() => void toggleDone(event)}
                  aria-pressed={event.done}
                  aria-label={event.done ? `Đánh dấu chưa xong: ${event.title}` : `Đánh dấu đã xong: ${event.title}`}
                  className={cn(
                    'mt-0.5 grid size-5 shrink-0 place-items-center rounded-md border transition-colors',
                    event.done
                      ? 'border-emerald-600 bg-emerald-600 text-white dark:border-emerald-500 dark:bg-emerald-500'
                      : 'border-border bg-card text-transparent hover:border-emerald-600/60'
                  )}
                >
                  <CheckIcon className="size-3.5" />
                </button>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-mono text-[12px] font-semibold tabular-nums text-foreground">
                      {event.startsAt.slice(11, 16)}
                    </span>
                    <span
                      className={cn(
                        'rounded-md px-1.5 py-0.5 text-[11px] font-medium',
                        kindStyle(event.kind).chip
                      )}
                    >
                      {isEventKind(event.kind) ? EVENT_KIND_LABELS[event.kind] : event.kind}
                    </span>
                  </div>
                  <p className={cn('mt-0.5 text-[13px] font-medium leading-snug text-foreground', event.done && 'line-through decoration-border')}>
                    {event.title}
                  </p>
                  {event.jobTitle && (
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      Vị trí: {event.jobTitle}
                      {event.jobCompany ? ` — ${event.jobCompany}` : ''}
                    </p>
                  )}
                  {event.notes && <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{event.notes}</p>}
                </div>
                <button
                  type="button"
                  onClick={() => void removeEvent(event)}
                  aria-label={`Xóa sự kiện ${event.title}`}
                  className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-400/10 dark:hover:text-red-300"
                >
                  <Trash2Icon className="size-3.5" />
                </button>
              </li>
            ))}
        </ul>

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
