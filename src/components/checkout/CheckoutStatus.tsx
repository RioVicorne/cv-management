// Island trang thanh toán (ADR-198): poll GET /api/orders/:code mỗi 4s chờ
// webhook SePay xác nhận; nút copy mã đơn / số tiền / STK (pattern TokenManager).
// Chỉ dùng react + lucide-react (đã có trong optimizeDeps.include — ADR-192).

import { useEffect, useRef, useState } from 'react';
import { ArrowRightIcon, BanknoteIcon, CalendarClockIcon, CheckIcon, CircleCheckIcon, CopyIcon, LoaderCircleIcon, MailIcon, ReceiptTextIcon, ShieldCheckIcon, TicketCheckIcon } from 'lucide-react';

export type CheckoutOrderStatus = 'pending' | 'paid' | 'mismatch' | 'cancelled' | 'expired' | 'refunded';

interface CopyRowProps {
  label: string;
  value: string;
  copyValue: string;
  strong?: boolean;
  copied: string | null;
  onCopy: (key: string, value: string) => void;
}

function CopyRow({ label, value, copyValue, strong, copied, onCopy }: CopyRowProps) {
  const isCopied = copied === copyValue;
  return (
    <div className="flex items-center justify-between gap-3 border-b border-border py-3">
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className={`truncate ${strong ? 'text-base font-semibold tracking-wide' : 'text-sm'}`}>{value}</p>
      </div>
      <button
        type="button"
        onClick={() => onCopy(label, copyValue)}
        className="flex min-h-9 shrink-0 items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition-[color,background-color,transform] duration-150 hover:bg-muted active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        {isCopied ? <CheckIcon size={14} className="text-emerald-600" /> : <CopyIcon size={14} />}
        {isCopied ? 'Đã copy' : 'Copy'}
      </button>
    </div>
  );
}

interface CheckoutStatusProps {
  code: string;
  initialStatus: CheckoutOrderStatus;
  amountVnd: number;
  credits: number;
  /** Nhãn hiển thị: mã tiền tả đã format "99.000 ₫". */
  amountLabel: string;
  bankName: string;
  bankAccount: string;
  accountName: string;
  packTitle: string;
  initialPaidAt: string | null;
  /** Keep polling while countdown expiry is visible locally but D1 is still pending. */
  pollWhileLocallyExpired?: boolean;
  /** Báo trạng thái mới về cha (CheckoutPanel ẩn QR/countdown/nút hủy khi
   *  rời pending — prop order.status của cha là snapshot SSR đứng yên). */
  onStatusChange?: (status: CheckoutOrderStatus) => void;
}

export default function CheckoutStatus({
  code,
  initialStatus,
  amountVnd,
  credits,
  amountLabel,
  bankName,
  bankAccount,
  accountName,
  packTitle,
  initialPaidAt,
  pollWhileLocallyExpired = false,
  onStatusChange,
}: CheckoutStatusProps) {
  const [status, setStatus] = useState<CheckoutOrderStatus>(initialStatus);
  const [copied, setCopied] = useState<string | null>(null);
  const [paidAt, setPaidAt] = useState(initialPaidAt);
  const timerRef = useRef<number | null>(null);

  // Parent may advance the visible status when the client-side TTL ends before
  // the next server poll arrives; keep this panel in sync without remounting it.
  useEffect(() => {
    setStatus(initialStatus);
  }, [initialStatus]);

  // Poll trạng thái khi còn pending — webhook SePay về trong ~vài giây sau chuyển khoản
  useEffect(() => {
    if (status !== 'pending' && !pollWhileLocallyExpired) return;
    const tick = async () => {
      try {
        const res = await fetch(`/api/orders/${code}`, { headers: { Accept: 'application/json' } });
        if (!res.ok) return;
        const data = (await res.json()) as { status?: CheckoutOrderStatus; paidAt?: string | null };
        if (data.status && data.status !== 'pending') {
          if (data.paidAt) setPaidAt(data.paidAt);
          setStatus(data.status);
          onStatusChange?.(data.status);
        }
      } catch {
        /* mạng chập chờn — vòng sau thử lại */
      }
    };
    timerRef.current = window.setInterval(tick, 4000);
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
    };
  }, [code, status, onStatusChange, pollWhileLocallyExpired]);

  const onCopy = async (_key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(value);
      window.setTimeout(() => setCopied((cur) => (cur === value ? null : cur)), 2000);
    } catch {
      /* clipboard bị chặn — bỏ qua */
    }
  };

  if (status === 'paid') {
    return (
      <div className="checkout-enter grid gap-6 py-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(320px,0.8fr)] lg:gap-10 lg:py-8">
        <section className="flex flex-col justify-center border-b border-border pb-6 sm:pb-8 lg:rounded-2xl lg:border lg:bg-card lg:p-10" aria-labelledby="checkout-success-title">
          <div className="motion-safe:animate-[checkout-check_500ms_cubic-bezier(0.16,1,0.3,1)_both] grid size-12 place-items-center rounded-full border border-emerald-200 bg-emerald-50 text-emerald-700" aria-hidden="true">
            <CircleCheckIcon size={25} strokeWidth={1.8} />
          </div>
          <p className="mt-7 text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">Giao dịch hoàn tất</p>
          <h1 id="checkout-success-title" className="mt-2 text-3xl font-semibold tracking-[-0.04em] sm:text-4xl">Thanh toán thành công</h1>
          <p className="mt-3 max-w-xl text-sm leading-6 text-muted-foreground sm:text-base">
            Giao dịch của bạn đã hoàn tất. Quyền lợi mua thêm đã được cập nhật vào tài khoản.
          </p>

          <div className="mt-8 rounded-xl border border-primary/15 bg-primary/[0.045] p-5 sm:p-6">
            <div className="flex items-start gap-4">
              <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                <TicketCheckIcon size={22} aria-hidden="true" />
              </span>
              <div>
                <p className="text-2xl font-semibold tracking-tight text-primary">+{credits} credit AI</p>
                <p className="mt-1 text-sm font-medium">đã được cộng vào tài khoản của bạn</p>
                <p className="mt-2 text-xs leading-5 text-muted-foreground">Mỗi credit dùng cho một lần chạy AI bất kỳ — quét việc hoặc tạo mới kết quả.</p>
              </div>
            </div>
          </div>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <a href="/credits" className="inline-flex min-h-11 items-center justify-center rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90">
              Quản lý Credits
            </a>
            <a href="/dashboard" className="inline-flex min-h-11 items-center justify-center rounded-lg border border-border px-5 text-sm font-semibold transition-colors hover:bg-muted">
              Về Dashboard
            </a>
          </div>
        </section>

        <section className="rounded-2xl border border-border bg-card p-5 sm:p-7" aria-labelledby="order-summary-title">
          <div className="flex items-center gap-2 text-muted-foreground">
            <ReceiptTextIcon size={17} aria-hidden="true" />
            <h3 id="order-summary-title" className="text-sm font-semibold text-foreground">Chi tiết đơn hàng</h3>
          </div>
          <div className="mt-6 flex items-end justify-between gap-4 border-b border-border pb-5">
            <div>
              <p className="text-xs text-muted-foreground">Tổng thanh toán</p>
              <p className="mt-1 text-2xl font-semibold tracking-tight">{amountLabel}</p>
            </div>
            <span className="rounded-md bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">Đã thanh toán</span>
          </div>
          <dl className="mt-2 divide-y divide-border/70">
            <div className="flex justify-between gap-4 py-3"><dt className="text-sm text-muted-foreground">Mã đơn / nội dung CK</dt><dd className="font-mono text-sm font-semibold">{code}</dd></div>
            <div className="flex justify-between gap-4 py-3"><dt className="text-sm text-muted-foreground">Gói đã mua</dt><dd className="text-right text-sm font-medium">{packTitle}</dd></div>
            <div className="flex justify-between gap-4 py-3"><dt className="text-sm text-muted-foreground">Credit nhận được</dt><dd className="text-sm font-semibold">{credits} credit</dd></div>
            <div className="flex justify-between gap-4 py-3"><dt className="text-sm text-muted-foreground">Phương thức</dt><dd className="text-right text-sm font-medium">Chuyển khoản ngân hàng</dd></div>
            {paidAt ? <div className="flex justify-between gap-4 py-3"><dt className="text-sm text-muted-foreground">Thời điểm</dt><dd className="text-right text-sm font-medium">{new Intl.DateTimeFormat('vi-VN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(paidAt.includes('T') ? paidAt : `${paidAt.replace(' ', 'T')}Z`))}</dd></div> : null}
          </dl>
        </section>
      </div>
    );
  }

  if (status === 'expired') {
    // MỘT container duy nhất (owner 22-11): nền gradient amber chính là
    // container — minh họa đồng hồ dừng 5:00 + phiếu chuyển khoản trôi bên
    // trái, nội dung tối giản bên phải (thông báo hết hạn · mã đơn · 2 hướng
    // giải quyết). Mobile stack dọc, lg hai vùng trong cùng panel.
    return (
      <div
        role="status"
        aria-labelledby="checkout-expired-title"
        className="checkout-enter relative flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-amber-200/80 bg-gradient-to-br from-amber-50 via-orange-50/70 to-rose-50/60"
      >
        {/* blob màu trang trí hai góc */}
        <div aria-hidden="true" className="pointer-events-none absolute -left-24 -top-24 size-64 rounded-full bg-orange-200/40 blur-3xl" />
        <div aria-hidden="true" className="pointer-events-none absolute -bottom-28 -right-16 size-72 rounded-full bg-rose-200/40 blur-3xl" />

        <div className="relative grid flex-1 content-center lg:grid-cols-[minmax(0,1.05fr)_minmax(340px,0.95fr)] lg:items-center lg:gap-4">
          {/* sân khấu minh họa */}
          <div className="px-4 pb-1 pt-7 sm:px-8 lg:py-10 lg:pl-10">
            <svg viewBox="0 0 520 300" role="img" aria-labelledby="expired-scene-title expired-scene-desc" className="mx-auto block h-auto w-full max-w-[560px]">
              <title id="expired-scene-title">Đồng hồ đếm ngược đã dừng</title>
              <desc id="expired-scene-desc">Phiếu chuyển khoản trôi qua đồng hồ đã hết 5 phút giữ đơn.</desc>
              <defs>
                <radialGradient id="expired-glow" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="oklch(0.92 0.09 85)" stopOpacity="0.85" />
                  <stop offset="100%" stopColor="oklch(0.92 0.09 85)" stopOpacity="0" />
                </radialGradient>
              </defs>

              {/* hào quang + tia sáng quanh đồng hồ */}
              <circle cx="225" cy="140" r="125" fill="url(#expired-glow)" />
              <path d="M225 42V28M294.3 70.7l9.9-9.9M155.7 70.7l-9.9-9.9M127 140H113M155.7 209.3l-9.9 9.9" stroke="oklch(0.8 0.12 85)" strokeWidth="3.5" strokeLinecap="round" opacity=".7" />

              {/* đồng hồ dừng ở 5:00 */}
              <circle cx="225" cy="140" r="88" fill="oklch(0.94 0.06 85)" opacity=".6" />
              <circle cx="225" cy="140" r="74" fill="var(--card)" stroke="oklch(0.68 0.14 75)" strokeWidth="5" />
              <rect x="221" y="56" width="8" height="8" rx="2" fill="oklch(0.68 0.14 75)" />
              <path d="M225 72v10M283 140h-10M225 208v-10M167 140h10" stroke="oklch(0.52 0.12 65)" strokeWidth="4" strokeLinecap="round" opacity=".85" />
              <path d="M266 99l7.1-7.1M266 181l7.1 7.1M184 181l-7.1 7.1M184 99l-7.1-7.1" stroke="oklch(0.52 0.12 65)" strokeWidth="3" strokeLinecap="round" opacity=".4" />
              <path d="M225 140V88" stroke="oklch(0.52 0.12 65)" strokeWidth="5" strokeLinecap="round" />
              <path d="M225 140l23 40" stroke="oklch(0.52 0.12 65)" strokeWidth="6.5" strokeLinecap="round" />
              <circle cx="225" cy="140" r="6" fill="oklch(0.52 0.12 65)" />

              {/* dấu hết hạn */}
              <circle cx="300" cy="68" r="15" fill="oklch(0.95 0.04 20)" stroke="oklch(0.65 0.19 25)" strokeWidth="2" className="motion-safe:animate-[checkout-check_500ms_cubic-bezier(0.16,1,0.3,1)_both]" />
              <path d="m294 62 12 12m0-12-12 12" stroke="oklch(0.55 0.19 25)" strokeWidth="3" strokeLinecap="round" />

              {/* pill HẾT 05:00 */}
              <g className="motion-safe:animate-[match-float_4.2s_ease-in-out_infinite]">
                <rect x="177" y="234" width="96" height="26" rx="13" fill="var(--card)" stroke="oklch(0.8 0.1 85)" strokeWidth="1.5" />
                <text x="225" y="251" textAnchor="middle" fontSize="11" fontWeight="700" letterSpacing="1.5" fill="oklch(0.52 0.12 65)" fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace">HẾT 05:00</text>
              </g>

              {/* nét đứt "trôi" từ phiếu về đồng hồ */}
              <path d="M352 120c-22-8-36-2-52 8" fill="none" stroke="oklch(0.68 0.14 75)" strokeWidth="2.5" strokeDasharray="5 6" className="motion-safe:animate-[match-dash_900ms_linear_infinite]" />

              {/* phiếu chuyển khoản */}
              <g className="motion-safe:animate-[match-float_3.6s_ease-in-out_infinite]">
                <ellipse cx="412" cy="182" rx="52" ry="8" fill="oklch(0.9 0.04 80)" opacity=".5" />
                <rect x="352" y="84" width="120" height="88" rx="12" fill="var(--card)" stroke="var(--border)" strokeWidth="1.5" />
                <rect x="364" y="96" width="96" height="6" rx="3" fill="oklch(0.9 0.05 85)" />
                <path d="M366 110h10v10h-10zM382 110h10v10h-10zM366 126h10v10h-10zM382 126h10v10h-10z" fill="var(--muted)" />
                <path d="M368.5 112.5h5v5h-5zM384.5 112.5h5v5h-5zM368.5 128.5h5v5h-5z" fill="var(--foreground)" opacity=".72" />
                <path d="M404 114h50M404 126h34" stroke="var(--muted-foreground)" strokeWidth="3" strokeLinecap="round" opacity=".45" />
                <path d="M364 152h96" stroke="var(--border)" strokeWidth="1.5" strokeDasharray="4 4" />
                <rect x="366" y="160" width="48" height="8" rx="4" fill="oklch(0.85 0.12 85)" />
              </g>

              {/* đồng xu */}
              <g className="motion-safe:animate-[match-float_4.8s_ease-in-out_infinite]" style={{ animationDelay: '600ms' }}>
                <circle cx="484" cy="198" r="15" fill="oklch(0.88 0.14 90)" stroke="oklch(0.72 0.15 80)" strokeWidth="2" />
                <text x="484" y="203" textAnchor="middle" fontSize="13" fontWeight="800" fill="oklch(0.55 0.13 75)">₫</text>
              </g>
              <circle cx="455" cy="230" r="10" fill="oklch(0.9 0.1 90)" stroke="oklch(0.75 0.13 80)" strokeWidth="1.5" />
              <text x="455" y="234" textAnchor="middle" fontSize="10" fontWeight="800" fill="oklch(0.6 0.12 75)">₫</text>

              {/* sparkle + chấm trang trí */}
              <path d="M0-9C1.8-2.6 2.6-1.8 9 0 2.6 1.8 1.8 2.6 0 9-1.8 2.6-2.6 1.8-9 0-2.6-1.8-1.8-2.6 0-9Z" transform="translate(140 64)" fill="oklch(0.85 0.15 95)" className="motion-safe:animate-[match-pulse_2.6s_ease-in-out_infinite]" />
              <path d="M0-9C1.8-2.6 2.6-1.8 9 0 2.6 1.8 1.8 2.6 0 9-1.8 2.6-2.6 1.8-9 0-2.6-1.8-1.8-2.6 0-9Z" transform="translate(330 48) scale(.78)" fill="oklch(0.75 0.15 30)" className="motion-safe:animate-[match-pulse_2.6s_ease-in-out_infinite]" style={{ animationDelay: '600ms' }} />
              <path d="M0-9C1.8-2.6 2.6-1.8 9 0 2.6 1.8 1.8 2.6 0 9-1.8 2.6-2.6 1.8-9 0-2.6-1.8-1.8-2.6 0-9Z" transform="translate(118 196) scale(.67)" fill="oklch(0.8 0.13 60)" className="motion-safe:animate-[match-pulse_2.6s_ease-in-out_infinite]" style={{ animationDelay: '1200ms' }} />
              <circle cx="365" cy="30" r="3" fill="oklch(0.85 0.1 85)" opacity=".8" />
              <circle cx="105" cy="120" r="2.5" fill="oklch(0.82 0.11 60)" opacity=".7" />
              <circle cx="410" cy="250" r="3" fill="oklch(0.8 0.1 30)" opacity=".7" />
            </svg>
          </div>

          {/* nội dung: thông báo · mã đơn · hướng giải quyết */}
          <div className="flex min-w-0 flex-col items-start gap-5 px-4 pb-8 pt-3 sm:px-8 sm:pb-10 lg:py-12 lg:pl-2 lg:pr-10">
            <p className="rounded-full border border-amber-300/70 bg-white/70 px-3 py-1 font-mono text-[10px] font-semibold tracking-[0.14em] text-amber-800 uppercase backdrop-blur-sm">
              Quá hạn 05:00
            </p>
            <h1 id="checkout-expired-title" className="text-3xl font-semibold tracking-[-0.04em] sm:text-4xl">Đơn đã hết hạn</h1>
            <div>
              <p className="text-sm leading-6 text-foreground/75 sm:text-base">
                Đơn thanh toán chỉ hết hiệu lực giữ chỗ sau 5 phút — bạn không mất gì:
              </p>
              <ul className="mt-3.5 flex flex-col gap-3">
                <li className="flex items-start gap-2.5">
                  <ShieldCheckIcon size={16} className="mt-0.5 shrink-0 text-amber-700" aria-hidden="true" />
                  <span className="text-sm font-medium leading-5 text-foreground/85">Không trừ tiền, không trừ credit</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <BanknoteIcon size={16} className="mt-0.5 shrink-0 text-amber-700" aria-hidden="true" />
                  <span className="text-sm font-medium leading-5 text-foreground/85">Đã chuyển trước khi hết hạn? Tiền vẫn được đối soát đầy đủ</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CalendarClockIcon size={16} className="mt-0.5 shrink-0 text-amber-700" aria-hidden="true" />
                  <span className="text-sm font-medium leading-5 text-foreground/85">Tạo đơn mới bất cứ lúc nào, quyền lợi giữ nguyên</span>
                </li>
              </ul>
            </div>

            <div className="flex w-full flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-dashed border-amber-300/80 bg-white/60 px-4 py-3 backdrop-blur-sm">
              <span className="text-xs font-medium text-muted-foreground">Mã đơn</span>
              <code className="font-mono text-base font-bold tracking-[0.08em] text-amber-900">{code}</code>
              <button
                type="button"
                onClick={() => onCopy(code, code)}
                className="ml-auto flex min-h-9 shrink-0 items-center gap-1.5 rounded-md border border-amber-200 bg-white/80 px-2.5 py-1.5 text-xs font-medium text-amber-900 transition-[background-color,transform] duration-150 hover:bg-white active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-700"
              >
                {copied === code ? <CheckIcon size={14} className="text-emerald-600" /> : <CopyIcon size={14} />}
                {copied === code ? 'Đã copy' : 'Copy'}
              </button>
            </div>

            <div className="flex w-full flex-col gap-3 sm:flex-row">
              <a
                href="/upgrade"
                className="group inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-amber-700 px-5 text-sm font-semibold text-white transition-[background-color,transform] duration-150 hover:bg-amber-800 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-700"
              >
                Tạo đơn mới <ArrowRightIcon size={15} className="transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </a>
              <a
                href={`mailto:support@viecnhanhai.com?subject=${encodeURIComponent(`Kiểm tra đơn ${code}`)}`}
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg border border-amber-200 bg-white/80 px-5 text-sm font-semibold text-amber-900 backdrop-blur-sm transition-colors hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-700"
              >
                <MailIcon size={15} aria-hidden="true" /> Kiểm tra giao dịch
              </a>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (status === 'cancelled') {
    // ADR-232: user tự hủy từ trang thanh toán — chưa hề chuyển tiền, khác
    // hoàn toàn mismatch (tiền về nhưng chưa khớp đơn).
    return (
      <div role="status" className="checkout-enter mt-2 rounded-xl border border-border bg-card p-5 sm:p-6">
        <h1 className="text-[15px] font-semibold">Đơn đã hủy</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Bạn đã hủy đơn này và chưa bị trừ gì. Nếu thực tế đã chuyển khoản, đội ngũ đối soát và xử lý — tạo đơn mới
          để tiếp tục.
        </p>
        <a
          href="/upgrade"
          className="mt-3 inline-flex h-9 items-center rounded-md bg-foreground px-4 text-xs font-semibold text-background"
        >
          Chọn gói lại
        </a>
      </div>
    );
  }

  if (status === 'refunded') {
    // ADR-299: admin hoàn tiền đơn đã paid — credit đã trừ lại, hướng dẫn
    // liên hệ hỗ trợ nếu có thắc mắc.
    return (
      <div role="status" className="checkout-enter mt-2 rounded-xl border border-border bg-card p-5 sm:p-6">
        <h1 className="text-[15px] font-semibold">Đơn đã được hoàn tiền</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Đơn này đã được hoàn tiền và số credit tương ứng đã được trừ khỏi tài khoản. Nếu bạn có thắc mắc, liên hệ hỗ
          trợ — tạo đơn mới để mua lại khi cần.
        </p>
        <a
          href="/upgrade"
          className="mt-3 inline-flex h-9 items-center rounded-md bg-foreground px-4 text-xs font-semibold text-background"
        >
          Mua lại gói
        </a>
      </div>
    );
  }

  if (status === 'mismatch') {
    return (
      <div role="status" className="checkout-enter mt-2 rounded-xl border border-amber-200 bg-amber-50 p-5 sm:p-6">
        <h1 className="text-[15px] font-semibold text-amber-800">Giao dịch chờ kiểm tra</h1>
        <p className="mt-1 text-sm text-amber-700">
          Chúng tôi nhận được chuyển khoản của bạn nhưng chưa khớp hoàn toàn với đơn — đội ngũ sẽ kiểm tra và kích hoạt trong
          ít phút.
        </p>
      </div>
    );
  }

  return (
    <div>
      <div role="status" className="checkout-enter mt-2 flex items-center gap-2 text-sm text-muted-foreground">
        <span className="relative grid size-5 place-items-center" aria-hidden="true">
          <span className="absolute size-4 rounded-full bg-primary/15 motion-safe:animate-[checkout-pulse_1.8s_ease-out_infinite]" />
          <LoaderCircleIcon size={14} className="relative text-primary" />
        </span>
        Đang chờ chuyển khoản · tự cập nhật khi nhận được tiền
      </div>

      <div className="mt-3">
        <CopyRow label="Nội dung chuyển khoản (quan trọng nhất)" value={code} copyValue={code} strong copied={copied} onCopy={onCopy} />
        <CopyRow label="Số tiền" value={amountLabel} copyValue={String(amountVnd)} strong copied={copied} onCopy={onCopy} />
        <CopyRow label={`Tài khoản ${bankName}`} value={bankAccount} copyValue={bankAccount} copied={copied} onCopy={onCopy} />
        {accountName ? <CopyRow label="Chủ tài khoản" value={accountName} copyValue={accountName} copied={copied} onCopy={onCopy} /> : null}
      </div>
    </div>
  );
}
