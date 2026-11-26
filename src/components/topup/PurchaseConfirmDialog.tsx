import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { ArrowRightIcon, LoaderCircleIcon, ShieldCheckIcon } from 'lucide-react';
import type { RefObject } from 'react';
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
  /** Nút "Mua gói…" đã mở dialog — đóng rồi thì focus quay về nút đó. */
  returnFocusTo?: RefObject<HTMLButtonElement | null>;
}

// Dialog xác nhận TRƯỚC khi tạo đơn mua gói (ADR-331): bấm "Mua gói" trên card
// không POST ngay mà mở dialog này — bộc lộ đủ chi phí trước khi chốt
// (RESUFORGE honest): +N Job · giá đã gồm VAT · đơn giá — và đặt kỳ vọng đúng
// cơ chế thanh toán: CHƯA trừ tiền, QR tự xác nhận ~1 phút, đơn giữ 5 phút.
// ADR-354: trình bày lại cho đồng bộ với /upgrade v2 — bỏ hero gradient + eyebrow
// chip, giữ minh họa PHẲNG "vé +N Job → khung QR + pill 05:00" (vẫn kể đúng cơ
// chế: xác nhận xong mới sang bước chuyển khoản — ADR-230); thêm dòng "Dự kiến
// đủ thêm" theo nhịp dùng; nút xác nhận là pill gradient (ADR-348/350).
// ADR-345: chỉ hiện giá bán thật của gói — không giá gạch, không chip −N%.
export default function PurchaseConfirmDialog({ open, onOpenChange, pack, busy, onConfirm, error, returnFocusTo }: PurchaseConfirmDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={(next) => (!busy || !next ? onOpenChange(next) : undefined)}>
      <AlertDialogContent
        className="gap-0 overflow-hidden rounded-xl p-0 shadow-xl"
        // Dialog này điều khiển bằng `open`, không có AlertDialogTrigger — Radix mặc định
        // trả focus về trigger (không có) nên focus rơi về thân trang. Trả về nút đã bấm.
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocusTo?.current?.focus();
        }}
      >
        <div className="flex justify-center px-5 pt-5 sm:px-6">
          <svg
            viewBox="0 0 360 96"
            className="h-24 w-full max-w-xs"
            fill="none"
            role="img"
            aria-label="Xác nhận xong sẽ sang bước chuyển khoản QR. Đơn thanh toán được giữ 5 phút."
          >
            {/* Tấm vé gói (trái): icon vé + "+N Job" + vạch mã */}
            <rect x="24" y="24" width="120" height="48" rx="8" className="fill-indigo-50 stroke-indigo-300" strokeWidth="2" />
            <path d="M112 30v36" className="stroke-indigo-200" strokeWidth="2" strokeDasharray="3 5" />
            <g
              transform="translate(40 37) scale(0.6667)"
              className="stroke-primary"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z" />
              <path d="M13 5v2" />
              <path d="M13 17v2" />
              <path d="M13 11v2" />
            </g>
            <text x="64" y="49.5" fontSize="12" fontWeight="600" className="fill-indigo-700">
              {pack ? `+${pack.credits} Job` : '+ Job'}
            </text>
            <path d="M120 38v20M126 34v28M132 40v16" className="stroke-indigo-300" strokeWidth="2" strokeLinecap="round" />

            {/* Mũi tên đứt "chạy" sang bước thanh toán */}
            <path d="M160 48h52" className="stroke-slate-400" strokeWidth="2" strokeDasharray="4 6" strokeLinecap="round" />
            <path d="m206 42 8 6-8 6" className="stroke-slate-400" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />

            {/* Khung thanh toán (phải): QR mini + pill TTL 05:00 */}
            <rect x="228" y="16" width="120" height="64" rx="8" className="fill-card stroke-border" strokeWidth="2" />
            <rect x="240" y="28" width="12" height="12" rx="2" className="stroke-foreground" strokeWidth="2" />
            <rect x="243" y="31" width="6" height="6" className="fill-foreground" />
            <rect x="258" y="28" width="12" height="12" rx="2" className="stroke-foreground" strokeWidth="2" />
            <rect x="261" y="31" width="6" height="6" className="fill-foreground" />
            <rect x="240" y="46" width="12" height="12" rx="2" className="stroke-foreground" strokeWidth="2" />
            <rect x="243" y="49" width="6" height="6" className="fill-foreground" />
            <rect x="258" y="50" width="5" height="5" className="fill-primary" />
            <rect x="264" y="46" width="6" height="6" className="fill-foreground/55" />
            <rect x="284" y="30" width="48" height="6" rx="3" className="fill-border" />
            <rect x="284" y="42" width="32" height="4" rx="2" className="fill-muted" />
            <rect x="280" y="58" width="52" height="16" rx="8" className="fill-primary" />
            <text x="306" y="69.5" textAnchor="middle" fontSize="10" fontWeight="700" letterSpacing="0.5" className="fill-primary-foreground">
              05:00
            </text>
          </svg>
        </div>

        <div className="px-5 pt-4 sm:px-6">
          <AlertDialogTitle className="text-base leading-snug font-semibold tracking-tight">
            Mua {pack ? pack.title.replace(/^Gói\s+/i, 'gói ') : 'gói này'}?
          </AlertDialogTitle>
          <AlertDialogDescription className="mt-1 text-sm leading-relaxed text-slate-600">
            Kiểm tra lại thông tin gói trước khi sang trang thanh toán.
          </AlertDialogDescription>
        </div>

        {/* Bảng chi phí — hairline divide, KHÔNG card lồng (RESUFORGE); số liệu tabular. */}
        <dl className="mx-5 mt-4 divide-y divide-border rounded-lg border border-border sm:mx-6">
          <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
            <dt className="text-sm text-slate-500">Số Job thêm</dt>
            <dd className="text-sm font-semibold tabular-nums text-foreground">
              +{pack?.credits ?? 0} Job <span className="font-normal text-slate-500">· không hết hạn</span>
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
            <dt className="text-sm text-slate-500">Thanh toán</dt>
            <dd className="text-xl leading-none font-semibold tracking-tight tabular-nums text-foreground">
              {pack?.priceNumber ?? '—'}
              <span className="text-sm leading-none">đ</span>
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
            <dt className="text-sm text-slate-500">Đơn giá</dt>
            <dd className="text-sm font-semibold tabular-nums text-foreground">
              {pack?.perJobLabel ?? '—'} <span className="font-normal text-slate-500">· đã gồm VAT</span>
            </dd>
          </div>
          {pack?.estimateShort ? (
            <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
              <dt className="text-sm text-slate-500">Dự kiến đủ thêm</dt>
              <dd className="text-sm font-semibold tabular-nums text-foreground">{pack.estimateShort}</dd>
            </div>
          ) : null}
        </dl>

        <p className="mx-5 mt-3 flex items-start gap-2.5 rounded-lg border border-border bg-muted/30 px-3.5 py-3 text-xs leading-relaxed text-muted-foreground sm:mx-6">
          <ShieldCheckIcon className="mt-px size-4 shrink-0 text-emerald-600" aria-hidden="true" />
          <span>
            <strong className="font-semibold text-foreground">Chưa trừ tiền</strong> lúc này — bạn chuyển khoản qua QR ở trang thanh toán, tự xác
            nhận trong khoảng 1 phút. Đơn được giữ <strong className="font-semibold text-foreground">5 phút</strong>.
          </span>
        </p>

        {error ? <p className="mx-5 mt-2 text-xs text-red-600 sm:mx-6">{error}</p> : null}

        <AlertDialogFooter className="mt-5 gap-2 border-t border-border px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
          <AlertDialogCancel
            disabled={busy}
            className="h-11 w-full rounded-full border-slate-300 px-4 text-[13px] font-semibold sm:w-auto"
          >
            Quay lại
          </AlertDialogCancel>
          <AlertDialogAction
            disabled={busy}
            onClick={(event) => {
              event.preventDefault();
              onConfirm();
            }}
            className="group relative h-11 w-full gap-3 overflow-hidden rounded-full bg-gradient-to-br from-violet-600 to-indigo-700 pl-4 pr-2 text-[13px] font-semibold shadow-[0_8px_18px_-8px_rgba(79,70,229,0.6),inset_0_1px_0_rgba(255,255,255,0.25)] sm:w-auto"
          >
            {busy ? <LoaderCircleIcon className="size-4 animate-spin" aria-hidden="true" /> : null}
            {busy ? (
              'Đang tạo đơn…'
            ) : (
              <>
                <span className="relative z-10">Tiếp tục thanh toán</span>
                <span className="relative z-10 grid size-7 shrink-0 place-items-center rounded-full bg-white text-indigo-700 shadow-sm">
                  <ArrowRightIcon className="size-3.5" aria-hidden="true" />
                </span>
              </>
            )}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
