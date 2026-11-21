// Dialog xác nhận "Tạo lại lộ trình ứng tuyển" (ADR-309) — cùng confirmation
// family với match-confirm ADR-280 + LogoutConfirmDialog ADR-292 (hero gradient
// + blob màu + match-* keyframes tái dùng từ global.css). Lý do tồn tại: nút
// regen cũ bấm im lặng → trừ 1 credit bất ngờ; family quy định bộc lộ chi phí
// TRƯỚC khi đốt. Native <dialog> (Esc + focus trap free, 0 lib) — m-auto là
// bắt buộc: Tailwind preflight giết margin:auto của modal (gotcha ADR-281).
import { useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Clock3Icon, CoinsIcon, Loader2Icon, RotateCwIcon, SparklesIcon } from 'lucide-react';

interface RegenPlanConfirmDialogProps {
  open: boolean;
  /** Tiêu đề việc của application — để copy nêu đúng ngữ cảnh. */
  jobTitle: string;
  /** Số credit còn lại (null = đang tải — vẫn cho xác nhận, chỉ thiếu con số). */
  creditsLeft: number | null;
  /** Đang chạy sinh lộ trình (disable nút xác nhận, hiện spinner). */
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function RegenPlanConfirmDialog({
  open,
  jobTitle,
  creditsLeft,
  busy,
  onConfirm,
  onCancel,
}: RegenPlanConfirmDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  // Esc / đóng native → đồng bộ state cha (không để open=true lệch el.open)
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const handler = () => onCancel();
    el.addEventListener('cancel', handler);
    return () => el.removeEventListener('cancel', handler);
  }, [onCancel]);

  const creditsLabel = creditsLeft === null ? 'Dùng 1 credit' : `Dùng 1 credit · còn ${creditsLeft} credit`;

  return (
    <dialog
      ref={ref}
      aria-labelledby="regen-plan-title"
      className="m-auto max-h-[calc(100dvh-2.5rem)] w-[calc(100%-2rem)] max-w-[29rem] overflow-y-auto rounded-2xl border border-border bg-card p-0 text-left shadow-2xl backdrop:bg-foreground/30 backdrop:backdrop-blur-[2px]"
    >
      {/* Hero: thẻ việc → AI → dải các vòng được vẽ lại. tabindex=-1 + autofocus
          (ADR-289): showModal() focus hero thay vì nút "Để sau" — không ring sẵn. */}
      <div
        tabIndex={-1}
        autoFocus
        className="relative overflow-hidden rounded-t-2xl bg-gradient-to-br from-indigo-50 via-sky-50 to-amber-50 px-5 pt-5 outline-none sm:px-6"
      >
        <span className="pointer-events-none absolute -left-8 -top-10 size-28 rounded-full bg-primary/15 blur-2xl" aria-hidden="true" />
        <span className="pointer-events-none absolute -top-6 right-10 size-20 rounded-full bg-amber-200/50 blur-xl" aria-hidden="true" />
        <span className="pointer-events-none absolute -bottom-10 right-24 size-24 rounded-full bg-emerald-200/50 blur-xl" aria-hidden="true" />
        <svg viewBox="0 0 520 190" className="relative mx-auto block h-40 w-full sm:h-44" fill="none" aria-hidden="true">
          <defs>
            <pattern id="rp-dots" width="12" height="12" patternUnits="userSpaceOnUse">
              <circle cx="1.5" cy="1.5" r="1.1" className="fill-primary/25" />
            </pattern>
          </defs>

          {/* Trang trí rải: lưới chấm, cộng, vòng — cùng dialect match-confirm */}
          <rect x="14" y="12" width="58" height="40" rx="6" fill="url(#rp-dots)" />
          <path d="M170 22v10M165 27h10" className="stroke-sky-400/60" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M320 168v9M315.5 172.5h9" className="stroke-primary/30" strokeWidth="1.5" strokeLinecap="round" />
          <circle cx="52" cy="168" r="7" className="stroke-amber-400/70" strokeWidth="1.5" />
          <path d="M492 30l7.5 13h-15Z" className="fill-rose-400/50" />
          <circle cx="505" cy="132" r="2.5" className="fill-rose-400/60" />
          <circle cx="28" cy="112" r="2" className="fill-emerald-400/60" />
          <circle cx="330" cy="30" r="2" className="fill-amber-400/70" />

          {/* Thẻ việc (trái): dải indigo + 3 dòng + chip điểm — nổi nhẹ lệch pha */}
          <g className="motion-safe:animate-[match-float_3.6s_ease-in-out_infinite]">
            <g style={{ transform: 'rotate(-4deg)', transformOrigin: '100px 100px' }}>
              <rect x="48" y="46" width="104" height="112" rx="12" className="fill-card stroke-border" />
              <path d="M60 46h80a12 12 0 0 1 12 12v10H48v-10a12 12 0 0 1 12-12Z" className="fill-primary" />
              <rect x="72" y="82" width="56" height="6" rx="3" className="fill-foreground/25" />
              <rect x="72" y="94" width="38" height="5" rx="2.5" className="fill-foreground/15" />
              <rect x="72" y="108" width="16" height="8" rx="4" className="fill-primary" />
              <rect x="91" y="108" width="12" height="8" rx="4" className="fill-emerald-400" />
              <rect x="106" y="108" width="20" height="8" rx="4" className="fill-amber-400" />
              <rect x="130" y="108" width="10" height="8" rx="4" className="fill-rose-400" />
              <rect x="72" y="126" width="30" height="12" rx="6" className="stroke-border" strokeDasharray="3 3" />
              <text x="87" y="134.5" textAnchor="middle" className="fill-muted-foreground/70 font-mono text-[8px] font-bold">
                fit
              </text>
            </g>
          </g>

          {/* Nét nối: thẻ việc → AI (nét đứt chạy) */}
          <path
            d="M152 100c16 2 26-8 44-7"
            className="stroke-border motion-safe:animate-[match-dash_1.1s_linear_infinite]"
            strokeDasharray="4 6"
            strokeLinecap="round"
          />

          {/* Lõi AI: radar + vệ tinh + cụm sparkle (phục dựng nhỏ của match-confirm) */}
          <circle cx="248" cy="94" r="52" className="stroke-primary/20" strokeDasharray="2 7" />
          <circle cx="248" cy="94" r="36" className="stroke-primary/25" />
          <circle cx="248" cy="94" r="20" className="fill-primary/5 stroke-primary/20" />
          <g className="motion-safe:animate-[spin_16s_linear_infinite]" style={{ transformOrigin: '248px 94px' }}>
            <circle cx="300" cy="94" r="4" className="fill-emerald-400" />
            <circle cx="248" cy="42" r="3" className="fill-amber-400" />
            <circle cx="212" cy="120" r="2.5" className="fill-sky-400" />
          </g>
          <g className="motion-safe:animate-[match-pulse_2.4s_ease-in-out_infinite]" style={{ transformOrigin: '248px 94px' }}>
            <path
              d="M248 78c2 11.4 4.9 14.3 16 16-11.1 1.7-14 4.6-16 16-2-11.4-4.9-14.3-16-16 11.1-1.7 14-4.6 16-16Z"
              className="fill-primary"
            />
            <path
              d="M270.5 73c0.9 5.9 2.6 7.6 8.5 8.5-5.9 0.9-7.6 2.6-8.5 8.5-0.9-5.9-2.6-7.6-8.5-8.5 5.9-0.9 7.6-2.6 8.5-8.5Z"
              className="fill-amber-400"
            />
          </g>

          {/* Nét nối: AI → dải các vòng */}
          <path
            d="M300 94c18-1 26 8 42 6"
            className="stroke-border motion-safe:animate-[match-dash_1.1s_linear_infinite]"
            strokeDasharray="4 6"
            strokeLinecap="round"
          />

          {/* Dải các vòng (phải): 3 node nối đường đo số vòng được vẽ lại —
              đường ray nét đứt + node cuối chớp = "lộ trình mới đang成形" */}
          <g className="motion-safe:animate-[match-float_3.2s_ease-in-out_infinite] motion-safe:[animation-delay:0.4s]">
            <rect x="348" y="52" width="152" height="86" rx="12" className="fill-card stroke-border" />
            <path d="M380 78v44" className="stroke-border" strokeDasharray="2 5" strokeLinecap="round" />
            <circle cx="380" cy="78" r="9" className="fill-primary/10 stroke-primary/40" />
            <path d="M376.5 78l2.5 2.5 4.5-4.5" className="stroke-primary" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            <rect x="398" y="73" width="46" height="5" rx="2.5" className="fill-foreground/25" />
            <rect x="398" y="82" width="28" height="4" rx="2" className="fill-foreground/12" />
            <circle cx="380" cy="122" r="9" className="fill-emerald-50 stroke-emerald-300" />
            <path d="M376.5 122l2.5 2.5 4.5-4.5" className="stroke-emerald-500" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            <rect x="398" y="117" width="40" height="5" rx="2.5" className="fill-foreground/25" />
            <rect x="398" y="126" width="24" height="4" rx="2" className="fill-foreground/12" />
            {/* Mũi tên vòng lặp "làm lại" góc trên phải dải */}
            <path
              d="M472 66a26 26 0 1 1-16-8"
              className="stroke-primary/60"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeDasharray="14 7"
            />
            <path d="M452 53l5 6-7.5 2.5Z" className="fill-primary/70" />
          </g>
        </svg>
      </div>

      <div className="px-5 pt-4 sm:px-6">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-primary">
          <SparklesIcon className="size-3" aria-hidden="true" />
          Lộ trình AI
        </span>
        <h2 id="regen-plan-title" className="mt-2.5 text-lg font-bold tracking-tight text-foreground">
          Tạo lại lộ trình ứng tuyển?
        </h2>
        <p className="mt-1.5 text-[13px] leading-relaxed text-foreground/75">
          AI đọc lại tin việc{' '}
          <strong className="rounded-md bg-primary/10 px-1.5 py-px font-semibold text-primary">{jobTitle}</strong> cùng
          hồ sơ của bạn để dự đoán lại các vòng. Bạn chưa tick bước nào nên{' '}
          <span className="font-semibold text-foreground">không mất tiến trình</span>.
        </p>
      </div>

      <ul className="mt-3.5 flex flex-col gap-2 px-5 sm:px-6">
        <li className="flex items-start gap-3 rounded-xl border border-border/70 bg-muted/30 px-3.5 py-3">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
            <SparklesIcon className="size-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-[13px] font-semibold leading-5 text-foreground">Lộ trình mới thay bản hiện tại</p>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              Toàn bộ vòng hiện tại (kể cả vòng bạn tự thêm) sẽ được thay bằng bản AI dự đoán mới theo tin việc này.
            </p>
          </div>
        </li>
        <li className="flex items-start gap-3 rounded-xl border border-border/70 bg-muted/30 px-3.5 py-3">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-amber-100 text-amber-700">
            <CoinsIcon className="size-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-[13px] font-semibold leading-5 text-foreground">{creditsLabel}</p>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              AI lỗi không tạo được lộ trình thì credit được hoàn lại.
            </p>
          </div>
        </li>
        <li className="flex items-start gap-3 rounded-xl border border-border/70 bg-muted/30 px-3.5 py-3">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-emerald-100 text-emerald-700">
            <Clock3Icon className="size-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-[13px] font-semibold leading-5 text-foreground">Khoảng 15–40 giây</p>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">Xong rồi trang tự cập nhật — bạn cứ ở lại đây.</p>
          </div>
        </li>
      </ul>

      <div className="mt-4 flex flex-col-reverse gap-2 border-t border-border px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
        <Button type="button" variant="outline" onClick={onCancel} className="h-10 w-full sm:w-auto" disabled={busy}>
          Để sau
        </Button>
        <Button type="button" onClick={onConfirm} className="h-10 w-full gap-2 sm:w-auto" disabled={busy}>
          {busy ? <Loader2Icon className="size-4 animate-spin" aria-hidden="true" /> : <RotateCwIcon className="size-4" aria-hidden="true" />}
          Tạo lại lộ trình
        </Button>
      </div>
    </dialog>
  );
}
