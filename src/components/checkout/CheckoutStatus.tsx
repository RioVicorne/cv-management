// Island trang thanh toán (ADR-198): poll GET /api/orders/:code mỗi 4s chờ
// webhook SePay xác nhận; nút copy mã đơn / số tiền / STK (pattern TokenManager).
// Chỉ dùng react + lucide-react (đã có trong optimizeDeps.include — ADR-192).

import { useEffect, useRef, useState } from 'react';
import { ArrowRightIcon, CheckIcon, CircleCheckIcon, CopyIcon, LoaderCircleIcon, MailIcon, ReceiptTextIcon, TicketCheckIcon } from 'lucide-react';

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
    return (
      <div role="status" className="checkout-enter mt-2 grid min-w-0 overflow-hidden rounded-2xl border border-amber-200 bg-card sm:grid-cols-[minmax(200px,0.78fr)_minmax(0,1.22fr)]">
        <div className="relative grid min-h-36 place-items-center overflow-hidden bg-amber-50/75 p-5 sm:min-h-[250px]">
          <svg viewBox="0 0 240 150" aria-hidden="true" className="h-auto w-full max-w-[220px]">
            <rect x="24" y="18" width="118" height="112" rx="12" fill="var(--card)" stroke="var(--border)" />
            <rect x="40" y="34" width="38" height="38" rx="6" fill="var(--muted)" />
            <path d="M47 41h10v10H47zM62 41h9v9h-9zM47 56h10v10H47z" fill="var(--muted-foreground)" opacity=".72" />
            <path d="M87 43h38M87 54h28M40 88h86M40 99h68" stroke="var(--muted-foreground)" strokeWidth="4" strokeLinecap="round" opacity=".4" />
            <path d="M140 86h26" stroke="oklch(0.65 0.14 75)" strokeWidth="2" strokeDasharray="4 5" className="motion-safe:animate-[match-dash_900ms_linear_infinite]" />
            <circle cx="181" cy="86" r="34" fill="oklch(0.93 0.06 80)" />
            <circle cx="181" cy="86" r="26" fill="var(--card)" stroke="oklch(0.65 0.14 75)" strokeWidth="2" />
            <path d="M181 69v18l12 7" fill="none" stroke="oklch(0.52 0.12 65)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M170 112h22" stroke="oklch(0.65 0.14 75)" strokeWidth="3" strokeLinecap="round" opacity=".55" />
          </svg>
          <span className="absolute bottom-3 rounded-full border border-amber-200 bg-card/90 px-2.5 py-1 font-mono text-[10px] font-medium tracking-wide text-amber-800">HẾT 05:00</span>
        </div>
        <div className="flex min-w-0 flex-col justify-center gap-3 p-5 sm:p-7">
          <p className="font-mono text-[10px] font-semibold tracking-[0.14em] text-amber-800 uppercase">Trạng thái thanh toán</p>
          <h1 className="text-lg font-semibold tracking-tight">Đơn đã hết hạn</h1>
          <p className="text-sm leading-6 text-muted-foreground">
            Đơn được giữ trong 5 phút. Nếu bạn đã chuyển tiền, đừng tạo đơn khác vội — gửi mã đơn để đội ngũ kiểm tra giao dịch trước.
          </p>
          <p className="w-fit rounded-md bg-muted px-2.5 py-1.5 font-mono text-xs font-semibold tracking-wide">{code}</p>
          <div className="mt-1 flex flex-col gap-2 sm:flex-row">
            <a
              href="/upgrade"
              className="group inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition-[background-color,transform] duration-150 hover:bg-primary/90 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              Tạo đơn mới <ArrowRightIcon size={15} className="transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
            </a>
            <a
              href={`mailto:support@viecnhanhai.com?subject=${encodeURIComponent(`Kiểm tra đơn ${code}`)}`}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border px-4 text-sm font-medium transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <MailIcon size={15} aria-hidden="true" /> Liên hệ hỗ trợ
            </a>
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
