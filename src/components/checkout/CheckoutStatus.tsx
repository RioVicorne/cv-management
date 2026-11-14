// Island trang thanh toán (ADR-198): poll GET /api/orders/:code mỗi 4s chờ
// webhook SePay xác nhận; nút copy mã đơn / số tiền / STK (pattern TokenManager).
// Chỉ dùng react + lucide-react (đã có trong optimizeDeps.include — ADR-192).

import { useEffect, useRef, useState } from 'react';
import { CheckIcon, CircleCheckIcon, CopyIcon, LoaderCircleIcon } from 'lucide-react';

export type CheckoutOrderStatus = 'pending' | 'paid' | 'mismatch' | 'cancelled' | 'expired';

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
        className="flex shrink-0 items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted"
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
  onStatusChange,
}: CheckoutStatusProps) {
  const [status, setStatus] = useState<CheckoutOrderStatus>(initialStatus);
  const [copied, setCopied] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  // Poll trạng thái khi còn pending — webhook SePay về trong ~vài giây sau chuyển khoản
  useEffect(() => {
    if (status !== 'pending') return;
    const tick = async () => {
      try {
        const res = await fetch(`/api/orders/${code}`, { headers: { Accept: 'application/json' } });
        if (!res.ok) return;
        const data = (await res.json()) as { status?: CheckoutOrderStatus };
        if (data.status && data.status !== 'pending') {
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
      <div className="mt-6 rounded-lg border border-emerald-200 bg-emerald-50 p-5">
        <p className="flex items-center gap-2 text-[15px] font-semibold text-emerald-800">
          <CircleCheckIcon size={18} aria-hidden="true" />
          Đã thanh toán thành công
        </p>
        <p className="mt-1 text-sm text-emerald-700">+{credits} việc đã được cộng vào tài khoản của bạn.</p>
        <a
          href="/dashboard"
          className="mt-4 inline-flex h-10 items-center justify-center rounded-md bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700"
        >
          Về Dashboard
        </a>
      </div>
    );
  }

  if (status === 'expired') {
    return (
      <div className="mt-6 rounded-lg border border-border bg-muted/30 p-5">
        <p className="text-[15px] font-semibold">Đơn đã hết hạn (5 phút)</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Đơn này đã quá thời hạn thanh toán. Nếu bạn đã chuyển khoản, đội ngũ sẽ đối soát và xử lý — tạo đơn mới để tiếp tục.
        </p>
        <a
          href="/nap-viec"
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
      <div className="mt-6 rounded-lg border border-border bg-muted/30 p-5">
        <p className="text-[15px] font-semibold">Đơn đã hủy</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Bạn đã hủy đơn này và chưa bị trừ gì. Nếu thực tế đã chuyển khoản, đội ngũ đối soát và xử lý — tạo đơn mới
          để tiếp tục.
        </p>
        <a
          href="/nap-viec"
          className="mt-3 inline-flex h-9 items-center rounded-md bg-foreground px-4 text-xs font-semibold text-background"
        >
          Chọn gói lại
        </a>
      </div>
    );
  }

  if (status === 'mismatch') {
    return (
      <div className="mt-6 rounded-lg border border-amber-200 bg-amber-50 p-5">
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
      <div className="mt-6 flex items-center gap-2 text-sm text-muted-foreground">
        <LoaderCircleIcon size={16} className="animate-spin" />
        Đang chờ chuyển khoản — trang tự cập nhật khi nhận được tiền…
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
