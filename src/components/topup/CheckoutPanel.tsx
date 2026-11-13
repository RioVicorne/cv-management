// Island thanh toán TRANG RIÊNG /checkout/:code (ADR-229, thay bước 2 của
// TopupFlow): QR VietQR + đếm ngược TTL + poll trạng thái (tái dùng
// CheckoutStatus) + đường về /nap-viec chọn gói khác. Chỉ react +
// lucide-react (optimizeDeps — HC#15).

import { useEffect, useState } from 'react';
import { ClockIcon } from 'lucide-react';
import CheckoutStatus, { type CheckoutOrderStatus } from '@/components/checkout/CheckoutStatus';

export interface TopupOrderView {
  code: string;
  packTitle: string;
  credits: number;
  amountVnd: number;
  amountLabel: string;
  status: CheckoutOrderStatus;
  /** D1 datetime UTC "YYYY-MM-DD HH:MM:SS" hoặc ISO — parse về UTC an toàn. */
  expiresAt: string;
}

interface CheckoutPanelProps {
  order: TopupOrderView;
  bankName: string;
  bankAccount: string;
  accountName: string;
}

/** D1 datetime('now') là UTC nhưng dạng "YYYY-MM-DD HH:MM:SS" (cách trắng) —
 *  Date.parse mặc định đọc theo local timezone, phải ép về ISO + Z. */
function parseUtc(expiresAt: string): number {
  return Date.parse(expiresAt.includes('T') ? expiresAt : `${expiresAt.replace(' ', 'T')}Z`);
}

function formatCountdown(msLeft: number): string {
  if (msLeft <= 0) return '0:00:00';
  const s = Math.floor(msLeft / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

export default function CheckoutPanel({ order, bankName, bankAccount, accountName }: CheckoutPanelProps) {
  const [now, setNow] = useState(() => Date.now());

  // Đếm ngược TTL — chỉ tick khi đơn còn pending
  useEffect(() => {
    if (order.status !== 'pending') return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [order.status]);

  const expiresMs = parseUtc(order.expiresAt);
  const msLeft = expiresMs - now;
  const qrSrc =
    `https://vietqr.app/img?bank=${encodeURIComponent(bankName)}` +
    `&acc=${encodeURIComponent(bankAccount)}&amount=${order.amountVnd}` +
    `&des=${encodeURIComponent(order.code)}&template=compact`;

  return (
    <div className="flex flex-col gap-4">
      <div className="border-b border-border pb-4">
        <h2 className="text-[18px] font-bold tracking-[-0.01em]">
          {order.packTitle} <span className="text-muted-foreground">·</span> +{order.credits} việc
        </h2>
        <p className="mt-0.5 text-2xl font-bold tracking-[-0.02em]">{order.amountLabel}</p>
        {order.status === 'pending' && (
          <p
            className={`mt-2 inline-flex items-center gap-1.5 text-xs font-medium tabular-nums ${
              msLeft > 0 ? 'text-muted-foreground' : 'text-amber-600'
            }`}
          >
            <ClockIcon size={13} aria-hidden="true" />
            {msLeft > 0
              ? `Đơn giữ hiệu lực còn ${formatCountdown(msLeft)}`
              : 'Đơn đã quá 24 giờ — tạo đơn mới nếu chưa chuyển khoản'}
          </p>
        )}
      </div>

      <div className="flex flex-col items-center gap-2">
        <img
          src={qrSrc}
          alt={`QR chuyển khoản ${bankName} ${order.amountLabel} — nội dung ${order.code}`}
          width={280}
          height={280}
          className="w-full max-w-[280px] rounded-lg border border-border bg-white"
          loading="eager"
        />
        <p className="text-xs text-muted-foreground">
          Quét QR bằng app ngân hàng — số tiền &amp; nội dung tự điền sẵn
        </p>
      </div>

      <CheckoutStatus
        code={order.code}
        initialStatus={order.status}
        amountVnd={order.amountVnd}
        credits={order.credits}
        amountLabel={order.amountLabel}
        bankName={bankName}
        bankAccount={bankAccount}
        accountName={accountName}
      />

      {order.status === 'pending' && (
        <a
          href="/nap-viec"
          className="self-start text-xs font-medium text-muted-foreground underline underline-offset-2 hover:text-foreground"
        >
          ← Chọn gói khác
        </a>
      )}
    </div>
  );
}
