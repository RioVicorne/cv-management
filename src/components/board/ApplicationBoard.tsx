import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { motion, useReducedMotion } from 'motion/react';
import { TOPUP_EXHAUSTED_CODE, apiErrorWithCode, topupToastAction } from '@/lib/topup';
import {
  ArchiveIcon,
  ArrowRightIcon,
  BriefcaseBusinessIcon,
  CalendarDaysIcon,
  CalendarPlusIcon,
  CircleDotIcon,
  FileTextIcon,
  SparklesIcon,
  TrophyIcon,
  Loader2Icon,
  MoreVerticalIcon,
  PencilIcon,
  PlusIcon,
  StickyNoteIcon,
  Trash2Icon,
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

/** Nhãn tương đối "đã thêm bao lâu" — created_at của D1 là UTC ("YYYY-MM-DD HH:mm:ss").
 *  Trả CHUỖI HOÀN CHỈNH có tiền tố "Đã thêm …" (ADR-180 fix ghép kép
 *  "Đã thêm vừa thêm" khi thẻ mới < 1 phút). */
function addedAgoLabel(iso: string, nowMs: number): string {
  const t = Date.parse(iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z');
  if (!Number.isFinite(t)) return '';
  const s = Math.max(0, Math.floor((nowMs - t) / 1000));
  if (s < 60) return 'Vừa thêm';
  const m = Math.floor(s / 60);
  if (m < 60) return `Đã thêm ${m} phút trước`;
  const h = Math.floor(m / 60);
  if (h < 24) return `Đã thêm ${h} giờ trước`;
  const days = Math.floor(h / 24);
  if (days === 1) return 'Đã thêm hôm qua';
  if (days < 7) return `Đã thêm ${days} ngày trước`;
  return `Đã thêm ${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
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
  // Error mang kèm mã máy (ADR-037) — caller phân nhánh upsell nâng cấp (ADR-223)
  if (!res.ok) throw apiErrorWithCode(data.message ?? data.error ?? `Lỗi ${res.status}`, data.error);
  return data as Record<string, unknown>;
}

/** Palette pastel header cột (ADR-091) — 6 màu xoay vòng theo hash id; ink
    đậm riêng mỗi màu để đạt tương phản trên nền pastel (cả dark mode).
    Trả về cặp {bg, ink} để dùng cả làm class lẫn inline style cho dot màu
    (dot màu dialog Chuyển — ADR-122/132). */
const COLUMN_ACCENTS = [
  { bg: '#F7DE5A', ink: '#57430A', tint: '#FFF9DB' },
  { bg: '#8CE7BE', ink: '#0A4A32', tint: '#E8FAF2' },
  { bg: '#FBD3A2', ink: '#5F3710', tint: '#FFF3E2' },
  { bg: '#D9D6FE', ink: '#34289F', tint: '#F1F0FF' },
  { bg: '#BEE3F8', ink: '#0E3C5A', tint: '#EAF7FF' },
  { bg: '#FBCFE0', ink: '#7C2148', tint: '#FFF0F6' },
] as const;

/** Màu accent cố định theo id cột — không nhảy khi kéo sắp xếp hay đổi tên. */
function columnAccent(id: string): { bg: string; ink: string; tint: string } {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return COLUMN_ACCENTS[h % COLUMN_ACCENTS.length];
}

function emptyColumnIcon(label: string, index: number) {
  const normalized = label.toLocaleLowerCase('vi');
  if (/quan tâm|mới/.test(normalized)) return BriefcaseBusinessIcon;
  if (/lịch/.test(normalized)) return CalendarDaysIcon;
  if (/nộp/.test(normalized)) return FileTextIcon;
  if (/phỏng vấn/.test(normalized)) return SparklesIcon;
  if (/thư mời|offer/.test(normalized)) return TrophyIcon;
  if (/đóng|kết thúc/.test(normalized)) return ArchiveIcon;
  return index === 0 ? BriefcaseBusinessIcon : CircleDotIcon;
}

/** Nhãn ngắn cho cột trống — nói đúng bước đang chờ (không phải "Trống" chung chung). */
function emptyColumnTitle(label: string, index: number): string {
  const normalized = label.toLocaleLowerCase('vi');
  if (/quan tâm|mới/.test(normalized)) return 'Chưa có vị trí quan tâm';
  if (/lịch/.test(normalized)) return 'Chưa lên lịch';
  if (/nộp/.test(normalized)) return 'Chưa nộp hồ sơ';
  if (/phỏng vấn/.test(normalized)) return 'Chưa có phỏng vấn';
  if (/thư mời|offer/.test(normalized)) return 'Chưa có thư mời';
  if (/đóng|kết thúc/.test(normalized)) return 'Chưa đóng vị trí nào';
  return index === 0 ? 'Chưa có vị trí nào' : 'Chưa có thẻ nào';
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

/** ADR-348: hero khi CẢ bảng trống — minh họa "thẻ việc đi dọc pipeline tới thư
 *  mời" + CTA căn giữa, đặt DƯỚI hàng cột để Kanban giữ nguyên vị trí. Cùng ngôn
 *  ngữ minh họa emptyCalendarArt/ADR-342 (blob violet→sky→amber + match-*
 *  keyframes, motion-safe, CSS-only). Sân khấu cố định 300×118 — vùng chứa luôn
 *  ≥ 304px (320px màn hình nhỏ nhất trừ padding board). Xoay nằm ở lớp ngoài,
 *  match-float (ghi đè transform) nằm ở lớp trong để không nuốt góc nghiêng. */
function EmptyBoardHero() {
  return (
    <div className="flex w-full max-w-[340px] flex-col items-center px-2 pb-6 pt-2 text-center">
      {/* Màn hình hẹp (<340px): co cả sân khấu bằng CSS zoom để không bị cắt bên
          phải — cùng kỹ thuật zoom rail board (ADR-133). */}
      <div
        className="relative mb-3 h-[118px] w-full max-w-[300px] motion-safe:animate-[match-pop_520ms_cubic-bezier(0.16,1,0.3,1)_backwards] max-[339px]:zoom-[0.92]"
        aria-hidden="true"
      >
        <span className="absolute inset-x-0 bottom-0 top-5 rounded-[2rem] bg-gradient-to-br from-violet-100 via-sky-50 to-amber-100/80 ring-1 ring-inset ring-violet-200/70" />

        {/* Đường pipeline "chạy" về phía thư mời */}
        <svg className="absolute left-0 top-[70px] h-4 w-full" viewBox="0 0 300 16" fill="none">
          <path
            d="M28 8H272"
            stroke="#6366F1"
            strokeOpacity="0.35"
            strokeWidth="2"
            strokeDasharray="3 8"
            strokeLinecap="round"
            className="motion-safe:animate-[match-dash_1.1s_linear_infinite]"
          />
        </svg>

        {/* Ba vòng — hai vòng đầu đúng màu cột Quan tâm / Đã nộp, kết thúc = thư mời */}
        <span
          className="absolute left-[16px] top-[62px] grid size-8 place-items-center rounded-lg ring-2 ring-white"
          style={{ backgroundColor: '#F7DE5A', color: '#57430A' }}
        >
          <BriefcaseBusinessIcon className="size-4" />
        </span>
        <span
          className="absolute left-[134px] top-[62px] grid size-8 place-items-center rounded-lg ring-2 ring-white"
          style={{ backgroundColor: '#FBD3A2', color: '#5F3710' }}
        >
          <FileTextIcon className="size-4" />
        </span>
        <span className="absolute left-[246px] top-[58px] grid size-10 place-items-center rounded-xl bg-emerald-500 text-white shadow-md shadow-emerald-900/15 ring-2 ring-white">
          <TrophyIcon className="size-5" />
        </span>
        {/* Nhãn đích để minh họa tự đọc được: thẻ việc → các vòng → thư mời */}
        <span className="absolute left-[240px] top-[100px] whitespace-nowrap rounded-full bg-white px-1.5 py-0.5 text-[9px] leading-none font-bold text-emerald-700 shadow-sm">
          Thư mời
        </span>

        {/* Thẻ việc đang di chuyển */}
        <span className="absolute left-[74px] top-[2px] block h-14 w-24 -rotate-3">
          <span className="flex h-full w-full flex-col gap-1.5 rounded-xl border border-white bg-white p-2 text-left shadow-lg shadow-violet-900/10 motion-safe:animate-[match-float_3.4s_ease-in-out_infinite]">
            <span className="flex items-center gap-1.5">
              <span className="size-4 shrink-0 rounded-md bg-gradient-to-br from-violet-500 to-sky-500" />
              <span className="flex-1">
                <span className="block h-1.5 w-full rounded-full bg-slate-300" />
                <span className="mt-1 block h-1 w-3/4 rounded-full bg-slate-200" />
              </span>
            </span>
            <span className="mt-auto flex items-center gap-1">
              <span className="size-1.5 rounded-full bg-emerald-500" />
              <span className="block h-1 w-8 rounded-full bg-violet-200" />
            </span>
          </span>
        </span>

        <span className="absolute right-[36px] top-0 grid size-7 place-items-center rounded-xl bg-amber-100 text-amber-600 shadow-sm ring-2 ring-white motion-safe:animate-[match-pulse_2.4s_ease-in-out_infinite]">
          <SparklesIcon className="size-3.5" />
        </span>
        <span
          className="absolute left-[40px] top-[8px] grid size-5 place-items-center rounded-lg bg-sky-100 text-sky-600 shadow-sm ring-2 ring-white motion-safe:animate-[match-pulse_3s_ease-in-out_infinite]"
          style={{ animationDelay: '1.2s' }}
        >
          <SparklesIcon className="size-3" />
        </span>
      </div>

      <p
        className="text-[15px] font-semibold leading-snug text-[#1D1D1F] motion-safe:animate-[match-pop_520ms_cubic-bezier(0.16,1,0.3,1)_backwards]"
        style={{ animationDelay: '90ms' }}
      >
        Chọn việc và bắt đầu theo dõi
      </p>
      {/* Owner bỏ dòng dẫn 13px ("bỏ đi") — minh họa + nút tự nói đủ ý. */}
      {/* Owner: "Design button đẹp hơn" — pill bo tròn hợp khối blob của minh họa,
          gradient tím→chàm cùng tông với thumbnail thẻ việc, bóng đổ nhuộm màu,
          mũi tên trong chấm tròn trắng trượt nhẹ khi hover + vệt sáng quét qua.
          Chữ trắng 15px semibold trên violet-600→indigo-700 ≥ 4.8:1. */}
      <Button
        href="/dashboard"
        className="group relative mt-4 h-11 w-full overflow-hidden rounded-full bg-gradient-to-br from-violet-600 to-indigo-700 pl-6 pr-2 text-[15px] font-semibold shadow-[0_10px_24px_-8px_rgba(79,70,229,0.55),inset_0_1px_0_rgba(255,255,255,0.25)] hover:-translate-y-0.5 hover:shadow-[0_14px_30px_-8px_rgba(79,70,229,0.7),inset_0_1px_0_rgba(255,255,255,0.25)] motion-safe:animate-[match-pop_520ms_cubic-bezier(0.16,1,0.3,1)_backwards] sm:w-auto"
        style={{ animationDelay: '150ms' }}
      >
        <span className="relative z-10">Vào Việc làm</span>
        <span className="relative z-10 grid size-8 shrink-0 place-items-center rounded-full bg-white text-indigo-700 shadow-sm transition-transform duration-200 group-hover:translate-x-0.5">
          <ArrowRightIcon className="size-4" aria-hidden="true" />
        </span>
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 -left-10 w-10 -skew-x-12 bg-white/20 motion-safe:translate-x-0 motion-safe:transition-transform motion-safe:duration-700 motion-safe:ease-out group-hover:translate-x-[22rem]"
        />
      </Button>
    </div>
  );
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
  // ?new=<jobId> — đến từ "Ứng tuyển" ở /dashboard (ADR-350, tên cũ "Sẽ ứng tuyển"): thẻ vừa thêm vào board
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
    el?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center', inline: 'nearest' });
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
      // Hết credit AI → nút "Nâng cấp" thẳng trang mua trong app (ADR-223/274)
      const e = err as Error & { code?: string };
      toast.error(`Tạo CV thất bại: ${e.message}`, {
        ...(e.code === TOPUP_EXHAUSTED_CODE ? { action: topupToastAction() } : {}),
      });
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
        className="h-9 w-full min-w-0 rounded-lg border border-[#091E4233] bg-white px-3 text-sm text-[#1D1D1F] outline-none placeholder:text-[#8C98A8]"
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

  // ADR-348: CẢ bảng trống → rail co theo nội dung, hero minh họa + CTA căn giữa
  // nằm ở khoảng trống bên dưới (Kanban không bị đẩy xuống).
  const boardEmpty = appState.length === 0;

  return (
    <div className={cn('flex min-h-0 flex-1 flex-col gap-3', className)}>
      {/* ADR-310 (supersedes phần mobile-dọc của ADR-254): board là kanban
          NGANG ở MỌI viewport — mobile vuốt ngang giữa các cột, cột 280px hở
          peek cột kế. Dòng hướng dẫn mobile-only nói rõ cơ chế vuốt; không đặt
          nút chuyển cột trên thân thẻ (ADR-165 giữ nguyên) — chạm thẻ mở trang
          chi tiết /dashboard/board/[id] nơi có chip "Chuyển cột" (ADR-159). */}
      {/* ADR-348: bảng trống không có thẻ để chạm — ẩn dòng hướng dẫn này cho
          gọn; lời dẫn + CTA "Vào Việc làm" nằm ở hero dưới hàng cột. */}
      {appState.length > 0 && (
        <p className="text-center text-[11.5px] leading-relaxed text-[#6E6E73] md:hidden">
          Vuốt ngang để đổi cột — chạm thẻ để mở chi tiết, chuyển cột, thêm lịch.
        </p>
      )}
      <div
        ref={railRef}
        className={cn(
          'flex flex-row gap-3 overflow-x-auto pb-2 touch-pan-x touch-pan-y',
          boardEmpty ? 'shrink-0' : 'min-h-0 flex-1'
        )}
        role="list"
        aria-label="Bảng tiến độ ứng tuyển"
      >
        {/* Wrapper riêng nhận zoom — rail giữ nguyên khung + overflow để cuộn. */}
        <div data-board-scale className="flex min-h-0 flex-row gap-3" style={{ zoom }}>
        {columnState.map((column, columnIndex) => {
          const cards = cardsByColumn.get(column.id) ?? [];
          const isDropTarget = drag?.type === 'card' && dragOverColumnId === column.id;
          const accent = COLUMN_ACCENTS[columnIndex % COLUMN_ACCENTS.length]; // ADR-260: màu theo vị trí — hết trùng màu giữa các cột
          // ADR-348: cột trống tự mang màu tint của mình (không khung lồng trong
          // cột); sáu cột hoàn toàn đồng nhất — lời dẫn + CTA nằm ở hero dưới hàng cột.
          const isEmpty = cards.length === 0;
          const EmptyIcon = emptyColumnIcon(column.label, columnIndex);
          return (
            <section
              key={column.id}
              aria-label={column.label}
              data-column-id={column.id}
              className={cn(
                // ADR-092: cột co theo nội dung (self-start, không stretch full
                // khung) nhưng vẫn cap bằng chiều cao hàng cột (max-h-full) để
                // cột dài cuộn ngầm bên trong — đúng kiểu Trello thật.
                // ADR-310: cột 280px ở MỌI viewport (mobile kanban ngang).
                // ADR-095: cột LUÔN trắng (cả dark mode) đồng bộ với thẻ —
                // trước cột theo theme nên ở dark trùng nền, không phân tầng.
                'flex max-h-full w-[280px] shrink-0 flex-col self-start rounded-xl border border-[#091E421F] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.05)] transition-colors',
                isEmpty ? 'border-dashed' : undefined,
                isDropTarget ? 'ring-2 ring-[#0071E3]' : undefined
              )}
              style={isEmpty ? { backgroundColor: accent.tint } : undefined}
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
                    className="h-7 min-w-0 flex-1 rounded-md border border-[#091E4233] bg-[#FFFFFFCC] px-2 text-[13px] font-semibold text-[#1D1D1F] outline-none"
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
                      className="-my-2 -ml-1 grid min-h-11 min-w-11 shrink-0 place-items-center rounded-md opacity-70 transition-opacity hover:bg-[#0000001A] hover:opacity-100 md:my-0 md:ml-0 md:size-6.5 md:min-h-0 md:min-w-0"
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
                {isEmpty && (
                  <div className="flex flex-1 flex-col items-center justify-center gap-2 px-3 py-4 text-center">
                    {/* ADR-348: MỘT icon nhỏ + MỘT dòng, sáu cột đồng nhất (không nút,
                        không khung lồng — .impeccable.md: calm/precise, chống card
                        lồng card). Vào một lần theo thứ tự cột (match-pop có sẵn),
                        lệch pha 60ms/cột, CSS-only nên không phụ thuộc hydrate. */}
                    <span
                      className="grid size-9 shrink-0 place-items-center rounded-lg motion-safe:animate-[match-pop_480ms_cubic-bezier(0.16,1,0.3,1)_backwards] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.7),0_1px_2px_rgba(0,0,0,0.05)]"
                      style={{ backgroundColor: accent.bg, color: accent.ink, animationDelay: `${columnIndex * 60}ms` }}
                    >
                      <EmptyIcon className="size-4" aria-hidden="true" />
                    </span>
                    <p className="text-[13px] font-semibold leading-snug text-[#1D1D1F]">
                      {emptyColumnTitle(column.label, columnIndex)}
                    </p>
                    {/* ADR-122→157: mobile không kéo thả được — không gợi ý "kéo" trên cột trống */}
                    <p className="hidden text-[11px] leading-relaxed md:block" style={{ color: `color-mix(in srgb, ${accent.ink} 82%, ${accent.tint})` }}>
                      Kéo thẻ vào đây
                    </p>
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
                            // thẻ thì bỏ qua (dân DnD). ADR-162: mobile cũng điều
                            // hướng thẳng — bỏ overlay peek trung gian, chuyển cột
                            // qua nút "⇄" trên thẻ.
                            if (clickSuppressed.current || touchTapBlocked.current) return;
                            const target = e.target as HTMLElement;
                            if (target.closest('a, button, input, textarea, select, [role="menu"], [role="menuitem"]')) return;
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
                          {addedAgoLabel(app.createdAt, nowMs)}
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
                            {/* ADR-161: nút xóa thẻ ngay trên card. Nút "⇄" chuyển
                                cột nhanh đã gỡ theo ADR-165 — desktop chuyển cột
                                bằng kéo-thả (DnD). */}
                            <div className="flex items-center gap-0.5">
                              <button
                                type="button"
                                aria-label={`Xóa ${app.jobTitle} khỏi bảng`}
                                title="Xóa khỏi bảng"
                                onClick={() => setDeleteApp(app)}
                                className="-my-2 -ml-2 grid min-h-11 min-w-11 cursor-pointer place-items-center rounded-md text-[#6E6E73] transition-colors hover:bg-red-50 hover:text-red-600 md:my-0 md:ml-0 md:size-6 md:min-h-0 md:min-w-0"
                              >
                                <Trash2Icon className="size-4 md:size-3.5" aria-hidden="true" />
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

      {/* ADR-348: hero căn giữa theo cả hai chiều trong phần thân còn lại. */}
      {boardEmpty && (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center pb-6">
          <EmptyBoardHero />
        </div>
      )}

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
                className="h-10 w-full min-w-0 rounded-lg border border-input bg-card px-3 text-sm text-foreground outline-none"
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
                className="h-10 w-full min-w-0 rounded-lg border border-input bg-card px-3 text-sm text-foreground outline-none"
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
            className="w-full resize-none rounded-lg border border-input bg-card p-3 text-sm text-foreground outline-none placeholder:text-muted-foreground"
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

      {/* Xác nhận xóa thẻ (nút thùng rác trên card — ADR-161). Restyle macOS
          board: icon đỏ + tiêu đề ngắn + dòng context tên việc (ADR-090). */}
      <AlertDialog open={deleteApp !== null} onOpenChange={(open) => !open && setDeleteApp(null)}>
        <AlertDialogContent className="gap-0 rounded-xl p-5 sm:max-w-sm">
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-red-600/10 text-red-600">
              <Trash2Icon className="size-5" aria-hidden="true" />
            </span>
            <div className="flex min-w-0 flex-col gap-1 overflow-hidden pt-0.5">
              <AlertDialogTitle className="text-left text-[15px] leading-snug font-semibold">
                Xóa thẻ khỏi bảng?
              </AlertDialogTitle>
              <p className="min-w-0 break-words text-[13px] text-muted-foreground">
                <span className="font-medium text-foreground">{deleteApp?.jobTitle}</span>
                <span> · {deleteApp?.jobCompany}</span>
              </p>
            </div>
          </div>
          <AlertDialogDescription className="mt-3 text-left text-[13px] leading-relaxed">
            Thẻ sẽ biến mất khỏi bảng. Việc làm vẫn còn trong danh sách đối chiếu ở trang Quyết định
            để bạn thêm lại sau.
          </AlertDialogDescription>
          <AlertDialogFooter className="mt-5 flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialogCancel className="w-full sm:w-auto">Hủy</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                const target = deleteApp;
                setDeleteApp(null);
                if (target) void removeCard(target.id);
              }}
              className="w-full gap-2 rounded-lg bg-red-600 text-white hover:bg-red-700 sm:w-auto"
            >
              <Trash2Icon className="size-4" aria-hidden="true" />
              Xóa thẻ
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
