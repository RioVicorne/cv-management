import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { motion, useReducedMotion } from 'motion/react';
import {
  ArrowLeftRightIcon,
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
//
// ADR-090 restyle macOS sáng thuần (System Settings): panel nền #f5f5f7 + cột
// trắng hairline + accent system blue; token scope --mac-* định nghĩa trong
// style is:global của board.astro (kèm dark chuẩn macOS), island chỉ dùng
// var(...) nên tự theo theme.
// ADR-091: mỗi cột 1 màu — header cột = pill pastel đầy màu theo hash column.id
// (bền khi kéo cột/đổi tên; pastel tự chứa tương phản nên dùng cố định cả light/dark,
// kiểu tag màu Apple Notes/Reminders).
// ADR-122 (mobile <md): HTML5 DnD không có dragstart trên touch nên mobile KHÔNG
// dùng kanban ngang co hẹp — board thu về MỘT cột full-width + hàng pill chuyển
// cột (snap + tự căn giữa cột active); chuyển thẻ qua nút "Chuyển" first-class
// trên thẻ mở dialog chọn cột đích. Desktop (≥md) giữ nguyên kanban ngang + DnD.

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

/** Palette pastel header cột (ADR-091) — 6 màu xoay vòng theo hash id; ink
    đậm riêng mỗi màu để đạt tương phản trên nền pastel (cả dark mode).
    Trả về cặp {bg, ink} để dùng cả làm class lẫn inline style cho dot màu
    (pill chuyển cột / dialog Chuyển — ADR-122). */
const COLUMN_ACCENTS = [
  { bg: '#F7DE5A', ink: '#57430A' },
  { bg: '#8CE7BE', ink: '#0A4A32' },
  { bg: '#FBD3A2', ink: '#5F3710' },
  { bg: '#D9D6FE', ink: '#34289F' },
  { bg: '#BEE3F8', ink: '#0E3C5A' },
  { bg: '#FBCFE0', ink: '#7C2148' },
] as const;

/** Màu accent cố định theo id cột — không nhảy khi kéo sắp xếp hay đổi tên. */
function columnAccent(id: string): { bg: string; ink: string } {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return COLUMN_ACCENTS[h % COLUMN_ACCENTS.length];
}

function scorePillClass(score: number | null): string {
  // Pill pastel tự chứa tương phản (nền pill sáng + chữ đậm) nên giữ nguyên ở cả 2 theme.
  if (score === null) return 'bg-[#EBECF0] text-[#5E6C84]';
  if (score >= 80) return 'bg-emerald-100 text-emerald-800';
  if (score >= 70) return 'bg-[#E7E2FF] text-[#4A3AA8]';
  return 'bg-[#EBECF0] text-[#5E6C84]';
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
  // ADR-122 mobile: cột đang mở trong pill switcher + thẻ đang mở dialog "Chuyển".
  const [activeColumnId, setActiveColumnId] = useState(columns[0]?.id ?? '');
  const [movingApp, setMovingApp] = useState<BoardApplicationData | null>(null);
  // Dialog "Thêm hạn vào lịch" / "Ghi chú" cho 1 thẻ.
  const [deadlineApp, setDeadlineApp] = useState<BoardApplicationData | null>(null);
  const [deadlineKind, setDeadlineKind] = useState<EventKind>('deadline');
  const [deadlineTitle, setDeadlineTitle] = useState('');
  const [deadlineAt, setDeadlineAt] = useState('');
  const [noteApp, setNoteApp] = useState<BoardApplicationData | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [tailoringId, setTailoringId] = useState<string | null>(null);
  // Sau HTML5 DnD vài browser vẫn bắn click — chặn một nhịp để không mở dialog khi vừa kéo thẻ.
  const clickSuppressed = useRef(false);
  const reduceMotion = useReducedMotion();
  // ADR-122: cột active hợp lệ — cột bị xóa thì rơi về cột đầu.
  const activeColumnSafe = columnState.some((c) => c.id === activeColumnId)
    ? activeColumnId
    : columnState[0]?.id ?? '';
  const pillRefs = useRef(new Map<string, HTMLButtonElement>());

  // Pill của cột đang mở tự căn giữa hàng pill (mobile) — scrollIntoView chỉ
  // chạy trong effect, không đọc window lúc render.
  useEffect(() => {
    const el = pillRefs.current.get(activeColumnSafe);
    el?.scrollIntoView({
      behavior: reduceMotion ? 'auto' : 'smooth',
      inline: 'center',
      block: 'nearest',
    });
  }, [activeColumnSafe, reduceMotion]);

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
      // ADR-122: mobile tự mở cột vừa thêm để thấy kết quả ngay.
      setActiveColumnId(id);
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

  // Form thêm cột dùng chung cho 2 vị trí (block mobile trên đầu / ghost cột
  // desktop) — là element JSX tái sử dụng chứ không phải component con định
  // nghĩa trong render (tránh remount mất focus input theo từng keystroke).
  const addColumnForm = (
    <div className="flex flex-col gap-2 rounded-xl border border-[#091E421F] bg-white p-3 shadow-[0_1px_3px_rgba(0,0,0,0.05)]">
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
        className="h-9 w-full min-w-0 rounded-lg border border-[#091E4233] bg-white px-3 text-sm text-[#1D1D1F] outline-none placeholder:text-[#8C98A8] focus-visible:border-[#0071E3] focus-visible:ring-2 focus-visible:ring-[#0071E333]"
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
  );

  return (
    <div className={cn('flex min-h-0 flex-1 flex-col gap-3', className)}>
      {/* ADR-122: hàng pill chuyển cột (chỉ mobile <md) — cột active nền pastel
          của chính cột đó (ADR-091), inactive trắng hairline; snap + auto-center. */}
      <div
        className="-mx-1 flex snap-x snap-proximity gap-2 overflow-x-auto px-1 pb-2 md:hidden"
        role="tablist"
        aria-label="Chọn cột tiến độ"
      >
        {columnState.map((column) => {
          const isActive = column.id === activeColumnSafe;
          const accent = columnAccent(column.id);
          const count = cardsByColumn.get(column.id)?.length ?? 0;
          return (
            <button
              key={column.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              ref={(el) => {
                if (el) pillRefs.current.set(column.id, el);
                else pillRefs.current.delete(column.id);
              }}
              onClick={() => setActiveColumnId(column.id)}
              className={cn(
                'flex shrink-0 snap-center items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-[13px] font-semibold transition-colors',
                isActive
                  ? 'border-transparent shadow-[0_1px_2px_rgba(0,0,0,0.10)]'
                  : 'border-[#091E421F] bg-white text-[#1D1D1F]'
              )}
              style={isActive ? { backgroundColor: accent.bg, color: accent.ink } : undefined}
            >
              <span
                className="size-1.5 rounded-full"
                style={{ backgroundColor: isActive ? accent.ink : accent.bg }}
                aria-hidden="true"
              />
              {column.label}
              <span className="rounded-full bg-[#0000001A] px-1.5 font-mono text-[11px] font-semibold tabular-nums">
                {count}
              </span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setAddingColumn(true)}
          className="flex shrink-0 items-center gap-1 rounded-full border border-dashed border-[#091E4233] px-3 py-1.5 text-[13px] font-medium text-[#6E6E73] transition-colors hover:bg-white hover:text-[#1D1D1F]"
        >
          <PlusIcon className="size-3.5" aria-hidden="true" />
          Thêm cột
        </button>
      </div>

      {/* Form thêm cột trên mobile — ngay dưới pill row, không phải cuộn tìm */}
      {addingColumn && <div className="md:hidden">{addColumnForm}</div>}

      <div
        className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pb-2 md:flex-row md:overflow-x-auto md:overflow-y-hidden"
        role="list"
        aria-label="Bảng tiến độ ứng tuyển"
      >
        {columnState.map((column) => {
          const cards = cardsByColumn.get(column.id) ?? [];
          const isDropTarget = drag?.type === 'card' && dragOverColumnId === column.id;
          const accent = columnAccent(column.id);
          // ADR-122: mobile chỉ hiển thị cột đang mở (cột khác ẩn, đổi cột qua
          // pill switcher); desktop hiện đủ hàng ngang như cũ.
          const isActiveMobile = column.id === activeColumnSafe;
          return (
            <section
              key={column.id}
              aria-label={column.label}
              className={cn(
                // ADR-092: cột co theo nội dung (self-start, không stretch full
                // khung) nhưng vẫn cap bằng chiều cao hàng cột (max-h-full) để
                // cột dài cuộn ngầm bên trong — đúng kiểu Trello thật.
                // ADR-095: cột LUÔN trắng (cả dark mode) đồng bộ với thẻ —
                // trước cột theo theme nên ở dark trùng nền, không phân tầng.
                isActiveMobile ? 'flex' : 'hidden md:flex',
                'max-h-full w-full flex-col self-stretch rounded-xl border border-[#091E421F] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.05)] transition-colors md:w-[280px] md:shrink-0 md:self-start',
                isDropTarget ? 'ring-2 ring-[#0071E3]' : undefined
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
                className="m-2 mb-1 flex items-center gap-2 rounded-lg px-2.5 py-2 select-none"
                style={{ backgroundColor: accent.bg, color: accent.ink }}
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
                    className="h-7 min-w-0 flex-1 rounded-md border border-[#091E4233] bg-[#FFFFFFCC] px-2 text-[13px] font-semibold text-[#1D1D1F] outline-none focus-visible:ring-2 focus-visible:ring-[#091E4233]"
                    aria-label={`Đổi tên cột ${column.label}`}
                  />
                ) : (
                  <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{column.label}</span>
                )}
                <span className="shrink-0 rounded-full bg-[#0000001A] px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums">
                  {cards.length}
                </span>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="grid size-6.5 shrink-0 place-items-center rounded-md opacity-70 transition-opacity hover:bg-[#0000001A] hover:opacity-100"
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
                  <div className="rounded-lg border border-dashed border-[#091E421F] bg-[#F7F8FA] p-4 text-center text-xs text-[#6E6E73]">
                    {/* ADR-122: mobile không kéo được — empty state phải chỉ đường khác */}
                    <span className="md:hidden">Chưa có thẻ nào — bấm “Chuyển” trên thẻ ở cột khác để đưa vào đây</span>
                    <span className="hidden md:inline">Kéo thẻ vào đây</span>
                  </div>
                )}
                {cards.map((app, i) => {
                  const isHintTarget =
                    drag?.type === 'card' && dropHint?.columnId === column.id && dropHint.index === i;
                  return (
                    <div key={app.id}>
                      {isHintTarget && (
                        <div className="mb-2 h-0.5 rounded-full bg-[#0071E3]" aria-hidden="true" />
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
                          // ADR-095: card LUÔN trắng (cả dark mode — user yêu cầu),
                          // kèm bộ ink/fill cố định cho nền trắng như ADR-088.
                          className="cursor-grab rounded-lg border border-[#091E421F] bg-white p-3 shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-colors hover:bg-[#F5F6F8] active:cursor-grabbing"
                          aria-label={`${app.jobTitle} tại ${app.jobCompany}`}
                          onClick={(e) => {
                            // Click thân thẻ → trang full-page Lộ trình ứng tuyển
                            // (ADR-096). Link/dropdown giữ hành vi riêng; vừa kéo
                            // thẻ thì bỏ qua (dân DnD).
                            if (clickSuppressed.current) return;
                            const target = e.target as HTMLElement;
                            if (target.closest('a, button, input, textarea, select, [role="menu"], [role="menuitem"]')) return;
                            window.location.assign(`/dashboard/board/${app.id}`);
                          }}
                        >
                        <div className="flex items-start justify-between gap-2">
                          <a
                            href={`/jobs/${app.jobId}`}
                            className="min-w-0 flex-1 text-[13px] font-semibold leading-snug text-[#1D1D1F] hover:text-[#0071E3] hover:underline"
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
                        <p className="mt-0.5 truncate text-xs text-[#6E6E73]">{app.jobCompany}</p>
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
                                className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold tabular-nums text-[#6E6E73]"
                                title={`Lộ trình: ${app.stepsDone}/${app.stepsTotal} bước — bấm thẻ để xem chi tiết`}
                              >
                                <span className="h-1 w-9 overflow-hidden rounded-full bg-[#F1F2F4]">
                                  <span
                                    className="block h-full rounded-full bg-[#0071E3]"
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
                          <p className="mt-1.5 line-clamp-2 rounded-md bg-[#F1F2F4] px-2 py-1 text-[11px] leading-relaxed text-[#42526E]">
                            {app.note}
                          </p>
                        )}
                        <div className="mt-2 flex items-center justify-between">
                          <div className="flex items-center gap-0.5">
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <button
                                  type="button"
                                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-medium text-[#6E6E73] transition-colors hover:bg-[#F1F2F4] hover:text-[#1D1D1F]"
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
                          {/* ADR-122: mobile không có DnD touch — chuyển cột là
                              action first-class cạnh menu, mở dialog chọn cột đích. */}
                          <button
                            type="button"
                            onClick={() => setMovingApp(app)}
                            className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-medium text-[#6E6E73] transition-colors hover:bg-[#F1F2F4] hover:text-[#1D1D1F] md:hidden"
                            aria-label={`Chuyển ${app.jobTitle} sang cột khác`}
                          >
                            <ArrowLeftRightIcon className="size-3.5" aria-hidden="true" />
                            Chuyển
                          </button>
                          </div>
                          {app.jobUrl && (
                            <a
                              href={app.jobUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[11px] font-medium text-[#0071E3] underline-offset-2 transition-colors hover:underline"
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
                  <div className="mt-1 h-0.5 rounded-full bg-[#0071E3]" aria-hidden="true" />
                )}
              </div>
            </section>
          );
        })}

        {/* Cột ghost "Thêm cột" — panel trắng dashed hairline (ADR-090);
            mobile thêm cột qua pill "+" + form riêng ở trên (ADR-122) */}
        <div className="hidden w-[280px] shrink-0 md:block">
          {addingColumn ? (
            addColumnForm
          ) : (
            <button
              type="button"
              onClick={() => setAddingColumn(true)}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#091E421F] bg-white/60 px-3 py-3 text-[13px] font-medium text-[#6E6E73] transition-colors hover:bg-white hover:text-[#1D1D1F]"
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

      {/* Dialog: Chuyển thẻ sang cột khác (ADR-122 mobile — thay kéo thả) */}
      <Dialog open={movingApp !== null} onOpenChange={(open) => !open && setMovingApp(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Chuyển sang cột</DialogTitle>
            <DialogDescription>
              {movingApp ? `${movingApp.jobTitle} tại ${movingApp.jobCompany}` : ''}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1">
            {movingApp &&
              columnState
                .filter((c) => c.id !== movingApp.columnId)
                .map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      void moveCard(movingApp.id, c.id, 0);
                      // Mở luôn cột đích để user thấy thẻ rơi vào chỗ mới.
                      setActiveColumnId(c.id);
                      setMovingApp(null);
                    }}
                    className="flex min-h-11 items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium text-foreground transition-colors hover:bg-accent"
                  >
                    <span
                      className="size-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: columnAccent(c.id).bg }}
                      aria-hidden="true"
                    />
                    <span className="flex-1">{c.label}</span>
                    <span className="font-mono text-xs text-muted-foreground tabular-nums">
                      {cardsByColumn.get(c.id)?.length ?? 0}
                    </span>
                  </button>
                ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
