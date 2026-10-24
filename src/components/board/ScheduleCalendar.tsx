import { Fragment, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  CalendarCheckIcon,
  CalendarClockIcon,
  CalendarDaysIcon,
  CalendarIcon,
  CalendarPlusIcon,
  CheckIcon,
  ClockIcon,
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

// Khối Lịch (ADR-080/081): "Dòng sự kiện" — agenda flow thay month grid.
// Timeline dọc theo NGÀY: khối ngày to bên trái (số cỡ lớn + tháng + badge độ
// gần), thẻ sự kiện chạy trên trục dọc bên phải; stats row + pill lọc loại +
// segmented Sắp tới / Đã qua. Sự kiện gắn vị trí trên bảng hoặc tự do; thêm
// qua dialog nổi, đánh dấu xong / xóa trực tiếp, optimistic + hoàn nguyên
// khi lỗi. Bảng màu aura-* (asset Material 3, global.css); số liệu thật.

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
  const [mode, setMode] = useState<'upcoming' | 'past'>('upcoming');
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

  // Danh sách ngày hiển thị: Sắp tới tăng dần từ hôm nay, Đã qua giảm dần.
  const visibleDays = useMemo(() => {
    const keys = [...filteredByDay.keys()].filter((k) => (mode === 'upcoming' ? k >= todayKey : k < todayKey));
    keys.sort(mode === 'upcoming' ? (a, b) => a.localeCompare(b) : (a, b) => b.localeCompare(a));
    return keys;
  }, [filteredByDay, mode, todayKey]);

  // Chỉ số tổng quan (không áp filter) — 4 số thật cho stats row.
  const stats = useMemo(() => {
    let upcoming = 0;
    let thisWeek = 0;
    let done = 0;
    let deadlineNext: string | null = null;
    const weekAheadKey = toDayKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 6));
    for (const event of eventState) {
      if (event.done) done++;
      const key = event.startsAt.slice(0, 10);
      if (!event.done && key >= todayKey) {
        upcoming++;
        if (key <= weekAheadKey) thisWeek++;
        if (event.kind === 'deadline' && key >= todayKey && (!deadlineNext || key < deadlineNext)) {
          deadlineNext = key;
        }
      }
    }
    return { upcoming, thisWeek, done, total: eventState.length, deadlineNext };
  }, [eventState, today]);

  function daysFromToday(key: string): number {
    const [y, m, d] = key.split('-').map(Number);
    const a = new Date(y, m - 1, d).getTime();
    const b = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
    return Math.round((a - b) / 86400000);
  }

  function toggleKind(kind: string): void {
    setKindFilter((prev) => ({ ...prev, [kind]: prev[kind] === false }));
  }

  function openForm(): void {
    setDraft({
      kind: 'deadline',
      title: '',
      startsAt: `${todayKey}T09:00`,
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

  return (
    <div className={cn('flex min-h-0 flex-1 flex-col gap-4', className)}>
      {/* Header: tiêu đề + segmented Sắp tới/Đã qua + nút thêm */}
      <section className="flex flex-wrap items-center justify-between gap-3" aria-label="Điều khiển lịch trình">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-aura-outline">Lịch ứng tuyển</p>
          <h2 className="text-[22px] font-bold tracking-tight text-aura-on-surface">Dòng sự kiện</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-xl bg-aura-surface-container/70 p-0.5" role="tablist" aria-label="Khoảng thời gian">
            {(
              [
                { id: 'upcoming', label: 'Sắp tới' },
                { id: 'past', label: 'Đã qua' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={mode === tab.id}
                onClick={() => setMode(tab.id)}
                className={cn(
                  'rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors',
                  mode === tab.id
                    ? 'bg-aura-surface-lowest text-aura-on-surface shadow-sm'
                    : 'text-aura-on-surface-variant hover:text-aura-on-surface'
                )}
              >
                {tab.label}
              </button>
            ))}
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
      </section>

      {/* Stats row — 4 số thật */}
      <section className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Tổng quan lịch trình">
        <div className="rounded-xl bg-aura-surface-low px-3 py-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-aura-on-surface-variant">Sắp tới</span>
            <CalendarClockIcon className="size-4 text-aura-primary" aria-hidden="true" />
          </div>
          <p className="mt-0.5 text-xl font-bold tabular-nums text-aura-on-surface">{stats.upcoming}</p>
        </div>
        <div className="rounded-xl bg-aura-surface-low px-3 py-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-aura-on-surface-variant">Trong 7 ngày</span>
            <CalendarCheckIcon className="size-4 text-aura-secondary" aria-hidden="true" />
          </div>
          <p className="mt-0.5 text-xl font-bold tabular-nums text-aura-on-surface">{stats.thisWeek}</p>
        </div>
        <div className="rounded-xl bg-aura-surface-low px-3 py-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-aura-on-surface-variant">Hạn nộp gần nhất</span>
            <CalendarDaysIcon className="size-4 text-aura-error" aria-hidden="true" />
          </div>
          <p className="mt-0.5 text-xl font-bold tabular-nums text-aura-on-surface">
            {stats.deadlineNext ? `${stats.deadlineNext.slice(8, 10)}/${stats.deadlineNext.slice(5, 7)}` : '—'}
          </p>
        </div>
        <div className="rounded-xl bg-aura-surface-low px-3 py-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-aura-on-surface-variant">Hoàn tất</span>
            <CheckIcon className="size-4 text-aura-secondary" aria-hidden="true" />
          </div>
          <p className="mt-0.5 text-xl font-bold tabular-nums text-aura-on-surface">
            {stats.done}
            <span className="text-sm font-medium text-aura-on-surface-variant">/{stats.total}</span>
          </p>
        </div>
      </section>

      {/* Pill lọc loại sự kiện */}
      <section className="flex flex-wrap items-center gap-1.5" aria-label="Lọc theo loại sự kiện">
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
      </section>

      {/* Dòng sự kiện — timeline dọc theo ngày */}
      <section className="flex min-h-0 flex-1 flex-col gap-5" aria-label="Danh sách sự kiện theo ngày">
        {visibleDays.length === 0 && (
          <div className="rounded-xl border border-dashed border-aura-outline-variant/50 bg-aura-surface-low/40 p-6 text-center">
            <p className="text-sm font-medium text-aura-on-surface">
              {mode === 'upcoming' ? 'Không có sự kiện nào sắp tới.' : 'Không có sự kiện nào đã qua.'}
            </p>
            {mode === 'upcoming' && (
              <Button variant="ghost" className="mt-2 h-8 gap-1.5 text-aura-primary" onClick={openForm}>
                <PlusIcon className="size-3.5" />
                Thêm sự kiện đầu tiên
              </Button>
            )}
          </div>
        )}

        {visibleDays.map((dayKey, di) => {
          const dayEvents = (filteredByDay.get(dayKey) ?? []).slice().sort((a, b) => a.startsAt.localeCompare(b.startsAt));
          const [y, m, d] = dayKey.split('-').map(Number);
          const date = new Date(y, m - 1, d);
          const weekday = WEEKDAYS_VI[(date.getDay() + 6) % 7];
          const diff = daysFromToday(dayKey);
          const prevKey = di > 0 ? visibleDays[di - 1] : null;
          const showMonthDivider = !prevKey || prevKey.slice(0, 7) !== dayKey.slice(0, 7);
          return (
            <Fragment key={dayKey}>
              {showMonthDivider && (
                <div className="flex items-center gap-3 pt-1 first:pt-0">
                  <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-aura-primary">
                    Tháng {m} — {y}
                  </span>
                  <span className="h-px flex-1 bg-aura-outline-variant/40" aria-hidden="true" />
                </div>
              )}
              <div className="grid grid-cols-[auto_1fr] gap-x-3 sm:gap-x-5">
                {/* Khối ngày */}
                <div className="flex w-16 shrink-0 flex-col items-center gap-1 sm:w-20">
                  <span
                    className={cn(
                      'text-3xl font-bold leading-none tabular-nums sm:text-4xl',
                      diff < 0 ? 'text-aura-outline' : 'text-aura-on-surface'
                    )}
                  >
                    {d}
                  </span>
                  <span className="text-[11px] font-medium text-aura-on-surface-variant">
                    Th{m} · {weekday}
                  </span>
                  {diff === 0 ? (
                    <span className="rounded-full bg-aura-primary px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-aura-on-primary">
                      Hôm nay
                    </span>
                  ) : diff === 1 ? (
                    <span className="rounded-full bg-aura-secondary px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-aura-on-secondary">
                      Ngày mai
                    </span>
                  ) : diff > 1 && diff <= 7 ? (
                    <span className="rounded-full bg-aura-surface-high px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-aura-on-surface-variant">
                      Sau {diff} ngày
                    </span>
                  ) : diff < 0 ? (
                    <span className="text-[9px] font-semibold uppercase tracking-wider text-aura-outline">Đã qua</span>
                  ) : null}
                </div>

                {/* Thẻ sự kiện trên trục dọc */}
                <ol className="flex flex-col">
                  {dayEvents.map((event, idx) => (
                    <li key={event.id} className="flex items-stretch gap-3">
                      <span className="relative flex w-5 shrink-0 flex-col items-center">
                        <button
                          type="button"
                          onClick={() => void toggleDone(event)}
                          aria-pressed={event.done}
                          aria-label={event.done ? `Đánh dấu chưa xong: ${event.title}` : `Đánh dấu đã xong: ${event.title}`}
                          className={cn(
                            'z-10 grid size-5 shrink-0 place-items-center rounded-full transition-colors',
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
                          'min-w-0 flex-1 rounded-xl border border-aura-outline-variant/40 bg-aura-surface-lowest p-3 shadow-[0_1px_8px_rgba(11,28,48,0.04)] transition-colors hover:border-aura-primary/40',
                          idx < dayEvents.length - 1 && 'mb-2.5',
                          event.done && 'opacity-60'
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                            <span
                              className={cn(
                                'rounded-md px-1.5 py-0.5 text-[11px] font-medium',
                                kindStyle(event.kind).chip
                              )}
                            >
                              {isEventKind(event.kind) ? EVENT_KIND_LABELS[event.kind] : event.kind}
                            </span>
                            <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold tabular-nums text-aura-on-surface-variant">
                              <ClockIcon className="size-3" aria-hidden="true" />
                              {event.startsAt.slice(11, 16)}
                            </span>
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
                        <p
                          className={cn(
                            'mt-1.5 text-sm font-medium leading-snug text-aura-on-surface',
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
                    </li>
                  ))}
                </ol>
              </div>
            </Fragment>
          );
        })}
      </section>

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
                Sự kiện hiện trên dòng thời gian theo ngày đã chọn.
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
