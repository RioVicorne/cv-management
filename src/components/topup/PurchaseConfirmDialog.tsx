import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { ArrowRightIcon, LoaderCircleIcon, ShieldCheckIcon, TicketIcon } from 'lucide-react';
import type { TopupPackCard } from '@/components/topup/PackCards';

interface PurchaseConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Gói đang chờ xác nhận (null khi đóng). */
  pack: TopupPackCard | null;
  /** POST /api/orders đang chạy — khóa cả hai nút, spinner trên Action. */
  busy: boolean;
  onConfirm: () => void;
  /** Lỗi tạo đơn — hiển thị ngay trong dialog thay vì rải ngoài grid. */
  error?: string | null;
}

// Dialog xác nhận TRƯỚC khi tạo đơn mua gói (ADR-330): bấm "Mua gói" trên card
// không POST ngay nữa mà mở dialog này — cùng gia đình ngôn ngữ LogoutConfirm
// (ADR-292) / "Tìm việc mới" (ADR-281): AlertDialog Radix + hero SVG nhiều màu
// (keyframes match-*) + eyebrow chip + meta an toàn; khác biệt: tone PRIMARY
// (giao dịch, không phải destructive). Bộc lộ đủ chi phí trước khi chốt
// (RESUFORGE honest): +N Job · giá đã gồm VAT · đơn giá — và đặt kỳ vọng đúng
// cơ chế thanh toán: CHƯA trừ tiền, QR tự xác nhận ~1 phút, đơn giữ 5 phút.
export default function PurchaseConfirmDialog({ open, onOpenChange, pack, busy, onConfirm, error }: PurchaseConfirmDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={(next) => (!busy || !next ? onOpenChange(next) : undefined)}>
      <AlertDialogContent className="gap-0 overflow-hidden rounded-2xl p-0 shadow-xl">
        {/* Hero minh họa: tấm vé gói (+N Job) chạy theo mũi tên đứt sang khung
            QR thanh toán kèm pill TTL 05:00 — kể đúng cơ chế: xác nhận xong mới
            sang bước chuyển khoản, đơn được giữ 5 phút (ADR-230). */}
        <div className="relative overflow-hidden bg-gradient-to-br from-indigo-50 via-white to-emerald-50 px-5 pt-5 sm:px-6">
          <span className="pointer-events-none absolute -left-8 -top-10 size-28 rounded-full bg-primary/10 blur-2xl" aria-hidden="true" />
          <span className="pointer-events-none absolute -top-6 right-10 size-20 rounded-full bg-emerald-200/50 blur-xl" aria-hidden="true" />
          <span className="pointer-events-none absolute -bottom-10 right-24 size-24 rounded-full bg-amber-200/40 blur-xl" aria-hidden="true" />
          <svg viewBox="0 0 520 150" className="relative mx-auto block h-32 w-full sm:h-36" fill="none" aria-hidden="true">
            <defs>
              <pattern id="pc-dots" width="12" height="12" patternUnits="userSpaceOnUse">
                <circle cx="1.5" cy="1.5" r="1.1" className="fill-primary/25" />
              </pattern>
            </defs>

            {/* Trang trí rải: lưới chấm, dấu cộng, vòng, tam giác */}
            <rect x="24" y="14" width="58" height="38" rx="6" fill="url(#pc-dots)" />
            <path d="M262 22v10M257 27h10" className="stroke-emerald-400/70" strokeWidth="1.5" strokeLinecap="round" />
            <circle cx="494" cy="126" r="7" className="stroke-amber-400/70" strokeWidth="1.5" />
            <path d="M30 106l7.5 13h-15Z" className="fill-rose-400/50" />
            <circle cx="508" cy="70" r="2" className="fill-emerald-400/60" />
            <circle cx="242" cy="128" r="2" className="fill-amber-400/70" />

            {/* Tấm vé gói (trái) — răng cưa hai đầu kiểu ticket, trôi nhẹ */}
            <g className="motion-safe:animate-[match-float_3.4s_ease-in-out_infinite]">
              <path
                d="M64 30h104a10 10 0 0 1 10 10v14a8 8 0 0 0 0 16v14a10 10 0 0 1-10 10H64a10 10 0 0 1-10-10V86a8 8 0 0 0 0-16V40a10 10 0 0 1 10-10Z"
                className="fill-card stroke-primary/30"
                strokeWidth="2.5"
              />
              <path d="M164 36v78" className="stroke-primary/25" strokeWidth="2" strokeDasharray="3 5" />
              <circle cx="116" cy="58" r="10" className="fill-primary/10 stroke-primary/30" />
              <path
                d="M119.5 52.5l-6 5.5 6 5.5"
                className="stroke-primary"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <rect x="94" y="76" width="44" height="5" rx="2.5" className="fill-foreground/20" />
              <rect x="94" y="86" width="28" height="4" rx="2" className="fill-foreground/10" />
              <text x="112" y="112" textAnchor="middle" className="fill-foreground/70" fontSize="11" fontWeight="700">
                {pack ? `+${pack.credits} Job` : '+ Job'}
              </text>
            </g>

            {/* Mũi tên đứt "chạy" sang bước thanh toán (như ADR-281/292) */}
            <path
              d="M196 75h88"
              className="stroke-foreground/30 motion-safe:animate-[match-dash_1.1s_linear_infinite]"
              strokeWidth="2.5"
              strokeDasharray="4 6"
              strokeLinecap="round"
            />
            <path d="m278 67 12 8-12 8" className="stroke-foreground/30" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />

            {/* Khung thanh toán (phải): QR mini + pill TTL 05:00 mono */}
            <rect x="310" y="26" width="112" height="98" rx="10" className="fill-card stroke-border" strokeWidth="2.5" />
            <rect x="330" y="42" width="34" height="34" rx="5" className="stroke-foreground/25" strokeWidth="2" />
            <rect x="336" y="48" width="8" height="8" className="fill-foreground/55" />
            <rect x="350" y="48" width="8" height="8" className="fill-foreground/55" />
            <rect x="336" y="62" width="8" height="8" className="fill-foreground/55" />
            <rect x="352" y="64" width="5" height="5" className="fill-primary/50" />
            <rect x="340" y="78" width="52" height="5" rx="2.5" className="fill-foreground/15" />
            <rect x="340" y="88" width="34" height="4" rx="2" className="fill-foreground/10" />
            <g className="motion-safe:animate-[match-pulse_2.2s_ease-in-out_infinite]" style={{ transformOrigin: '398px 110px' }}>
              <rect x="374" y="102" width="48" height="16" rx="8" className="fill-primary" />
              <text x="398" y="113.5" textAnchor="middle" fill="#fff" fontSize="9.5" fontWeight="700" letterSpacing="0.5">
                05:00
              </text>
            </g>

            {/* Đồng xu ₫ lơ lửng + sparkle */}
            <g className="motion-safe:animate-[match-float_2.8s_ease-in-out_infinite]" style={{ transformOrigin: '288px 40px' }}>
              <circle cx="288" cy="40" r="13" className="fill-amber-300/80 stroke-amber-500/70" strokeWidth="2" />
              <text x="288" y="45" textAnchor="middle" className="fill-amber-800" fontSize="12" fontWeight="800">
                ₫
              </text>
            </g>
            <path
              d="M452 30c.9 4.7 2.1 5.9 6.8 6.8-4.7.9-5.9 2.1-6.8 6.8-.9-4.7-2.1-5.9-6.8-6.8 4.7-.9 5.9-2.1 6.8-6.8Z"
              className="fill-amber-400 motion-safe:animate-[match-pulse_2.4s_ease-in-out_infinite]"
              style={{ transformOrigin: '452px 37px' }}
            />
          </svg>
        </div>

        <div className="px-5 pt-4 sm:px-6">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-primary">
            <TicketIcon className="size-3" aria-hidden="true" />
            Xác nhận mua gói
          </span>
          <AlertDialogTitle className="mt-2.5 text-lg leading-tight font-bold tracking-tight">
            Mua {pack ? pack.title.replace(/^Gói\s+/i, 'gói ') : 'gói này'}?
          </AlertDialogTitle>
          <AlertDialogDescription className="mt-1.5 text-[13px] leading-relaxed text-foreground/75">
            Kiểm tra lại thông tin gói trước khi sang trang thanh toán.
          </AlertDialogDescription>
        </div>

        {/* Bảng chi phí — hairline divide, KHÔNG card lồng (RESUFORGE); số liệu
            mono tabular. Giá kèm neo mua-lẻ + chip −N% cho gói featured
            (ADR-312, số thật từ packs). */}
        <dl className="mx-5 mt-3 divide-y divide-border/70 rounded-xl border border-border/70 sm:mx-6">
          <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
            <dt className="text-[13px] text-muted-foreground">Số Job thêm</dt>
            <dd className="text-[13.5px] font-semibold tabular-nums text-foreground">
              +{pack?.credits ?? 0} Job <span className="font-normal text-muted-foreground">· không hết hạn</span>
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
            <dt className="text-[13px] text-muted-foreground">Thanh toán</dt>
            <dd className="flex flex-wrap items-end justify-end gap-x-2">
              <span className="text-[20px] leading-none font-bold tracking-tight tabular-nums text-foreground">
                {pack?.priceNumber ?? '—'}
                <span className="text-[14px] leading-none">đ</span>
              </span>
              {pack?.strikePriceNumber && typeof pack.discountPct === 'number' ? (
                <span className="mb-px flex items-center gap-1.5" title={`So với mua ${pack.credits} Job theo đơn giá gói mua lẻ`}>
                  <span className="text-[12px] leading-none text-muted-foreground line-through decoration-foreground/35 tabular-nums">
                    {pack.strikePriceNumber}đ
                  </span>
                  <span className="inline-flex items-center rounded-full bg-red-600 px-1.5 py-[2px] text-[10.5px] leading-none font-bold text-white tabular-nums">
                    −{pack.discountPct}%
                  </span>
                </span>
              ) : null}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
            <dt className="text-[13px] text-muted-foreground">Đơn giá</dt>
            <dd className="text-[13.5px] tabular-nums text-foreground/85">
              {pack?.perJobLabel ?? '—'} <span className="text-muted-foreground">· đã gồm VAT</span>
            </dd>
          </div>
        </dl>

        <p className="mx-5 mt-3 flex items-start gap-2.5 rounded-xl border border-border/70 bg-muted/30 px-3.5 py-3 text-xs leading-relaxed text-muted-foreground sm:mx-6">
          <ShieldCheckIcon className="mt-px size-4 shrink-0 text-emerald-600" aria-hidden="true" />
          <span>
            <strong className="font-semibold text-foreground">Chưa trừ tiền</strong> lúc này — bạn chuyển khoản qua QR ở trang thanh toán, tự xác
            nhận trong khoảng 1 phút. Đơn được giữ <strong className="font-semibold text-foreground">5 phút</strong>.
          </span>
        </p>

        {error ? <p className="mx-5 mt-2 text-xs text-red-600 sm:mx-6">{error}</p> : null}

        <AlertDialogFooter className="mt-4 gap-2 border-t border-border px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
          <AlertDialogCancel disabled={busy} className="h-11 w-full sm:w-auto">
            Quay lại
          </AlertDialogCancel>
          <AlertDialogAction
            disabled={busy}
            onClick={(event) => {
              event.preventDefault();
              onConfirm();
            }}
            className="h-11 w-full gap-2 bg-primary text-primary-foreground shadow-[0_10px_28px_-12px_rgba(67,24,224,0.55)] hover:opacity-90 sm:w-auto"
          >
            {busy ? <LoaderCircleIcon className="size-4 animate-spin" aria-hidden="true" /> : <ArrowRightIcon className="size-4" aria-hidden="true" />}
            {busy ? 'Đang tạo đơn…' : 'Tiếp tục thanh toán'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
