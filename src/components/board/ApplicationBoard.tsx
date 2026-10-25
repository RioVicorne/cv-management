import { useCallback, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { motion, useReducedMotion } from 'motion/react';
import {
  CalendarPlusIcon,
  FileTextIcon,
  Loader2Icon,
  MoreVerticalIcon,
  PencilIcon,
  PlusIcon,
  StickyNoteIcon,
  Trash2Icon,
  XIcon,
} from 'lucide-react';
import ApplyBriefDialog from '@/components/board/ApplyBriefDialog';
import { Button } from '@/components/ui/button';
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
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { EVENT_KIND_LABELS, type EventKind } from '@/lib/schemas/application';
import { cn } from '@/lib/utils';

// Khối Tiến độ (ADR-080): kanban hành trình ứng tuyển. Cột tự định nghĩa kiểu
// Trello (thêm / đổi tên / kéo header sắp xếp / xóa cột trống), thẻ kéo giữa
// các cột bằng HTML5 DnD (desktop) hoặc menu "Chuyển cột" (mobile). Mọi mutation
// optimistic — lỗi thì toast + hoàn nguyên trạng thái cũ.

export interface BoardColumnData {
  id: string;
  label: string;
}

export interface BoardApplicationData {
  id: string;
  jobId: string;
  columnId: string;
  position: number;
  note: string | null;
  jobTitle: string;
  jobCompany: string;
  jobUrl: string;
  score: number | null;
  /** Tiến độ lộ trình ứng tuyển (SSR + refetch GET /api/applications). */
  stepsTotal?: number;
  stepsDone?: number;
  outcome?: 'offer' | 'reject' | null;
}

interface ApplicationBoardProps {
  columns: BoardColumnData[];
  applications: BoardApplicationData[];
  className?: string;
}

type DragState =
  | { type: 'card'; id: string; fromColumnId: string }
  | { type: 'column'; id: string }
  | null;

interface DropHint {
  columnId: string;
  index: number;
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

function scorePillClass(score: number | null): string {
  if (score === null) return 'bg-muted text-muted-foreground';
  if (score >= 80) return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-400/15 dark:text-emerald-300';
  if (score >= 70) return 'bg-primary/10 text-primary';
  return 'bg-muted text-muted-foreground';
}

/** Ngày mai 09:00 — giá trị mặc định cho datetime-local "Thêm hạn". */
function defaultDeadlineValue(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(9, 0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function ApplicationBoard({ columns, applications, className }: ApplicationBoardProps) {
  const [columnState, setColumnState] = useState<BoardColumnData[]>(columns);
  const [appState, setAppState] = useState<BoardApplicationData[]>(applications);
  const [drag, setDrag] = useState<DragState>(null);
  const [dropHint, setDropHint] = useState<DropHint | null>(null);
  const [dragOverColumnId, setDragOverColumnId] = useState<string | null>(null);
  const [addingColumn, setAddingColumn] = useState(false);
  const [newColumnLabel, setNewColumnLabel] = useState('');
  const [editingColumnId, setEditingColumnId] = useState<string | null>(null);
  const [editingLabel, setEditingLabel] = useState('');
  // Dialog "Thêm hạn vào lịch" / "Ghi chú" cho 1 thẻ.
  const [deadlineApp, setDeadlineApp] = useState<BoardApplicationData | null>(null);
  const [deadlineKind, setDeadlineKind] = useState<EventKind>('deadline');
  const [deadlineTitle, setDeadlineTitle] = useState('');
  const [deadlineAt, setDeadlineAt] = useState('');
  const [noteApp, setNoteApp] = useState<BoardApplicationData | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [tailoringId, setTailoringId] = useState<string | null>(null);
  // Dialog "Chi tiết ứng tuyển" — click thân thẻ mở (ADR-080).
  const [briefApp, setBriefApp] = useState<BoardApplicationData | null>(null);
  // Sau HTML5 DnD vài browser vẫn bắn click — chặn một nhịp để không mở dialog khi vừa kéo thẻ.
  const clickSuppressed = useRef(false);
  const reduceMotion = useReducedMotion();

  /** Refetch danh sách application sau khi lộ trình thay đổi từ dialog — thẻ
   * cập nhật progress/stamp mà không reload trang. */
  const refetchApps = useCallback(async () => {
    try {
      const res = await fetch('/api/applications');
      const data = (await res.json().catch(() => ({}))) as {
        applications?: BoardApplicationData[];
        message?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(data.message ?? data.error ?? `Lỗi ${res.status}`);
      if (Array.isArray(data.applications)) setAppState(data.applications);
    } catch {
      /* refetch nền — mutation đã toast lỗi riêng */
    }
  }, []);

  const cardsByColumn = useMemo(() => {
    const map = new Map<string, BoardApplicationData[]>();
    for (const column of columnState) map.set(column.id, []);
    for (const app of appState) {
      const list = map.get(app.columnId);
      if (list) list.push(app);
    }
    for (const list of map.values()) list.sort((a, b) => a.position - b.position);
    return map;
  }, [columnState, appState]);

  /** Optimistic mutation: áp local ngay, lỗi thì toast + hoàn nguyên snapshot. */
  async function optimistic(
    snapshotApps: BoardApplicationData[],
    snapshotColumns: BoardColumnData[],
    mutate: () => void,
    request: () => Promise<unknown>
  ): Promise<boolean> {
    mutate();
    try {
      await request();
      return true;
    } catch (err) {
      setAppState(snapshotApps);
      setColumnState(snapshotColumns);
      toast.error((err as Error).message);
      return false;
    }
  }

  async function moveCard(id: string, toColumnId: string, index: number): Promise<void> {
    const app = appState.find((a) => a.id === id);
    if (!app || (app.columnId === toColumnId && app.position === index)) return;
    const snapshotApps = appState;
    const snapshotColumns = columnState;
    await optimistic(
      snapshotApps,
      snapshotColumns,
      () => {
        setAppState((prev) => {
          const moved = prev.find((a) => a.id === id);
          if (!moved) return prev;
          const target = prev
            .filter((a) => a.id !== id && a.columnId === toColumnId)
            .sort((a, b) => a.position - b.position);
          const clamped = Math.min(Math.max(index, 0), target.length);
          target.splice(clamped, 0, { ...moved, columnId: toColumnId });
          const positions = new Map(target.map((a, i) => [a.id, i]));
          return prev.map((a) => {
            const position = positions.get(a.id);
            if (position !== undefined) return { ...a, columnId: toColumnId, position };
            if (a.columnId === toColumnId) {
              // cùng cột nhưng bị dồn do rút thẻ — giữ số mới theo thứ tự cũ
              return a;
            }
            return a;
          });
        });
      },
      () => api(`/api/applications/${id}`, 'PATCH', { columnId: toColumnId, position: index })
    );
  }

  async function saveNote(): Promise<void> {
    if (!noteApp) return;
    setSaving(true);
    const ok = await optimistic(
      appState,
      columnState,
      () => setAppState((prev) => prev.map((a) => (a.id === noteApp.id ? { ...a, note: noteDraft || null } : a))),
      () => api(`/api/applications/${noteApp.id}`, 'PATCH', { note: noteDraft || null })
    );
    setSaving(false);
    if (ok) {
      toast.success('Đã lưu ghi chú.');
      setNoteApp(null);
    }
  }

  async function addDeadline(): Promise<void> {
    if (!deadlineApp || !deadlineAt) return;
    setSaving(true);
    try {
      await api('/api/events', 'POST', {
        applicationId: deadlineApp.id,
        kind: deadlineKind,
        title: deadlineTitle.trim() || deadlineApp.jobTitle,
        startsAt: deadlineAt,
      });
      toast.success('Đã thêm vào lịch ứng tuyển.');
      setDeadlineApp(null);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function createCv(jobId: string): Promise<void> {
    if (tailoringId) return;
    setTailoringId(jobId);
    toast.info('Đang tạo CV riêng cho vị trí này…');
    try {
      const data = await api('/api/tailor', 'POST', { jobId });
      const cvId = data.id as string | undefined;
      if (!cvId) throw new Error('Không nhận được CV từ máy chủ.');
      toast.success('CV riêng đã được lưu trong Ví hồ sơ. Đang mở bản xem trước…');
      window.location.href = `/cv/${cvId}`;
    } catch (err) {
      toast.error(`Tạo CV thất bại: ${(err as Error).message}`);
      setTailoringId(null);
    }
  }

  async function removeCard(id: string): Promise<void> {
    await optimistic(
      appState,
      columnState,
      () => setAppState((prev) => prev.filter((a) => a.id !== id)),
      () => api(`/api/applications/${id}`, 'DELETE')
    );
  }

  async function addColumn(): Promise<void> {
    const label = newColumnLabel.trim();
    if (!label) return;
    setSaving(true);
    const snapshot = columnState;
    try {
      const data = await api('/api/board/columns', 'POST', { label });
      const id = data.id as string;
      setColumnState((prev) => [...prev, { id, label, position: prev.length }]);
      setNewColumnLabel('');
      setAddingColumn(false);
    } catch (err) {
      setColumnState(snapshot);
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function renameColumn(id: string, label: string): Promise<void> {
    const trimmed = label.trim();
    setEditingColumnId(null);
    if (!trimmed) return;
    const current = columnState.find((c) => c.id === id);
    if (!current || current.label === trimmed) return;
    const snapshot = columnState;
    setColumnState((prev) => prev.map((c) => (c.id === id ? { ...c, label: trimmed } : c)));
    try {
      await api(`/api/board/columns/${id}`, 'PATCH', { label: trimmed });
    } catch (err) {
      setColumnState(snapshot);
      toast.error((err as Error).message);
    }
  }

  async function deleteColumn(id: string): Promise<void> {
    const snapshot = columnState;
    setColumnState((prev) => prev.filter((c) => c.id !== id));
    try {
      await api(`/api/board/columns/${id}`, 'DELETE');
    } catch (err) {
      setColumnState(snapshot);
      toast.error((err as Error).message);
    }
  }

  async function reorderColumns(targetId: string, draggedId: string): Promise<void> {
    if (targetId === draggedId) return;
    const snapshot = columnState;
    const order = [...columnState];
    const from = order.findIndex((c) => c.id === draggedId);
    const to = order.findIndex((c) => c.id === targetId);
    if (from === -1 || to === -1) return;
    const [moved] = order.splice(from, 1);
    order.splice(to, 0, moved);
    setColumnState(order);
    try {
      await api('/api/board/columns', 'PUT', { order: order.map((c) => c.id) });
    } catch (err) {
      setColumnState(snapshot);
      toast.error((err as Error).message);
    }
  }

  function openDeadlineDialog(app: BoardApplicationData, kind: EventKind = 'deadline', title?: string): void {
    setDeadlineApp(app);
    setDeadlineKind(kind);
    setDeadlineTitle(title ?? app.jobTitle);
    setDeadlineAt(defaultDeadlineValue());
  }

  return (
    <div className={cn('flex min-h-0 flex-1 flex-col gap-3', className)}>
      <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto pb-2" role="list" aria-label="Bảng tiến độ ứng tuyển">
        {columnState.map((column) => {
          const cards = cardsByColumn.get(column.id) ?? [];
          const isDropTarget = drag?.type === 'card' && dragOverColumnId === column.id;
          return (
            <section
              key={column.id}
              aria-label={column.label}
              className={cn(
                'flex w-[280px] shrink-0 flex-col rounded-xl border bg-secondary/40 transition-colors',
                isDropTarget ? 'border-primary/60 bg-primary/5' : 'border-border'
              )}
              onDragOver={(e) => {
                if (drag?.type !== 'card') return;
                e.preventDefault();
                setDragOverColumnId(column.id);
                if (dropHint?.columnId !== column.id) setDropHint({ columnId: column.id, index: cards.length });
              }}
              onDragLeave={(e) => {
                if (e.currentTarget.contains(e.relatedTarget as Node)) return;
                if (dragOverColumnId === column.id) setDragOverColumnId(null);
              }}
              onDrop={(e) => {
                if (drag?.type === 'card') {
                  e.preventDefault();
                  const index = dropHint?.columnId === column.id ? dropHint.index : cards.length;
                  void moveCard(drag.id, column.id, index);
                }
                setDrag(null);
                setDropHint(null);
                setDragOverColumnId(null);
              }}
            >
              <div
                className="flex items-center gap-2 border-b border-border/60 px-3 py-2.5"
                draggable
                onDragStart={(e) => {
                  setDrag({ type: 'column', id: column.id });
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', column.id);
                }}
                onDragEnd={() => setDrag(null)}
                onDragOver={(e) => {
                  if (drag?.type !== 'column') return;
                  e.preventDefault();
                }}
                onDrop={(e) => {
                  if (drag?.type === 'column') {
                    e.preventDefault();
                    void reorderColumns(column.id, drag.id);
                  }
                  setDrag(null);
                }}
              >
                {editingColumnId === column.id ? (
                  <input
                    autoFocus
                    defaultValue={column.label}
                    onChange={(e) => setEditingLabel(e.target.value)}
                    onFocus={(e) => e.target.select()}
                    onBlur={() => renameColumn(column.id, editingLabel)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') renameColumn(column.id, editingLabel);
                      if (e.key === 'Escape') setEditingColumnId(null);
                    }}
                    className="h-7 min-w-0 flex-1 rounded-md border border-input bg-card px-2 text-[13px] font-semibold text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
                    aria-label={`Đổi tên cột ${column.label}`}
                  />
                ) : (
                  <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-foreground">{column.label}</span>
                )}
                <span className="shrink-0 rounded-md bg-card px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
                  {cards.length}
                </span>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="grid size-6.5 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      aria-label={`Tùy chọn cột ${column.label}`}
                    >
                      <MoreVerticalIcon className="size-4" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-44">
                    <DropdownMenuItem
                      onClick={() => {
                        setEditingColumnId(column.id);
                        setEditingLabel(column.label);
                      }}
                    >
                      <PencilIcon className="size-4" /> Đổi tên cột
                    </DropdownMenuItem>
                    <DropdownMenuItem variant="destructive" onClick={() => void deleteColumn(column.id)}>
                      <Trash2Icon className="size-4" /> Xóa cột
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>

              <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-2">
                {cards.length === 0 && (
                  <div className="rounded-lg border border-dashed border-border/70 p-4 text-center text-xs text-muted-foreground">
                    Kéo thẻ vào đây
                  </div>
                )}
                {cards.map((app, i) => {
                  const isHintTarget =
                    drag?.type === 'card' && dropHint?.columnId === column.id && dropHint.index === i;
                  return (
                    <div key={app.id}>
                      {isHintTarget && (
                        <div className="mb-2 h-0.5 rounded-full bg-primary/60" aria-hidden="true" />
                      )}
                      {/* DnD HTML5 nằm trên wrapper div thường — onDragStart của
                          motion.* là drag-gesture riêng, không phải event chuẩn. */}
                      <div
                        draggable
                        onDragStart={(e) => {
                          setDrag({ type: 'card', id: app.id, fromColumnId: column.id });
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/plain', app.id);
                        }}
                        onDragEnd={() => {
                          setDrag(null);
                          setDropHint(null);
                          setDragOverColumnId(null);
                          clickSuppressed.current = true;
                          window.setTimeout(() => {
                            clickSuppressed.current = false;
                          }, 350);
                        }}
                        onDragOver={(e) => {
                          if (drag?.type !== 'card') return;
                          e.preventDefault();
                          e.stopPropagation();
                          const rect = e.currentTarget.getBoundingClientRect();
                          const before = e.clientY < rect.top + rect.height / 2;
                          const index = before ? i : i + 1;
                          if (dropHint?.columnId !== column.id || dropHint.index !== index) {
                            setDropHint({ columnId: column.id, index });
                          }
                        }}
                        className={cn(
                          drag?.type === 'card' && drag.id === app.id ? 'opacity-40' : undefined
                        )}
                      >
                        <motion.article
                          layout={!reduceMotion}
                          transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 320, damping: 32 }}
                          className="cursor-grab rounded-lg border border-border bg-card p-3 shadow-xs transition-colors hover:border-foreground/25 active:cursor-grabbing"
                          aria-label={`${app.jobTitle} tại ${app.jobCompany}`}
                          onClick={(e) => {
                            // Click thân thẻ → dialog Chi tiết ứng tuyển. Link/dropdown
                            // giữ hành vi riêng; vừa kéo thẻ thì bỏ qua (dân DnD).
                            if (clickSuppressed.current) return;
                            const target = e.target as HTMLElement;
                            if (target.closest('a, button, input, textarea, select, [role="menu"], [role="menuitem"]')) return;
                            setBriefApp(app);
                          }}
                        >
                        <div className="flex items-start justify-between gap-2">
                          <a
                            href={`/jobs/${app.jobId}`}
                            className="min-w-0 flex-1 text-[13px] font-semibold leading-snug text-foreground hover:text-primary hover:underline hover:decoration-border"
                          >
                            {app.jobTitle}
                          </a>
                          <span
                            className={cn(
                              'shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums',
                              scorePillClass(app.score)
                            )}
                            title={app.score === null ? 'Chưa có điểm đối chiếu' : `Điểm phù hợp ${app.score}/100`}
                          >
                            {app.score === null ? '—' : app.score}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-xs text-muted-foreground">{app.jobCompany}</p>
                        {(app.outcome ?? (app.stepsTotal ?? 0) > 0) && (
                          <div className="mt-1.5 flex items-center gap-2">
                            {app.outcome ? (
                              <span
                                className={cn(
                                  'rounded px-1.5 py-px text-[10px] font-bold tracking-wide',
                                  app.outcome === 'offer'
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-red-600 text-white'
                                )}
                              >
                                {app.outcome === 'offer' ? 'ĐẬU' : 'RỚT'}
                              </span>
                            ) : (
                              <span
                                className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold tabular-nums text-muted-foreground"
                                title={`Lộ trình: ${app.stepsDone}/${app.stepsTotal} bước — bấm thẻ để xem chi tiết`}
                              >
                                <span className="h-1 w-9 overflow-hidden rounded-full bg-muted">
                                  <span
                                    className="block h-full rounded-full bg-primary"
                                    style={{
                                      width: `${Math.round(((app.stepsDone ?? 0) / Math.max(app.stepsTotal ?? 1, 1)) * 100)}%`,
                                    }}
                                  />
                                </span>
                                {app.stepsDone}/{app.stepsTotal}
                              </span>
                            )}
                          </div>
                        )}
                        {app.note && (
                          <p className="mt-1.5 line-clamp-2 rounded-md bg-muted/50 px-2 py-1 text-[11px] leading-relaxed text-muted-foreground">
                            {app.note}
                          </p>
                        )}
                        <div className="mt-2 flex items-center justify-between">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <button
                                type="button"
                                className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                                aria-label={`Tùy chọn ${app.jobTitle}`}
                              >
                                <MoreVerticalIcon className="size-3.5" />
                                Việc cần làm
                              </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="start" className="w-52">
                              <DropdownMenuItem onClick={() => void createCv(app.jobId)} disabled={tailoringId !== null}>
                                {tailoringId === app.jobId ? (
                                  <Loader2Icon className="size-4 animate-spin" />
                                ) : (
                                  <FileTextIcon className="size-4" />
                                )}
                                Tạo CV riêng
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => openDeadlineDialog(app)}>
                                <CalendarPlusIcon className="size-4" /> Thêm hạn vào lịch
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onClick={() => {
                                  setNoteApp(app);
                                  setNoteDraft(app.note ?? '');
                                }}
                              >
                                <StickyNoteIcon className="size-4" /> Ghi chú
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                variant="destructive"
                                onClick={() => void removeCard(app.id)}
                              >
                                <XIcon className="size-4" /> Bỏ khỏi bảng
                              </DropdownMenuItem>
                              {columnState.length > 1 && (
                                <>
                                  <DropdownMenuSeparator />
                                  {columnState
                                    .filter((c) => c.id !== column.id)
                                    .map((c) => (
                                      <DropdownMenuItem key={c.id} onClick={() => void moveCard(app.id, c.id, 0)}>
                                        <span className="text-muted-foreground">Chuyển sang</span> {c.label}
                                      </DropdownMenuItem>
                                    ))}
                                </>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                          {app.jobUrl && (
                            <a
                              href={app.jobUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[11px] font-medium text-muted-foreground underline decoration-border underline-offset-2 transition-colors hover:text-foreground"
                            >
                              Xem tin gốc
                            </a>
                          )}
                        </div>
                        </motion.article>
                      </div>
                    </div>
                  );
                })}
                {cards.length > 0 && drag?.type === 'card' && dropHint?.columnId === column.id && dropHint.index >= cards.length && (
                  <div className="mt-1 h-0.5 rounded-full bg-primary/60" aria-hidden="true" />
                )}
              </div>
            </section>
          );
        })}

        {/* Cột ghost "Thêm cột" */}
        <div className="w-[280px] shrink-0">
          {addingColumn ? (
            <div className="flex flex-col gap-2 rounded-xl border border-border bg-card p-3">
              <input
                autoFocus
                value={newColumnLabel}
                onChange={(e) => setNewColumnLabel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void addColumn();
                  if (e.key === 'Escape') setAddingColumn(false);
                }}
                placeholder="Tên cột mới"
                maxLength={40}
                className="h-9 w-full min-w-0 rounded-lg border border-input bg-card px-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25"
                aria-label="Tên cột mới"
              />
              <div className="flex items-center gap-2">
                <Button size="sm" className="h-8 flex-1" onClick={() => void addColumn()} disabled={saving || !newColumnLabel.trim()}>
                  {saving ? <Loader2Icon className="size-3.5 animate-spin" /> : <PlusIcon className="size-3.5" />}
                  Thêm cột
                </Button>
                <Button size="sm" variant="ghost" className="h-8" onClick={() => setAddingColumn(false)}>
                  Hủy
                </Button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setAddingColumn(true)}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-border/70 px-3 py-2.5 text-[13px] font-medium text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground"
            >
              <PlusIcon className="size-4" />
              Thêm cột
            </button>
          )}
        </div>
      </div>

      {/* Dialog: Thêm hạn vào lịch */}
      <Dialog open={deadlineApp !== null} onOpenChange={(open) => !open && setDeadlineApp(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Thêm hạn vào lịch ứng tuyển</DialogTitle>
            <DialogDescription>
              {deadlineApp ? `${deadlineApp.jobTitle} tại ${deadlineApp.jobCompany}` : ''}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="deadline-kind" className="text-[13px] font-medium text-foreground">
                Loại
              </label>
              <select
                id="deadline-kind"
                value={deadlineKind}
                onChange={(e) => setDeadlineKind(e.target.value as EventKind)}
                className="select-native h-10 w-full rounded-lg sm:w-full"
              >
                {(Object.keys(EVENT_KIND_LABELS) as EventKind[]).map((kind) => (
                  <option key={kind} value={kind}>
                    {EVENT_KIND_LABELS[kind]}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="deadline-title" className="text-[13px] font-medium text-foreground">
                Tiêu đề
              </label>
              <input
                id="deadline-title"
                value={deadlineTitle}
                onChange={(e) => setDeadlineTitle(e.target.value)}
                maxLength={120}
                className="h-10 w-full min-w-0 rounded-lg border border-input bg-card px-3 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25"
                placeholder="Ví dụ: Hạn nộp hồ sơ vòng 1"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="deadline-at" className="text-[13px] font-medium text-foreground">
                Thời gian
              </label>
              <input
                id="deadline-at"
                type="datetime-local"
                value={deadlineAt}
                onChange={(e) => setDeadlineAt(e.target.value)}
                className="h-10 w-full min-w-0 rounded-lg border border-input bg-card px-3 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeadlineApp(null)}>
              Hủy
            </Button>
            <Button onClick={() => void addDeadline()} disabled={saving || !deadlineAt}>
              {saving ? <Loader2Icon className="size-4 animate-spin" /> : <CalendarPlusIcon className="size-4" />}
              Thêm vào lịch
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog: Chi tiết ứng tuyển (click thẻ) — lộ trình từng bước + CV in ngay.
          onMutated refetch để thẻ cập nhật progress/stamp sau tick/Đậu/Rớt. */}
      <ApplyBriefDialog
        applicationId={briefApp?.id ?? null}
        onClose={() => setBriefApp(null)}
        fallback={
          briefApp
            ? { jobTitle: briefApp.jobTitle, jobCompany: briefApp.jobCompany, jobUrl: briefApp.jobUrl, score: briefApp.score }
            : null
        }
        onSchedule={(hint) => {
          const target = appState.find((a) => a.id === hint.applicationId);
          if (!target) return;
          openDeadlineDialog(target, hint.suggestedKind, hint.suggestedTitle);
        }}
        onMutated={() => void refetchApps()}
      />

      {/* Dialog: Ghi chú thẻ */}
      <Dialog open={noteApp !== null} onOpenChange={(open) => !open && setNoteApp(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Ghi chú</DialogTitle>
            <DialogDescription>
              {noteApp ? `${noteApp.jobTitle} tại ${noteApp.jobCompany}` : ''}
            </DialogDescription>
          </DialogHeader>
          <textarea
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            rows={4}
            maxLength={2000}
            placeholder="Ví dụ: nhấn mạnh kinh nghiệm Kafka khi nộp vị trí này"
            className="w-full resize-none rounded-lg border border-input bg-card p-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25"
            aria-label="Nội dung ghi chú"
          />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setNoteApp(null)}>
              Hủy
            </Button>
            <Button onClick={() => void saveNote()} disabled={saving}>
              {saving ? <Loader2Icon className="size-4 animate-spin" /> : null}
              Lưu ghi chú
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
