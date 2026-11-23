import { useCallback, useEffect, useState } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { ArrowRightIcon, LoaderCircleIcon, SendIcon, ShieldCheckIcon } from 'lucide-react';

// Dialog xác nhận TRƯỚC khi ứng tuyển (ADR-350): bấm "Ứng tuyển" ở trang Việc
// làm không POST ngay nữa mà mở dialog này — cùng gia đình ngôn ngữ với
// LogoutConfirm (ADR-292) / "Tìm việc mới" (ADR-281) / Xác nhận mua gói
// (ADR-330): AlertDialog Radix + hero SVG nhiều màu (keyframes match-*) + eyebrow
// chip + bảng thông tin hairline + meta an toàn. Hero kể đúng hành động: thẻ
// việc rời danh sách, chạy theo mũi tên đứt vào cột đầu bảng Theo dõi; điểm và
// chip kỹ năng trong hero là số liệu THẬT của chính việc đó (RESUFORGE honest).
// Chi phí nêu rõ 0 Job — "Ứng tuyển" không tiêu AI credit (ADR-285).

export interface ShortlistRequest {
  jobId: string;
  title: string;
  company: string | null;
  /** Điểm phù hợp 0–100. */
  score: number;
  /** "n/N" kỹ năng khớp — rỗng khi match không có dữ liệu kỹ năng. */
  skillText: string;
  /** Kết luận theo dải điểm — nhãn + class chip y như hàng việc (ADR-349). */
  scoreLabel: string;
  scoreLabelClass: string;
  /** Tối đa 2 kỹ năng khớp nổi bật — vẽ lên thẻ việc trong hero. */
  matchedTop: string[];
}

/** Sự kiện trang .astro phát khi bấm nút "Ứng tuyển" (data-confirm) — island lắng nghe. */
export const SHORTLIST_CONFIRM_EVENT = 'cvm:shortlist-confirm';

declare global {
  interface Window {
    /** Yêu cầu chờ island mount — click trước khi hydrate xong không bị mất. */
    __cvmShortlistPending?: ShortlistRequest;
  }
}

/** POST /api/applications action=shortlist — cùng contract với nút "Bỏ qua"/"Hoàn tác" của trang. */
export async function submitShortlist(jobId: string): Promise<void> {
  const res = await fetch('/api/applications', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jobId, action: 'shortlist' }),
  });
  const body = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string; error?: string };
  if (!res.ok || !body.ok) throw new Error(body.message ?? body.error ?? 'Không lưu được quyết định.');
}

export interface ShortlistConfirmController {
  request: ShortlistRequest | null;
  /** POST đang chạy — khóa cả hai nút. */
  busy: boolean;
  /** Lỗi lưu quyết định — hiện ngay trong dialog. */
  error: string | null;
  open: (next: ShortlistRequest) => void;
  close: () => void;
  confirm: () => void;
}

/** Trạng thái + hành động của dialog. Dùng được trong island (.astro) lẫn trang React. */
export function useShortlistConfirm(): ShortlistConfirmController {
  const [request, setRequest] = useState<ShortlistRequest | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const open = useCallback((next: ShortlistRequest) => {
    setError(null);
    setRequest(next);
  }, []);

  const close = useCallback(() => {
    if (!busy) setRequest(null);
  }, [busy]);

  const confirm = useCallback(async () => {
    if (!request || busy) return;
    setBusy(true);
    setError(null);
    try {
      await submitShortlist(request.jobId);
      // Sang board luôn, kèm ?new=<jobId> để highlight thẻ vừa thêm (ADR-158) — như trước.
      window.location.href = `/dashboard/board?new=${encodeURIComponent(request.jobId)}`;
    } catch (err) {
      setError(err instanceof TypeError ? 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.' : (err as Error).message);
      setBusy(false);
    }
  }, [request, busy]);

  return { request, busy, error, open, close, confirm };
}

// ---- Hero minh họa ----
// Sân khấu 520×150. Thẻ việc (trái) trôi nhẹ `match-float`; mũi tên đứt
// `match-dash`; thẻ mới vào cột bằng `match-pop` một lần sau khi dialog mở.
// Không có matchedTop → thay chip kỹ năng bằng vạch chữ mờ.
function ShortlistHero({ request }: { request: ShortlistRequest | null }) {
  const score = request?.score ?? 0;
  const skills = (request?.matchedTop ?? []).slice(0, 2).map((s) => (s.length > 11 ? `${s.slice(0, 10)}…` : s));
  const chipWidth = (label: string) => Math.max(30, label.length * 5.7 + 14);
  let chipX = 78;
  const chips = skills.map((label) => {
    const chip = { x: chipX, w: chipWidth(label), label };
    chipX += chip.w + 5;
    return chip;
  });
  // Các chip không vừa thẻ (rộng 126) → chỉ giữ chip đầu; chip đầu quá dài thì
  // co lại vừa thẻ (tối đa 90px).
  const visibleChips = chipX > 182 ? chips.slice(0, 1) : chips;
  if (visibleChips.length === 1 && visibleChips[0].x + visibleChips[0].w > 182) {
    visibleChips[0] = { ...visibleChips[0], w: 182 - visibleChips[0].x };
  }
  const scoreText = `${score}/100`;

  return (
    <div className="relative overflow-hidden bg-gradient-to-br from-indigo-50 via-white to-emerald-50 px-5 pt-5 sm:px-6">
      <span className="pointer-events-none absolute -left-8 -top-10 size-28 rounded-full bg-primary/10 blur-2xl" aria-hidden="true" />
      <span className="pointer-events-none absolute -top-6 right-10 size-20 rounded-full bg-emerald-200/50 blur-xl" aria-hidden="true" />
      <span className="pointer-events-none absolute -bottom-10 right-24 size-24 rounded-full bg-amber-200/40 blur-xl" aria-hidden="true" />
      <svg viewBox="0 0 520 150" className="relative mx-auto block h-32 w-full sm:h-36" fill="none" aria-hidden="true">
        <defs>
          <pattern id="sc-dots" width="12" height="12" patternUnits="userSpaceOnUse">
            <circle cx="1.5" cy="1.5" r="1.1" className="fill-primary/25" />
          </pattern>
          <linearGradient id="sc-column" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#7c3aed" />
            <stop offset="1" stopColor="#4338ca" />
          </linearGradient>
        </defs>

        {/* Trang trí rải: lưới chấm, dấu cộng, vòng, tam giác */}
        <rect x="20" y="12" width="44" height="30" rx="5" fill="url(#sc-dots)" />
        <path d="M242 110v10M237 115h10" className="stroke-emerald-400/70" strokeWidth="1.5" strokeLinecap="round" />
        <circle cx="498" cy="120" r="7" className="stroke-amber-400/70" strokeWidth="1.5" />
        <path d="M28 106l7.5 13h-15Z" className="fill-rose-400/50" />
        <circle cx="508" cy="70" r="2" className="fill-emerald-400/60" />
        <circle cx="244" cy="134" r="2" className="fill-amber-400/70" />

        {/* Thẻ việc (trái) — điểm + kỹ năng khớp THẬT, trôi nhẹ */}
        <g className="motion-safe:animate-[match-float_3.4s_ease-in-out_infinite]">
          <rect x="66" y="30" width="126" height="92" rx="10" className="fill-card stroke-primary/30" strokeWidth="2.5" />
          <circle cx="86" cy="52" r="9" className="fill-primary/10 stroke-primary/30" strokeWidth="1.5" />
          <path d="M82 56v-5l4-3 4 3v5Z" className="stroke-primary" strokeWidth="1.6" strokeLinejoin="round" />
          <rect x="101" y="46" width="70" height="6" rx="3" className="fill-foreground/35" />
          <rect x="101" y="57" width="44" height="4.5" rx="2.25" className="fill-foreground/15" />
          <rect x="78" y="72" width="58" height="18" rx="9" className="fill-primary" />
          <text x="107" y="84.5" textAnchor="middle" fill="#fff" fontSize="10" fontWeight="700" className="font-mono">
            {scoreText}
          </text>
          {visibleChips.length > 0 ? (
            visibleChips.map((chip, i) => (
              <g key={chip.label}>
                <rect
                  x={chip.x}
                  y="97"
                  width={chip.w}
                  height="14"
                  rx="7"
                  className={i === 0 ? 'fill-sky-100 stroke-sky-300' : 'fill-violet-100 stroke-violet-300'}
                  strokeWidth="1.2"
                />
                <text x={chip.x + chip.w / 2} y="107" textAnchor="middle" className={i === 0 ? 'fill-sky-800' : 'fill-violet-800'} fontSize="8.5" fontWeight="700">
                  {chip.label}
                </text>
              </g>
            ))
          ) : (
            <rect x="78" y="99" width="62" height="9" rx="4.5" className="fill-foreground/10" />
          )}
          {/* tem "đã chọn" theo thẻ sang bảng */}
          <circle cx="192" cy="30" r="8" className="fill-emerald-500 stroke-white" strokeWidth="2.5" />
          <path d="M188.5 30l2.4 2.4 4.4-4.6" className="stroke-white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </g>

        {/* Mũi tên đứt "đưa vào bảng" */}
        <path
          d="M204 76h66"
          className="stroke-foreground/30 motion-safe:animate-[match-dash_1.1s_linear_infinite]"
          strokeWidth="2.5"
          strokeDasharray="4 6"
          strokeLinecap="round"
        />
        <path d="m268 68 12 8-12 8" className="stroke-foreground/30" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />

        {/* Pill "0 Job" lơ lửng — hành động này miễn phí */}
        <g className="motion-safe:animate-[match-float_2.8s_ease-in-out_infinite]">
          <rect x="206" y="20" width="62" height="19" rx="9.5" className="fill-amber-300/90 stroke-amber-500/70" strokeWidth="1.8" />
          <text x="237" y="33" textAnchor="middle" className="fill-amber-900" fontSize="10" fontWeight="800">
            0 Job
          </text>
        </g>

        {/* Cột đầu bảng Theo dõi (phải) + thẻ vừa vào */}
        <rect x="296" y="16" width="176" height="120" rx="12" className="fill-card stroke-border" strokeWidth="2.5" />
        <path d="M308 16h152a12 12 0 0 1 12 12v14H296V28a12 12 0 0 1 12-12Z" fill="url(#sc-column)" />
        <circle cx="310" cy="29" r="3" className="fill-white/60" />
        <circle cx="321" cy="29" r="3" className="fill-white/60" />
        <circle cx="332" cy="29" r="3" className="fill-white/60" />
        <text x="458" y="32.5" textAnchor="end" fill="#fff" fontSize="10" fontWeight="700">
          Theo dõi
        </text>
        <rect x="308" y="108" width="152" height="20" rx="6" className="fill-foreground/5" />
        <rect x="308" y="84" width="152" height="20" rx="6" className="fill-muted stroke-border" strokeWidth="1.5" />
        <g className="motion-safe:animate-[match-pop_520ms_cubic-bezier(0.16,1,0.3,1)_backwards]" style={{ animationDelay: '260ms', transformOrigin: '384px 64px' }}>
          <rect x="308" y="50" width="152" height="28" rx="8" className="fill-white stroke-emerald-400" strokeWidth="2.5" />
          <rect x="316" y="57" width="14" height="14" rx="4" className="fill-primary/15" />
          <rect x="336" y="58" width="62" height="5" rx="2.5" className="fill-foreground/40" />
          <rect x="336" y="66.5" width="42" height="4" rx="2" className="fill-foreground/15" />
          <rect x="424" y="57" width="28" height="14" rx="7" className="fill-emerald-100 stroke-emerald-300" strokeWidth="1.2" />
          <text x="438" y="67" textAnchor="middle" className="fill-emerald-800" fontSize="9" fontWeight="700">
            {score}
          </text>
          <circle cx="460" cy="50" r="8" className="fill-emerald-500 stroke-white" strokeWidth="2.5" />
          <path d="M456.5 50l2.4 2.4 4.4-4.6" className="stroke-white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </g>

        {/* Sparkle */}
        <path
          d="M494 26c.9 4.7 2.1 5.9 6.8 6.8-4.7.9-5.9 2.1-6.8 6.8-.9-4.7-2.1-5.9-6.8-6.8 4.7-.9 5.9-2.1 6.8-6.8Z"
          className="fill-amber-400 motion-safe:animate-[match-pulse_2.4s_ease-in-out_infinite]"
          style={{ transformOrigin: '494px 33px' }}
        />
        <path
          d="M44 66c.7 3.6 1.6 4.5 5.2 5.2-3.6.7-4.5 1.6-5.2 5.2-.7-3.6-1.6-4.5-5.2-5.2 3.6-.7 4.5-1.6 5.2-5.2Z"
          className="fill-violet-400 motion-safe:animate-[match-pulse_2.9s_ease-in-out_infinite]"
          style={{ transformOrigin: '44px 71px', animationDelay: '700ms' }}
        />
      </svg>
    </div>
  );
}

export interface ShortlistConfirmDialogProps {
  /** Việc đang chờ xác nhận — null = đóng. */
  request: ShortlistRequest | null;
  busy: boolean;
  error?: string | null;
  onClose: () => void;
  onConfirm: () => void;
}

export function ShortlistConfirmDialog({ request, busy, error, onClose, onConfirm }: ShortlistConfirmDialogProps) {
  return (
    <AlertDialog
      open={request !== null}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
    >
      <AlertDialogContent className="max-h-[calc(100dvh-2rem)] gap-0 overflow-y-auto rounded-2xl p-0 shadow-xl">
        <ShortlistHero request={request} />

        <div className="px-5 pt-4 sm:px-6">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-primary">
            <SendIcon className="size-3" aria-hidden="true" />
            Xác nhận ứng tuyển
          </span>
          <AlertDialogTitle className="mt-2.5 text-lg leading-tight font-bold tracking-tight">Ứng tuyển vào việc này?</AlertDialogTitle>
          <AlertDialogDescription className="mt-1.5 text-[13px] leading-relaxed text-foreground/75">
            Xác nhận để đưa việc vào bảng Theo dõi và bắt đầu theo dõi tiến độ.
          </AlertDialogDescription>
        </div>

        {/* Thông tin việc — hairline divide, KHÔNG card lồng; số liệu mono tabular. */}
        <dl className="mx-5 mt-3 divide-y divide-border/70 rounded-xl border border-border/70 sm:mx-6">
          <div className="px-3.5 py-2.5">
            <dt className="text-[11px] font-medium text-muted-foreground">Việc</dt>
            <dd className="mt-0.5 line-clamp-2 text-[14px] leading-snug font-semibold text-foreground">{request?.title ?? ''}</dd>
            {request?.company && <dd className="mt-0.5 truncate text-xs text-muted-foreground">{request.company}</dd>}
          </div>
          <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
            <dt className="text-[13px] text-muted-foreground">Điểm phù hợp</dt>
            <dd className="text-[13.5px] font-semibold tabular-nums text-foreground">
              <span className="font-mono">{request?.score ?? 0}/100</span>
              {request?.skillText && <span className="font-normal text-muted-foreground"> · {request.skillText} kỹ năng khớp</span>}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
            <dt className="text-[13px] text-muted-foreground">Kết luận</dt>
            <dd className={`inline-flex items-center gap-1 rounded-full border px-2 py-px text-[11px] font-semibold leading-4 ${request?.scoreLabelClass ?? ''}`}>
              {request?.scoreLabel ?? ''}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
            <dt className="text-[13px] text-muted-foreground">Chi phí</dt>
            <dd className="text-[13.5px] font-semibold tabular-nums text-emerald-700">
              0 Job <span className="font-normal text-muted-foreground">· miễn phí</span>
            </dd>
          </div>
        </dl>

        <p className="mx-5 mt-3 flex items-start gap-2.5 rounded-xl border border-border/70 bg-muted/30 px-3.5 py-3 text-xs leading-relaxed text-muted-foreground sm:mx-6">
          <ShieldCheckIcon className="mt-px size-4 shrink-0 text-emerald-600" aria-hidden="true" />
          <span>
            <strong className="font-semibold text-foreground">Không tốn Job</strong> — việc nằm ở cột đầu bảng Theo dõi; bạn kéo thẻ qua các
            bước, thêm hạn hoặc xoá sau.
          </span>
        </p>

        {error ? (
          <p role="alert" className="mx-5 mt-2 text-xs text-red-600 sm:mx-6">
            {error}
          </p>
        ) : null}

        {/* Chân dialog ghim dưới: màn thấp (320×568) nội dung cuộn nhưng nút hành
            động luôn nằm trong tầm nhìn. */}
        <AlertDialogFooter className="sticky bottom-0 z-10 mt-4 gap-2 rounded-b-2xl border-t border-border bg-card px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
          <AlertDialogCancel disabled={busy} className="h-11 w-full sm:w-auto">
            Để sau
          </AlertDialogCancel>
          {/* Owner: CTA duy nhất của khối minh họa cần có chiều sâu (ADR-348) —
              pill gradient tím→chàm, mũi tên trong chấm trắng, vệt sáng khi hover. */}
          <AlertDialogAction
            disabled={busy}
            onClick={(event) => {
              event.preventDefault();
              onConfirm();
            }}
            className="group relative h-11 w-full overflow-hidden rounded-full bg-gradient-to-br from-violet-600 to-indigo-700 pl-5 pr-2 text-[15px] font-semibold text-white shadow-[0_10px_24px_-8px_rgba(79,70,229,0.55),inset_0_1px_0_rgba(255,255,255,0.25)] hover:-translate-y-0.5 hover:shadow-[0_14px_30px_-8px_rgba(79,70,229,0.7),inset_0_1px_0_rgba(255,255,255,0.25)] sm:w-auto"
          >
            <span className="relative z-10">{busy ? 'Đang lưu…' : 'Ứng tuyển'}</span>
            <span className="relative z-10 grid size-8 shrink-0 place-items-center rounded-full bg-white text-indigo-700 shadow-sm transition-transform duration-200 group-hover:translate-x-0.5">
              {busy ? <LoaderCircleIcon className="size-4 animate-spin" aria-hidden="true" /> : <ArrowRightIcon className="size-4" aria-hidden="true" />}
            </span>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 -left-10 w-10 -skew-x-12 bg-white/20 motion-safe:translate-x-0 motion-safe:transition-transform motion-safe:duration-700 motion-safe:ease-out group-hover:translate-x-[22rem]"
            />
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/**
 * Island cho trang .astro: lắng nghe sự kiện `cvm:shortlist-confirm` do script
 * trang phát (nút "Ứng tuyển" có data-confirm). Request phát TRƯỚC khi island
 * hydrate được giữ ở window.__cvmShortlistPending rồi lấy ra lúc mount.
 */
export default function ShortlistConfirmIsland() {
  const controller = useShortlistConfirm();
  const { open } = controller;

  useEffect(() => {
    const pending = window.__cvmShortlistPending;
    if (pending) {
      window.__cvmShortlistPending = undefined;
      open(pending);
    }
    const onRequest = (event: Event) => open((event as CustomEvent<ShortlistRequest>).detail);
    window.addEventListener(SHORTLIST_CONFIRM_EVENT, onRequest);
    return () => window.removeEventListener(SHORTLIST_CONFIRM_EVENT, onRequest);
  }, [open]);

  return <ShortlistConfirmDialog request={controller.request} busy={controller.busy} error={controller.error} onClose={controller.close} onConfirm={controller.confirm} />;
}
