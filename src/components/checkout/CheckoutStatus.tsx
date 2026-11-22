// Island trang thanh toán (ADR-198): poll GET /api/orders/:code mỗi 4s chờ
// webhook SePay xác nhận; nút copy mã đơn / số tiền / STK (pattern TokenManager).
// Chỉ dùng react + lucide-react (đã có trong optimizeDeps.include — ADR-192).

import { useEffect, useRef, useState } from 'react';
import { CheckIcon, CircleCheckIcon, CopyIcon, LoaderCircleIcon, ReceiptTextIcon, TicketCheckIcon } from 'lucide-react';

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
  onStatusChange,
}: CheckoutStatusProps) {
  const [status, setStatus] = useState<CheckoutOrderStatus>(initialStatus);
  const [copied, setCopied] = useState<string | null>(null);
  const [paidAt, setPaidAt] = useState(initialPaidAt);
  const timerRef = useRef<number | null>(null);

  // Poll trạng thái khi còn pending — webhook SePay về trong ~vài giây sau chuyển khoản
  useEffect(() => {
    if (status !== 'pending') return;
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
  }, [code, status, onStatusChange]);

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
      <div role="status" className="checkout-enter mt-2 rounded-xl border border-border bg-card p-5 sm:p-6">
        <p className="text-[15px] font-semibold">Đơn đã hết hạn (5 phút)</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Đơn này đã quá thời hạn thanh toán. Nếu bạn đã chuyển khoản, đội ngũ sẽ đối soát và xử lý — tạo đơn mới để tiếp tục.
        </p>
        <a
          href="/upgrade"
          className="mt-4 inline-flex h-10 items-center justify-center rounded-md bg-foreground px-4 text-sm font-semibold text-background hover:opacity-90"
        >
          Tạo đơn mới
        </a>
      </div>
    );
  }

  if (status === 'cancelled') {
    // ADR-232: user tự hủy từ trang thanh toán — chưa hề chuyển tiền, khác
    // hoàn toàn mismatch (tiền về nhưng chưa khớp đơn).
    return (
      <div role="status" className="checkout-enter mt-2 rounded-xl border border-border bg-card p-5 sm:p-6">
        <p className="text-[15px] font-semibold">Đơn đã hủy</p>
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
        <p className="text-[15px] font-semibold">Đơn đã được hoàn tiền</p>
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
        <p className="text-[15px] font-semibold text-amber-800">Giao dịch chờ kiểm tra</p>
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
