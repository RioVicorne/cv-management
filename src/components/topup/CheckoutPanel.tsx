// Island thanh toán TRANG RIÊNG /checkout/:code (ADR-229, thay bước 2 của
// TopupFlow): QR VietQR + đếm ngược TTL + poll trạng thái (tái dùng
// CheckoutStatus) + nút "Hủy thanh toán" (ADR-232 — hủy đơn pending rồi về
// /upgrade từ ADR-235). Chỉ react + lucide-react (optimizeDeps — HC#15).

import { useEffect, useState } from 'react';
import { ClockIcon, LoaderCircleIcon, XCircleIcon } from 'lucide-react';
import CheckoutStatus, { type CheckoutOrderStatus } from '@/components/checkout/CheckoutStatus';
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

export interface TopupOrderView {
  code: string;
  packTitle: string;
  credits: number;
  amountVnd: number;
  amountLabel: string;
  status: CheckoutOrderStatus;
  paidAt: string | null;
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
  if (msLeft <= 0) return '0:00';
  const s = Math.floor(msLeft / 1000);
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

export default function CheckoutPanel({ order, bankName, bankAccount, accountName }: CheckoutPanelProps) {
  // Trạng thái LIVE: order.status là snapshot SSR đứng yên — poll trong
  // CheckoutStatus báo về đây (onStatusChange) để panel ẩn kịp QR/countdown/
  // nút hủy ngay khi đơn rời pending (paid/mismatch/expired), không chờ reload.
  const [liveStatus, setLiveStatus] = useState<CheckoutOrderStatus>(order.status);
  const [now, setNow] = useState(() => Date.now());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  // ADR-232: hủy đơn pending (POST /api/orders/:code/cancel) rồi về trang
  // chọn gói — đơn đã rời pending (paid/…) thì API trả 409 kèm trạng thái.
  const cancelOrder = async () => {
    if (cancelling) return;
    setCancelling(true);
    setCancelError(null);
    try {
      const res = await fetch(`/api/orders/${order.code}/cancel`, { method: 'POST' });
      if (res.ok) {
        window.location.href = '/upgrade';
        return;
      }
      const data = (await res.json().catch(() => null)) as { message?: string } | null;
      setCancelError(data?.message ?? 'Không hủy được đơn — thử lại.');
      setConfirmOpen(false); // lỗi → đóng dialog, text lỗi hiện dưới nút hủy
      setCancelling(false);
    } catch {
      setCancelError('Lỗi mạng — kiểm tra kết nối và thử lại.');
      setCancelling(false);
    }
  };

  // Đếm ngược TTL — chỉ tick khi đơn còn pending
  useEffect(() => {
    if (liveStatus !== 'pending') return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [liveStatus]);

  const expiresMs = parseUtc(order.expiresAt);
  const msLeft = expiresMs - now;
  // Chỉ được hủy khi THẬT SỰ còn hạn: countdown về 0 nhưng status DB vẫn
  // 'pending' (poll 4s chưa kịp chuyển 'expired') thì đơn đã chết — ẩn nút
  // luôn, khỏi đợi poll (owner 13-11: hết hạn thì không hiện nút hủy).
  const canCancel = liveStatus === 'pending' && msLeft > 0;
  const qrSrc =
    `https://vietqr.app/img?bank=${encodeURIComponent(bankName)}` +
    `&acc=${encodeURIComponent(bankAccount)}&amount=${order.amountVnd}` +
    `&des=${encodeURIComponent(order.code)}&template=compact`;

  return (
    <div className={`flex flex-col gap-4 ${liveStatus === 'paid' ? '' : 'mx-auto w-full max-w-2xl'}`}>
      {liveStatus !== 'paid' && (
        <div className="border-b border-border pb-4">
          <p className="font-mono text-[11px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">Thanh toán</p>
          <h1 className="mt-1 text-[22px] font-bold leading-7 tracking-[-0.02em]">Hoàn tất đơn {order.code}</h1>
          {/* P0-2 (run-6): danh tính cửa hàng cạnh tên chủ TK cá nhân — người
              mua lần đầu cần biết mình đang trả cho AI nào */}
          <p className="mt-1 text-[12.5px] text-muted-foreground">
            Cửa hàng <strong className="font-semibold text-foreground">Việc Nhanh AI</strong> (viecnhanhai.com) · thanh toán qua VietQR/{bankName}
          </p>
        </div>
      )}
      {liveStatus !== 'paid' && <div className="border-b border-border pb-4">
        <h2 className="text-[18px] font-bold tracking-[-0.01em]">
          {order.packTitle} <span className="text-muted-foreground">·</span> {order.credits} lượt việc
        </h2>
        <p className="mt-0.5 text-2xl font-bold tracking-[-0.02em]">{order.amountLabel}</p>
        {liveStatus === 'pending' && (
          <p
            className={`mt-2 inline-flex items-center gap-1.5 text-xs font-medium tabular-nums ${
              msLeft > 0 ? 'text-muted-foreground' : 'text-amber-600'
            }`}
          >
            <ClockIcon size={13} aria-hidden="true" />
            {msLeft > 0
              ? `Đơn giữ hiệu lực còn ${formatCountdown(msLeft)}`
              : 'Đơn đã quá 5 phút — tạo đơn mới nếu chưa chuyển khoản'}
          </p>
        )}
        {liveStatus === 'pending' && (
          <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
            Sắp hết giờ mà đã chuyển khoản? Không sao — tiền của bạn vẫn được đối soát, không mất.
          </p>
        )}
      </div>}

      {/* QR chỉ còn ý nghĩa khi đơn chờ tiền — đã paid/mismatch/expired thì ẩn
          hẳn (tránh quét lại gây giao dịch trùng). */}
      {liveStatus === 'pending' && (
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
      )}

      <CheckoutStatus
        code={order.code}
        initialStatus={order.status}
        amountVnd={order.amountVnd}
        credits={order.credits}
        amountLabel={order.amountLabel}
        bankName={bankName}
        bankAccount={bankAccount}
        accountName={accountName}
        packTitle={order.packTitle}
        initialPaidAt={order.paidAt}
        onStatusChange={setLiveStatus}
      />

      {canCancel && (
        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={() => setConfirmOpen(true)}
            disabled={cancelling}
            className="inline-flex h-9 items-center justify-center gap-1.5 self-start rounded-md border border-red-200 px-3.5 text-xs font-semibold text-red-600 transition-colors hover:bg-red-50 disabled:opacity-60"
          >
            {cancelling ? <LoaderCircleIcon size={14} className="animate-spin" /> : null}
            Hủy thanh toán
          </button>
          {cancelError ? <p className="text-xs text-red-600">{cancelError}</p> : null}

          {/* Xác nhận trước khi hủy (owner: chống click nhầm) — idiom AlertDialog */}
          <AlertDialog open={confirmOpen} onOpenChange={(open) => !cancelling && setConfirmOpen(open)}>
            <AlertDialogContent className="max-w-md gap-6 rounded-2xl p-6 shadow-xl">
              <AlertDialogHeader className="items-center gap-3 text-center">
                <AlertDialogTitle className="text-lg tracking-tight">Hủy đơn {order.code}?</AlertDialogTitle>
                <AlertDialogDescription className="max-w-[40ch] text-sm leading-relaxed">
                  Đơn sẽ kết thúc ngay và bạn không bị trừ gì. Nếu đã chuyển khoản, đội ngũ đối soát và xử lý — bạn
                  cũng có thể tạo đơn mới bất cứ lúc nào.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter className="grid grid-cols-2 gap-3 sm:grid-cols-2 sm:justify-stretch">
                <AlertDialogCancel className="w-full" disabled={cancelling}>
                  Giữ đơn
                </AlertDialogCancel>
                <AlertDialogAction
                  onClick={(event) => {
                    event.preventDefault(); // giữ dialog khi đang gọi API
                    cancelOrder();
                  }}
                  disabled={cancelling}
                  className="w-full gap-2 border border-destructive/25 bg-destructive/10 text-destructive shadow-none hover:bg-destructive/20"
                >
                  {cancelling ? <LoaderCircleIcon size={16} className="animate-spin" /> : <XCircleIcon className="size-4" />}
                  {cancelling ? 'Đang hủy…' : 'Vẫn hủy'}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      )}

      {/* P0-2 (run-6): kênh hỗ trợ ngay trên trang tiền — tiền chưa về là lúc
          user cần giúp nhất */}
      {liveStatus !== 'paid' && (
        <p className="text-center text-xs text-muted-foreground">
          Cần giúp? Gửi email{' '}
          <a href="mailto:support@viecnhanhai.com" className="font-medium text-foreground underline underline-offset-2 hover:text-primary">
            support@viecnhanhai.com
          </a>{' '}
          kèm mã đơn — phản hồi trong giờ hành chính.
        </p>
      )}
    </div>
  );
}
