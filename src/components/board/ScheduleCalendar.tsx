import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  CalendarIcon,
  CalendarPlusIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  Loader2Icon,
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

// Khối Lịch (ADR-080/084): MONTH calendar làm main section — month view chuẩn
// (Apple/Google Calendar): kere hairline, số ngày góc ô, chip sự kiện trong ô
// (chấm màu + tiêu đề), hôm nay badge tròn đặc, ngày tháng kề mờ (bấm nhảy
// tháng). Sự kiện gắn vị trí trên bảng hoặc tự do; thêm qua dialog nổi,
// optimistic + hoàn nguyên khi lỗi. Bảng màu aura-* (M3).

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

/** Màu theo loại sự kiện theo palette asset — chấm (+ring), nền nút chọn, tint chip trong ô. */
const KIND_STYLE: Record<string, { dot: string; ring: string; solid: string; tint: string }> = {
  deadline: {
    dot: 'bg-aura-error',
    ring: 'ring-2 ring-aura-error-container/60',
    solid: 'bg-aura-error text-aura-on-error shadow-sm',
    tint: 'bg-aura-error-container/50',
  },
  interview: {
    dot: 'bg-aura-primary',
    ring: 'ring-2 ring-aura-primary-fixed/70',
    solid: 'bg-aura-primary text-aura-on-primary shadow-sm',
    tint: 'bg-aura-primary-fixed/60',
  },
  followup: {
    dot: 'bg-aura-secondary',
    ring: 'ring-2 ring-aura-secondary-container/70',
    solid: 'bg-aura-secondary text-aura-on-secondary shadow-sm',
    tint: 'bg-aura-secondary-container/40',
  },
  reminder: {
    dot: 'bg-aura-outline',
    ring: 'ring-2 ring-aura-surface-highest',
    solid: 'bg-aura-outline text-white shadow-sm',
    tint: 'bg-aura-surface-high/50',
  },
};

function kindStyle(kind: string) {
  return KIND_STYLE[kind] ?? KIND_STYLE.reminder;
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

  // Tháng đang xem + lưới 6 tuần tròn (ngày tháng kề hiện mờ, bấm để nhảy).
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
      toast.success('Đã thêm sự kiện vào lịch.');
      setDialogOpen(false);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className={cn('flex min-h-0 flex-1 flex-col gap-3', className)}>
      {/* Toolbar: tiêu đề + nút thêm */}
      <section className="flex flex-wrap items-center justify-between gap-3" aria-label="Điều khiển lịch">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-aura-outline">Ứng tuyển</p>
          <h2 className="text-[22px] font-bold tracking-tight text-aura-on-surface">Lịch ứng tuyển</h2>
        </div>
        <Button
          size="sm"
          className="rounded-xl bg-aura-primary text-aura-on-primary shadow-[0_2px_8px_rgba(67,56,202,0.16)] hover:bg-aura-primary-container"
          onClick={() => openFormAt(`${selectedDay}T09:00`)}
        >
          <CalendarPlusIcon className="size-3.5" aria-hidden="true" />
          Thêm sự kiện
        </Button>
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

      {/* MAIN: month view chuẩn (Apple/Google Calendar) — kere hairline giữa
          các ô, số ngày góc trên trái, CHIP SỰ KIỆN nằm ngay trong ô (chấm màu
          + tiêu đề, tối đa 2 + "+N"), hôm nay badge tròn đặc, ngày tháng kề
          hiện mờ và bấm nhảy tháng; grid giãn full chiều cao (auto-rows-fr). */}
      <section
        className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-aura-outline-variant/40 bg-aura-surface-lowest shadow-[0_1px_8px_rgba(11,28,48,0.04)]"
        aria-label="Lịch tháng"
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-aura-outline-variant/30 bg-aura-surface-low px-4 py-3 sm:px-5">
          <div className="flex items-baseline gap-1.5">
            <h3 className="text-xl font-bold tracking-tight text-aura-on-surface">Tháng {month.month + 1}</h3>
            <span className="text-sm font-light text-aura-on-surface-variant">{month.year}</span>
          </div>
          <div className="flex items-center rounded-xl border border-aura-outline-variant/40 bg-aura-surface-lowest p-0.5 shadow-sm">
            <button
              type="button"
              onClick={goToday}
              className={cn(
                'rounded-lg px-2.5 py-1 text-xs font-medium transition-colors hover:bg-aura-surface-container',
                isCurrentMonth ? 'text-aura-outline' : 'text-aura-on-surface'
              )}
            >
              Hôm nay
            </button>
            <button
              type="button"
              onClick={() => setMonthOffset((m) => m - 1)}
              className="grid size-7 place-items-center rounded-lg text-aura-on-surface-variant transition-colors hover:bg-aura-surface-container hover:text-aura-on-surface"
              aria-label="Tháng trước"
            >
              <ChevronLeftIcon className="size-4" />
            </button>
            <button
              type="button"
              onClick={() => setMonthOffset((m) => m + 1)}
              className="grid size-7 place-items-center rounded-lg text-aura-on-surface-variant transition-colors hover:bg-aura-surface-container hover:text-aura-on-surface"
              aria-label="Tháng sau"
            >
              <ChevronRightIcon className="size-4" />
            </button>
          </div>
        </div>

        <div className="grid shrink-0 grid-cols-7 border-b border-aura-outline-variant/30 bg-aura-surface-low/60">
          {WEEKDAYS_VI.map((wd, i) => (
            <div
              key={wd}
              className={cn(
                'py-2 text-center text-[11px] font-semibold uppercase tracking-wider',
                isCurrentMonth && i === todayCol
                  ? 'text-aura-primary'
                  : i >= 5
                    ? 'text-aura-outline'
                    : 'text-aura-on-surface-variant'
              )}
            >
              {wd}
            </div>
          ))}
        </div>

        <div className="grid min-h-0 flex-1 auto-rows-fr grid-cols-7 gap-px bg-aura-outline-variant/25">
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
                  'flex min-h-16 flex-col items-stretch gap-1 p-1 text-left transition-colors sm:min-h-24 sm:p-2',
                  cell.adjacent
                    ? 'bg-aura-surface/20'
                    : isWeekend
                      ? 'bg-aura-surface/40'
                      : 'bg-aura-surface-lowest',
                  !cell.adjacent && 'hover:bg-aura-surface-low/70',
                  isSelected && !isToday && 'bg-aura-primary-fixed/15 ring-1 ring-inset ring-aura-primary/50',
                  isToday && 'bg-aura-primary-fixed/20'
                )}
              >
                <span className="flex items-center justify-between">
                  {isToday ? (
                    <span className="grid size-6 shrink-0 place-items-center rounded-full bg-aura-primary text-xs font-bold tabular-nums text-aura-on-primary">
                      {cell.day}
                    </span>
                  ) : (
                    <span
                      className={cn(
                        'text-[13px] font-semibold tabular-nums',
                        cell.adjacent
                          ? 'text-aura-outline/60'
                          : cell.key < todayKey
                            ? 'text-aura-outline'
                            : 'text-aura-on-surface'
                      )}
                    >
                      {cell.day}
                    </span>
                  )}
                  {cellEvents.length > 2 && (
                    <span className="text-[10px] font-semibold text-aura-primary sm:hidden" aria-hidden="true">
                      +{cellEvents.length - 2}
                    </span>
                  )}
                </span>
                {/* Chip sự kiện trong ô (desktop) */}
                <span className="hidden min-h-0 flex-1 flex-col gap-0.5 overflow-hidden sm:flex" aria-hidden="true">
                  {cellEvents.slice(0, 2).map((event) => (
                    <span
                      key={event.id}
                      className={cn(
                        'flex h-[22px] items-center gap-1.5 truncate rounded-md px-1.5 text-[11px] font-medium text-aura-on-surface',
                        kindStyle(event.kind).tint,
                        event.done && 'opacity-55 line-through'
                      )}
                    >
                      <span className={cn('size-1.5 shrink-0 rounded-full', kindStyle(event.kind).dot)} />
                      <span className="truncate">{event.title}</span>
                    </span>
                  ))}
                  {cellEvents.length > 2 && (
                    <span className="px-1.5 text-[10px] font-semibold text-aura-primary">
                      +{cellEvents.length - 2} sự kiện
                    </span>
                  )}
                </span>
                {/* Chấm sự kiện (mobile) */}
                <span className="flex items-center justify-center gap-1 sm:hidden" aria-hidden="true">
                  {cellEvents.length > 0
                    ? cellEvents.slice(0, 3).map((event) => (
                        <span key={event.id} className={cn('size-1.5 rounded-full', kindStyle(event.kind).dot)} />
                      ))
                    : null}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Dialog thêm sự kiện: gradient đỉnh, segmented 4 loại màu, ngày/giờ
          tách ô, ghi chú tùy chọn; footer meta gắn vị trí động + Hủy/Thêm. */}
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
                Sự kiện hiện trên lịch tháng ngày đã chọn.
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
