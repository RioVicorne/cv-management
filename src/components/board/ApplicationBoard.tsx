import { useEffect, useMemo, useRef, useState } from 'react';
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
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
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
// ADR-132 (supersedes ADR-122 phần mobile): HTML5 DnD không có dragstart trên touch
// nhưng mobile vẫn dùng CHUNG layout kanban ngang cuộn ngang như desktop (chủ project
// thấy chế độ "một cột + pill" khó nhìn, muốn đồng bộ) — chuyển thẻ trên touch qua
// overlay phóng to thẻ (bấm thẻ) → nút "Chuyển cột" mở dialog chọn cột đích (ADR-157
// bỏ nút "Chuyển" hiển thị ngay trên thẻ theo yêu cầu chủ project).

export interface BoardColumnData {
  id: string;
  label: string;
}

export interface BoardApplicationData {
  id: string;
  jobId: string;
  columnId: string;
  position: number;
  /** D1 created_at (UTC) — hiển thị "Đã thêm …" trên thẻ, refresh realtime. */
  createdAt: string;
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

/** Nhãn tương đối "đã thêm bao lâu" — created_at của D1 là UTC ("YYYY-MM-DD HH:mm:ss"). */
function addedAgoLabel(iso: string, nowMs: number): string {
  const t = Date.parse(iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z');
  if (!Number.isFinite(t)) return '';
  const s = Math.max(0, Math.floor((nowMs - t) / 1000));
  if (s < 60) return 'vừa thêm';
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} phút trước`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} giờ trước`;
  const days = Math.floor(h / 24);
  if (days === 1) return 'hôm qua';
  if (days < 7) return `${days} ngày trước`;
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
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
    (dot màu dialog Chuyển — ADR-122/132). */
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
  // "Đã thêm …" theo thời gian thực — re-render mỗi 30s cho nhãn tương đối tươi.
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);
  const [drag, setDrag] = useState<DragState>(null);
  const [dropHint, setDropHint] = useState<DropHint | null>(null);
  const [dragOverColumnId, setDragOverColumnId] = useState<string | null>(null);
  const [addingColumn, setAddingColumn] = useState(false);
  const [newColumnLabel, setNewColumnLabel] = useState('');
  const [editingColumnId, setEditingColumnId] = useState<string | null>(null);
  const [editingLabel, setEditingLabel] = useState('');
  // ADR-133: mobile chạm thẻ → phóng to FULL SCREEN để đọc (board thường đang
  // thu nhỏ toàn cảnh); desktop vẫn điều hướng sang trang Lộ trình (ADR-096).
  const [peekApp, setPeekApp] = useState<BoardApplicationData | null>(null);
  // Dialog "Thêm hạn vào lịch" / "Ghi chú" cho 1 thẻ.
  const [deadlineApp, setDeadlineApp] = useState<BoardApplicationData | null>(null);
  // Thẻ chờ xác nhận xóa (nút thùng rác trên card — ADR-161).
  const [deleteApp, setDeleteApp] = useState<BoardApplicationData | null>(null);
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

  // ADR-133: thu nhỏ toàn cảnh board trên MOBILE (user muốn nhìn trọn kanban +
  // in/lưu PDF riêng section này). CSS `zoom` (WebKit/Chrome/Firefox 126+) co
  // layout thật nên scroll area tự co theo. KHÔNG đọc localStorage trong
  // useState initializer — island SSR không có window (gotcha ADR-121).
  const [zoom, setZoom] = useState(1);
  const railRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const saved = Number(window.localStorage.getItem('board-zoom'));
    if (saved >= 0.35 && saved <= 1) setZoom(saved);
  }, []);
  useEffect(() => {
    window.localStorage.setItem('board-zoom', String(zoom));
  }, [zoom]);
  // ?new=<jobId> — đến từ "Sẽ ứng tuyển" ở /dashboard: thẻ vừa thêm vào board
  // được ring xanh + chip "Vừa thêm" ~5s rồi mờ dần, kèm cuộn tới cho dễ thấy.
  const [newJobId, setNewJobId] = useState<string | null>(null);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get('new');
    if (!q) return;
    window.history.replaceState(null, '', window.location.pathname);
    setNewJobId(q);
    const t = window.setTimeout(() => setNewJobId(null), 5000);
    return () => window.clearTimeout(t);
  }, []);
  useEffect(() => {
    if (!newJobId) return;
    const el = document.querySelector(`article[data-job-id="${CSS.escape(newJobId)}"]`);
    el?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center', inline: 'center' });
  }, [newJobId, reduceMotion]);
  // Ref mirror để handler pinch native đọc zoom mới nhất không cần re-bind listener.
  const zoomRef = useRef(1);
  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);
  // Pinch 2 ngón TRÊN ĐÚNG board (ADR-133): React gắn touchmove passive nên
  // không preventDefault được — phải addEventListener gốc {passive:false}.
  // Chặn mặc định khi đang pinch để browser không cuộn trang song song.
  useEffect(() => {
    const rail = railRef.current;
    if (!rail) return;
    let pinching = false;
    let startDist = 0;
    let startZoom = 1;
    const dist = (t: TouchList) =>
      Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const onStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        pinching = true;
        startDist = dist(e.touches);
        startZoom = zoomRef.current;
      }
    };
    const onMove = (e: TouchEvent) => {
      if (!pinching || e.touches.length !== 2 || startDist === 0) return;
      e.preventDefault();
      const ratio = dist(e.touches) / startDist;
      setZoom(Math.min(1, Math.max(0.12, Math.round(startZoom * ratio * 100) / 100)));
    };
    const onEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) pinching = false;
    };
    rail.addEventListener('touchstart', onStart, { passive: false });
    rail.addEventListener('touchmove', onMove, { passive: false });
    rail.addEventListener('touchend', onEnd);
    rail.addEventListener('touchcancel', onEnd);
    return () => {
      rail.removeEventListener('touchstart', onStart);
      rail.removeEventListener('touchmove', onMove);
      rail.removeEventListener('touchend', onEnd);
      rail.removeEventListener('touchcancel', onEnd);
    };
  }, []);

  // Touch iOS (ADR-133): KÉO THẢ thẻ bằng ngón tay thay dialog chọn —
  // (1) vuốt >10px để cuộn board KHÔNG tính là tap; (2) NHẤN GIỮ ~400ms trên
  // thẻ → "nhấc" thẻ lên (ghost theo ngón, thẻ gốc mờ), kéo tới cột đích
  // (ring xanh như HTML5 DnD, tự cuộn rail khi ngón sát mép) rồi THẢ để moveCard.
  // Tap nhanh vẫn mở overlay phóng to; dialog "Chuyển" còn lại cho nút trên thẻ.
  const touchTapBlocked = useRef(false);
  const moveCardRef = useRef<(appId: string, columnId: string, index: number) => Promise<void>>(
    () => Promise.resolve()
  );
  useEffect(() => {
    const rail = railRef.current;
    if (!rail) return;
    let startX = 0;
    let startY = 0;
    let pressTimer: number | undefined;
    let lifted = false;
    let dragApp: BoardApplicationData | null = null;
    let ghost: HTMLElement | null = null;
    let origCard: HTMLElement | null = null;
    let grabDX = 0;
    let grabDY = 0;
    let lastColId: string | null = null;
    const clearPress = () => {
      if (pressTimer !== undefined) window.clearTimeout(pressTimer);
      pressTimer = undefined;
    };
    const lift = (t: Touch) => {
      lifted = true;
      touchTapBlocked.current = true;
      origCard = rail.querySelector(`article[data-app-id="${dragApp?.id}"]`);
      if (origCard) {
        const rect = origCard.getBoundingClientRect();
        grabDX = t.clientX - rect.left;
        grabDY = t.clientY - rect.top;
        ghost = origCard.cloneNode(true) as HTMLElement;
        ghost.style.position = 'fixed';
        ghost.style.left = `${rect.left}px`;
        ghost.style.top = `${rect.top}px`;
        ghost.style.width = `${rect.width}px`;
        ghost.style.margin = '0';
        ghost.style.zIndex = '9999';
        ghost.style.pointerEvents = 'none';
        ghost.style.transform = 'scale(1.05) rotate(1.5deg)';
        ghost.style.boxShadow = '0 14px 28px rgba(0,0,0,0.20)';
        document.body.appendChild(ghost);
        origCard.style.opacity = '0.3';
      }
      if (dragApp) setDrag({ type: 'card', id: dragApp.id, fromColumnId: dragApp.columnId });
      navigator.vibrate?.(15);
    };
    const drop = () => {
      ghost?.remove();
      ghost = null;
      if (origCard) origCard.style.opacity = '';
      origCard = null;
      const app = dragApp;
      setDrag(null);
      setDragOverColumnId(null);
      setDropHint(null);
      if (app && lastColId && lastColId !== app.columnId) {
        void moveCardRef.current(app.id, lastColId, 0);
      }
      window.setTimeout(() => {
        touchTapBlocked.current = false;
      }, 300);
    };
    const onStart = (e: TouchEvent) => {
      touchTapBlocked.current = false;
      if (e.touches.length !== 1) {
        clearPress();
        if (lifted) drop();
        return;
      }
      const t = e.touches[0];
      startX = t.clientX;
      startY = t.clientY;
      lastColId = null;
      const art = (t.target as HTMLElement).closest?.('article[data-app-id]');
      dragApp = art
        ? applications.find((a) => a.id === (art as HTMLElement).dataset.appId) ?? null
        : null;
      if (!dragApp) return;
      pressTimer = window.setTimeout(() => {
        pressTimer = undefined;
        lift(t);
      }, 400);
    };
    const onMove = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      if (!lifted) {
        if (Math.hypot(t.clientX - startX, t.clientY - startY) > 10) {
          clearPress();
          touchTapBlocked.current = true;
        }
        return;
      }
      e.preventDefault();
      if (ghost) {
        ghost.style.left = `${t.clientX - grabDX}px`;
        ghost.style.top = `${t.clientY - grabDY}px`;
      }
      const rr = rail.getBoundingClientRect();
      if (t.clientX < rr.left + 64) rail.scrollLeft -= 12;
      else if (t.clientX > rr.right - 64) rail.scrollLeft += 12;
      const el = document.elementFromPoint(t.clientX, t.clientY);
      const sec = el?.closest?.('section[data-column-id]');
      lastColId = sec instanceof HTMLElement ? sec.dataset.columnId ?? null : null;
      setDragOverColumnId(lastColId);
    };
    const onEnd = () => {
      clearPress();
      if (lifted) drop();
      lifted = false;
      dragApp = null;
    };
    rail.addEventListener('touchstart', onStart, { passive: true });
    rail.addEventListener('touchmove', onMove, { passive: false });
    rail.addEventListener('touchend', onEnd);
    rail.addEventListener('touchcancel', onEnd);
    return () => {
      rail.removeEventListener('touchstart', onStart);
      rail.removeEventListener('touchmove', onMove);
      rail.removeEventListener('touchend', onEnd);
      rail.removeEventListener('touchcancel', onEnd);
    };
  }, [applications]);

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

  // Touch-drag effect giữ listener suốt vòng đời (deps chỉ [applications]) —
  // muốn gọi moveCard đúng state MỚI NHẤT thì phải qua ref cập nhật mỗi render.
  useEffect(() => {
    moveCardRef.current = moveCard;
  });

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
      <div
        ref={railRef}
        className="flex min-h-0 flex-1 flex-row touch-pan-x touch-pan-y overflow-x-auto pb-2"
        role="list"
        aria-label="Bảng tiến độ ứng tuyển"
      >
        {/* Wrapper riêng nhận zoom — rail giữ nguyên khung + overflow để cuộn. */}
        <div className="flex min-h-0 flex-row gap-3" style={{ zoom }}>
        {columnState.map((column) => {
          const cards = cardsByColumn.get(column.id) ?? [];
          const isDropTarget = drag?.type === 'card' && dragOverColumnId === column.id;
          const accent = columnAccent(column.id);
          return (
            <section
              key={column.id}
              aria-label={column.label}
              data-column-id={column.id}
              className={cn(
                // ADR-092: cột co theo nội dung (self-start, không stretch full
                // khung) nhưng vẫn cap bằng chiều cao hàng cột (max-h-full) để
                // cột dài cuộn ngầm bên trong — đúng kiểu Trello thật.
                // ADR-095: cột LUÔN trắng (cả dark mode) đồng bộ với thẻ —
                // trước cột theo theme nên ở dark trùng nền, không phân tầng.
                // ADR-132: MỌI viewport dùng chung kanban ngang 280px (mobile
                // cuộn ngang như desktop, bỏ chế độ một-cột của ADR-122).
                'flex max-h-full w-[280px] shrink-0 flex-col self-start rounded-xl border border-[#091E421F] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.05)] transition-colors',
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
                    {/* ADR-122→157: mobile không kéo được — chỉ đường qua overlay thẻ */}
                    <span className="md:hidden">Chưa có thẻ nào — mở thẻ ở cột khác rồi chọn “Chuyển cột” để đưa vào đây</span>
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
                          className={cn(
                            'cursor-grab rounded-lg border border-[#091E421F] bg-white p-3 shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-[background-color,box-shadow] hover:bg-[#F5F6F8] active:cursor-grabbing select-none [-webkit-touch-callout:none]',
                            // ?new=<jobId>: nhấn thẻ vừa thêm — ring xanh + halo mềm.
                            newJobId === app.jobId &&
                              'ring-2 ring-[#0071E3] shadow-[0_0_0_6px_rgba(0,113,227,0.14),0_4px_14px_rgba(0,0,0,0.10)]'
                          )}
                          aria-label={`${app.jobTitle} tại ${app.jobCompany}`}
                          data-app-id={app.id}
                          data-job-id={app.jobId}
                          onClick={(e) => {
                            // Click thân thẻ → trang full-page Lộ trình ứng tuyển
                            // (ADR-096). Link/dropdown giữ hành vi riêng; vừa kéo
                            // thẻ thì bỏ qua (dân DnD). Mobile (ADR-133): phóng to
                            // thẻ full-screen thay vì điều hướng — board hay đang
                            // ở zoom toàn cảnh, thẻ quá nhỏ để đọc trên spot.
                            // touchTapBlocked: swipe-cuộn và long-press không tính là tap.
                            if (clickSuppressed.current || touchTapBlocked.current) return;
                            const target = e.target as HTMLElement;
                            if (target.closest('a, button, input, textarea, select, [role="menu"], [role="menuitem"]')) return;
                            if (window.matchMedia('(max-width: 767px)').matches) {
                              setPeekApp(app);
                              return;
                            }
                            window.location.assign(`/dashboard/board/${app.id}`);
                          }}
                        >
                        <div className="flex items-start justify-between gap-2">
                          {/* ADR-126: tiêu đề KHÔNG còn link sang /jobs/[id] — JD xem
                              từ khu đối chiếu của dashboard; click tiêu đề giờ theo
                              click thân thẻ → trang Lộ trình ứng tuyển /dashboard/board/[id]. */}
                          <span className="min-w-0 flex-1 text-[13px] font-semibold leading-snug text-[#1D1D1F]">
                            {app.jobTitle}
                          </span>
                          {newJobId === app.jobId && (
                            <span className="shrink-0 self-start rounded-md bg-[#0071E3] px-1.5 py-0.5 text-[10px] font-semibold leading-4 text-white">
                              Vừa thêm
                            </span>
                          )}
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
                        <span
                          className="mt-1 block font-mono text-[10px] font-medium text-[#6E6E73]"
                          title={`Đã thêm lúc ${app.createdAt.replace('T', ' ')} UTC`}
                        >
                          Đã thêm {addedAgoLabel(app.createdAt, nowMs)}
                        </span>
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
                            {/* ADR-161: nút xóa thẻ ngay trên card (thùng rác, xác
                                nhận qua AlertDialog); ADR-133: menu ⋮ đã xóa theo
                                yêu cầu chủ project; ADR-157/159: chuyển cột qua
                                chip trong overlay. */}
                            <button
                              type="button"
                              aria-label={`Xóa ${app.jobTitle} khỏi bảng`}
                              title="Xóa khỏi bảng"
                              onClick={() => setDeleteApp(app)}
                              className="-ml-1 grid size-6 cursor-pointer place-items-center rounded-md text-[#6E6E73] transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950 dark:hover:text-red-400"
                            >
                              <Trash2Icon className="size-3.5" aria-hidden="true" />
                            </button>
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
            mọi viewport dùng chung (ADR-132 bỏ form riêng của mobile) */}
        <div className="w-[280px] shrink-0">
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


      {/* ADR-133: mobile — phóng to thẻ FULL SCREEN đọc chi tiết (pattern
          SettingsDialog ADR-117: inset-0 + h-dvh + translate-0, không modal nhỏ
          giữa màn hình). Chỉ mở từ chạm thẻ ở <md; desktop không dùng. */}
      <Dialog open={peekApp !== null} onOpenChange={(open) => !open && setPeekApp(null)}>
        <DialogContent
          showCloseButton={false}
          className="top-0 left-0 grid h-dvh w-full max-w-none translate-x-0 translate-y-0 grid-rows-[auto_minmax(0,1fr)] gap-0 overflow-hidden rounded-none border-0 p-0"
        >
          <DialogTitle className="sr-only">{peekApp ? `${peekApp.jobTitle} tại ${peekApp.jobCompany}` : 'Chi tiết thẻ'}</DialogTitle>
          <div className="flex items-center justify-between gap-2 border-b border-[#091E421F] bg-white px-4 py-3">
            <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#6E6E73]">Vị trí ứng tuyển</span>
            <button
              type="button"
              aria-label="Đóng"
              onClick={() => setPeekApp(null)}
              className="grid size-8 place-items-center rounded-md text-[#6E6E73] transition-colors hover:bg-[#F1F2F4] hover:text-[#1D1D1F]"
            >
              <XIcon className="size-4" aria-hidden="true" />
            </button>
          </div>
          {peekApp && (
            <div className="flex flex-col gap-4 overflow-y-auto bg-[var(--mac-bg)] p-4 pb-8">
              <div className="rounded-xl border border-[#091E421F] bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="min-w-0 text-base font-semibold leading-snug text-[#1D1D1F]">{peekApp.jobTitle}</h2>
                  <span
                    className={cn(
                      'shrink-0 rounded-md px-2 py-1 font-mono text-sm font-semibold tabular-nums',
                      scorePillClass(peekApp.score)
                    )}
                    title={peekApp.score === null ? 'Chưa có điểm đối chiếu' : `Điểm phù hợp ${peekApp.score}/100`}
                  >
                    {peekApp.score === null ? '—' : peekApp.score}
                  </span>
                </div>
                <p className="mt-1 text-sm text-[#6E6E73]">{peekApp.jobCompany}</p>
                {(peekApp.outcome ?? (peekApp.stepsTotal ?? 0) > 0) && (
                  <div className="mt-3 flex items-center gap-2">
                    {peekApp.outcome ? (
                      <span
                        className={cn(
                          'rounded px-2 py-0.5 text-[11px] font-bold tracking-wide',
                          peekApp.outcome === 'offer' ? 'bg-emerald-600 text-white' : 'bg-red-600 text-white'
                        )}
                      >
                        {peekApp.outcome === 'offer' ? 'ĐẬU' : 'RỚT'}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-2 font-mono text-[11px] font-semibold tabular-nums text-[#6E6E73]">
                        <span className="h-1.5 w-24 overflow-hidden rounded-full bg-[#F1F2F4]">
                          <span
                            className="block h-full rounded-full bg-[#0071E3]"
                            style={{
                              width: `${Math.round(((peekApp.stepsDone ?? 0) / Math.max(peekApp.stepsTotal ?? 1, 1)) * 100)}%`,
                            }}
                          />
                        </span>
                        Lộ trình {peekApp.stepsDone}/{peekApp.stepsTotal} bước
                      </span>
                    )}
                  </div>
                )}
                {peekApp.note && (
                  <p className="mt-3 whitespace-pre-wrap rounded-md bg-[#F1F2F4] px-3 py-2 text-[13px] leading-relaxed text-[#42526E]">
                    {peekApp.note}
                  </p>
                )}
              </div>
              <div className="flex flex-col gap-2">
                <Button asChild className="w-full">
                  <a href={`/dashboard/board/${peekApp.id}`}>Xem lộ trình ứng tuyển đầy đủ</a>
                </Button>
                {/* ADR-159: bỏ dialog "Chuyển sang cột" — chip cột ngay trong
                    overlay, chạm là chuyển luôn (optimistic, overlay giữ nguyên
                    để thấy chip đổi vị trí). */}
                <div>
                  <p className="mb-1.5 text-[12px] font-semibold text-[#6E6E73]">Chuyển tới cột</p>
                  <div className="flex flex-wrap gap-1.5">
                    {columnState.map((c) => {
                      const current =
                        c.id === (appState.find((a) => a.id === peekApp.id)?.columnId ?? peekApp.columnId);
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => void moveCard(peekApp.id, c.id, 0)}
                          aria-pressed={current}
                          className={cn(
                            'inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium transition-colors',
                            current
                              ? 'border-transparent bg-[#0071E3] text-white'
                              : 'border-[#091E421F] bg-white text-[#1D1D1F] hover:bg-[#F5F6F8] active:bg-[#F1F2F4]'
                          )}
                        >
                          <span
                            className="size-2 shrink-0 rounded-full"
                            style={{ backgroundColor: columnAccent(c.id).bg }}
                            aria-hidden="true"
                          />
                          {c.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <Button asChild variant="outline" className="w-full">
                  <a href={peekApp.jobUrl} target="_blank" rel="noopener noreferrer">
                    Xem tin gốc
                  </a>
                </Button>
                {/* Menu ⋮ trên thẻ đã xóa (ADR-133) — "Bỏ khỏi bảng" chuyển về đây */}
                <Button
                  variant="ghost"
                  className="w-full text-red-600 hover:bg-red-50 hover:text-red-700 dark:text-red-400 dark:hover:bg-red-950"
                  onClick={() => {
                    setPeekApp(null);
                    void removeCard(peekApp.id);
                  }}
                >
                  <XIcon className="size-4" aria-hidden="true" />
                  Bỏ khỏi bảng
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Xác nhận xóa thẻ (nút thùng rác trên card — ADR-161; xóa trực tiếp ở
          overlay peek giữ hành vi cũ vì đã có 1 lớp chặn). */}
      <AlertDialog open={deleteApp !== null} onOpenChange={(open) => !open && setDeleteApp(null)}>
        <AlertDialogContent className="max-w-sm">
          <AlertDialogHeader>
            <AlertDialogTitle>Xóa "{deleteApp?.jobTitle}" khỏi bảng?</AlertDialogTitle>
            <AlertDialogDescription>
              Thẻ sẽ biến mất khỏi bảng. Việc làm này vẫn còn trong danh sách đối chiếu ở trang Quyết định để bạn thêm lại bất cứ lúc nào.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="w-full sm:w-auto">Hủy</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                const target = deleteApp;
                setDeleteApp(null);
                if (target) void removeCard(target.id);
              }}
              className="w-full gap-2 bg-red-600 text-white hover:bg-red-700 sm:w-auto"
            >
              <Trash2Icon className="size-4" />
              Xóa thẻ
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
