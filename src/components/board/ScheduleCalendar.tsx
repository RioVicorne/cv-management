import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  BriefcaseIcon,
  CalendarDaysIcon,
  CalendarIcon,
  CalendarPlusIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  Loader2Icon,
  PlusIcon,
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

// Khối Lịch (ADR-080/084): month view gọn + panel agenda bên phải. Ô lưới cao
// CỐ ĐỊNH (không kéo giãn theo viewport như bản cũ), chip sự kiện trong ô; panel
// phải liệt kê chi tiết ngày đang chọn (giờ, loại, vị trí gắn, ghi chú) — thay
// vì nhồi mọi thứ vào ô to. Thêm sự kiện qua dialog nổi, optimistic + hoàn nguyên
// khi lỗi. Token folio-* đồng bộ với trang Tiến độ.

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
const WEEKDAYS_FULL_VI = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];

/** Màu theo loại sự kiện: chấm, tint chip, nền pill đặc, viền trái card agenda. */
const KIND_STYLE: Record<string, { dot: string; tint: string; solid: string; edge: string }> = {
  deadline: {
    dot: 'bg-red-500',
    tint: 'bg-red-500/10 text-red-700 dark:text-red-300',
    solid: 'bg-red-600 text-white shadow-sm',
    edge: 'border-l-red-500',
  },
  interview: {
    dot: 'bg-primary',
    tint: 'bg-primary/10 text-primary',
    solid: 'bg-primary text-primary-foreground shadow-sm',
    edge: 'border-l-primary',
  },
  followup: {
    dot: 'bg-amber-500',
    tint: 'bg-amber-500/10 text-amber-800 dark:text-amber-300',
    solid: 'bg-amber-500 text-white shadow-sm',
    edge: 'border-l-amber-500',
  },
  reminder: {
    dot: 'bg-slate-400',
    tint: 'bg-muted text-muted-foreground',
    solid: 'bg-slate-600 text-white shadow-sm',
    edge: 'border-l-slate-400',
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
  const [monthOffset, setMonthOffset] = useState(0);
  const [selectedDay, setSelectedDay] = useState(todayKey);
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

  // Agenda ngày đang chọn — sắp theo giờ.
  const dayEvents = useMemo(
    () => (filteredByDay.get(selectedDay) ?? []).slice().sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
    [filteredByDay, selectedDay]
  );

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
            <h1 className="text-[22px] font-bold leading-8 tracking-[-0.015em] text-foreground">
              Lịch ứng tuyển
            </h1>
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

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        {/* MAIN: month view ô cao cố định + chip sự kiện */}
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
              <Button
                variant="outline"
                size="sm"
                onClick={goToday}
                disabled={isCurrentMonth && selectedDay === todayKey}
              >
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
                  onClick={() => selectDay(cell.key)}
                  aria-pressed={isSelected}
                  aria-current={isToday ? 'date' : undefined}
                  aria-label={`Ngày ${cell.day} tháng ${month.month + 1} năm ${month.year}${
                    cell.adjacent ? ' (tháng kề)' : ''
                  }${isToday ? ', hôm nay' : ''}${cellEvents.length > 0 ? `, ${cellEvents.length} sự kiện` : ''}`}
                  className={cn(
                    'flex h-[72px] flex-col items-stretch gap-1 p-1.5 text-left transition-colors sm:h-[96px] sm:p-2',
                    cell.adjacent
                      ? 'bg-muted/15'
                      : isWeekend
                        ? 'bg-muted/30'
                        : 'bg-card',
                    !cell.adjacent && !isSelected && !isToday && 'hover:bg-muted/50',
                    isToday && !isSelected && 'bg-primary/5',
                    isSelected && 'bg-primary/10 ring-2 ring-inset ring-primary/50'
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

        {/* AGENDA: chi tiết ngày đang chọn — thay cho việc nhồi vào ô lịch to */}
        <aside
          className="folio-panel flex flex-col overflow-hidden xl:sticky xl:top-20"
          aria-label="Sự kiện trong ngày đã chọn"
        >
          <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                Sự kiện trong ngày
              </p>
              <h2 className="mt-0.5 truncate text-[15px] font-bold text-foreground">{selectedLabel}</h2>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
                {dayEvents.length}
              </span>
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

          <div className="flex flex-1 flex-col gap-2 p-3">
            {dayEvents.length === 0 ? (
              <div className="flex flex-col items-center gap-1 px-4 py-10 text-center">
                <span className="grid size-10 place-items-center rounded-full bg-muted text-muted-foreground">
                  <CalendarIcon className="size-5" aria-hidden="true" />
                </span>
                <p className="mt-1 text-sm font-semibold text-foreground">Trống ngày này</p>
                <p className="text-xs text-muted-foreground">
                  Chưa có hạn nộp, phỏng vấn hay nhắc theo dõi nào.
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-2"
                  onClick={() => openFormAt(`${selectedDay}T09:00`)}
                >
                  <PlusIcon className="size-3.5" aria-hidden="true" />
                  Thêm sự kiện
                </Button>
              </div>
            ) : (
              dayEvents.map((event) => (
                <article
                  key={event.id}
                  className={cn(
                    'rounded-lg border border-border border-l-[3px] bg-card p-3',
                    kindStyle(event.kind).edge
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
                      <ClockIcon className="size-3.5 shrink-0" aria-hidden="true" />
                      {event.startsAt.slice(11, 16)}
                    </span>
                    <span
                      className={cn(
                        'shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold',
                        kindStyle(event.kind).tint
                      )}
                    >
                      {kindLabel(event.kind)}
                    </span>
                  </div>
                  <h3
                    className={cn(
                      'mt-1.5 text-[13px] font-semibold leading-snug text-foreground',
                      event.done && 'opacity-55 line-through'
                    )}
                  >
                    {event.title}
                  </h3>
                  {event.jobTitle && (
                    <p className="mt-1 flex items-center gap-1 text-[11px] text-muted-foreground">
                      <BriefcaseIcon className="size-3 shrink-0" aria-hidden="true" />
                      <span className="truncate">
                        {event.jobTitle}
                        {event.jobCompany ? ` · ${event.jobCompany}` : ''}
                      </span>
                    </p>
                  )}
                  {event.notes && (
                    <p className="mt-1.5 whitespace-pre-line text-[11px] leading-relaxed text-muted-foreground">
                      {event.notes}
                    </p>
                  )}
                  {event.applicationId && (
                    <a
                      href={`/dashboard/board/${event.applicationId}`}
                      className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-primary transition-colors hover:text-primary/80"
                    >
                      Xem lộ trình ứng tuyển
                      <ChevronRightIcon className="size-3" aria-hidden="true" />
                    </a>
                  )}
                </article>
              ))
            )}
          </div>
        </aside>
      </div>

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
                Sự kiện hiện trên lịch của ngày {selectedLabel}.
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
    </div>
  );
}
