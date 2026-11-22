// Island thanh toán TRANG RIÊNG /checkout/:code (ADR-229, thay bước 2 của
// TopupFlow): QR VietQR + đếm ngược TTL + poll trạng thái (tái dùng
// CheckoutStatus) + nút "Hủy thanh toán" (ADR-232 — hủy đơn pending rồi về
// /upgrade từ ADR-235). Chỉ react + lucide-react (optimizeDeps — HC#15).

import { useEffect, useState } from 'react';
import { ArrowDownRightIcon, Clock3Icon, LoaderCircleIcon, ShieldCheckIcon, XCircleIcon } from 'lucide-react';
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
    <div className={`mx-auto flex w-full flex-col gap-6 ${liveStatus === 'paid' ? '' : 'max-w-6xl'}`}>
      {liveStatus !== 'paid' && (
        <header className="checkout-enter grid gap-5 border-b border-border pb-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
          <div>
            <a href="/upgrade" className="text-xs font-medium text-muted-foreground transition-colors hover:text-foreground">← Quay lại chọn gói</a>
            <p className="mt-5 font-mono text-[11px] font-medium tracking-[0.16em] text-muted-foreground uppercase">Thanh toán · {bankName}</p>
            <h1 className="mt-1 text-[26px] font-semibold leading-tight tracking-[-0.035em] sm:text-[32px]">Hoàn tất đơn {order.code}</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
              Chuyển khoản bằng QR bên dưới. Hệ thống sẽ tự xác nhận khi ngân hàng báo giao dịch.
            </p>
            <p className="mt-2 text-xs text-muted-foreground">Thanh toán cho <strong className="font-semibold text-foreground">Việc Nhanh AI</strong> · viecnhanhai.com</p>
          </div>
          <div className="flex items-center gap-2 text-xs text-muted-foreground sm:justify-end">
            <ShieldCheckIcon size={15} className="text-primary" aria-hidden="true" />
            <span>Thanh toán bảo mật qua VietQR</span>
          </div>
        </header>
      )}

      <div className={`grid gap-5 ${liveStatus === 'pending' ? 'lg:grid-cols-[minmax(0,1fr)_minmax(340px,0.82fr)] lg:items-start' : 'grid-cols-1'}`}>
        {liveStatus === 'pending' && (
          <section className="checkout-enter flex flex-col items-center gap-4 border-b border-border pb-6 lg:min-h-[560px] lg:justify-center lg:rounded-2xl lg:border lg:bg-card lg:p-8" aria-labelledby="checkout-qr-title">
            <div className="w-full max-w-sm text-left">
              <p className="font-mono text-[11px] tracking-[0.14em] text-muted-foreground uppercase">Bước 1 / 2</p>
              <h2 id="checkout-qr-title" className="mt-1 text-lg font-semibold tracking-tight">Quét mã bằng app ngân hàng</h2>
              <p className="mt-1 text-sm leading-5 text-muted-foreground">Số tiền và nội dung chuyển khoản đã được điền sẵn.</p>
            </div>
            <div className="checkout-qr-frame relative grid aspect-square w-full max-w-[340px] place-items-center overflow-hidden rounded-2xl border border-border bg-white p-3 shadow-[0_10px_34px_-24px_rgba(16,24,40,0.45)]">
              <img
                src={qrSrc}
                alt={`QR chuyển khoản ${bankName} ${order.amountLabel} — nội dung ${order.code}`}
                width={320}
                height={320}
                className="relative z-[1] w-full rounded-xl"
                loading="eager"
              />
              <span className="checkout-scan-line pointer-events-none absolute inset-x-3 z-[2] h-px bg-primary/55 shadow-[0_0_12px_2px_rgba(0,113,227,0.22)]" aria-hidden="true" />
            </div>
            <p className="inline-flex items-center gap-2 text-xs text-muted-foreground"><ArrowDownRightIcon size={14} aria-hidden="true" /> Mở ứng dụng ngân hàng và chọn quét QR</p>
          </section>
        )}

          <aside className={`checkout-enter [animation-delay:100ms] ${liveStatus === 'pending' ? 'overflow-hidden rounded-2xl border border-border bg-card' : 'w-full'}`}>
            {liveStatus === 'pending' && <>
            <div className="p-5 sm:p-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs text-muted-foreground">Tổng thanh toán</p>
                  <p className="mt-1 text-[30px] font-semibold leading-none tracking-[-0.04em] tabular-nums">{order.amountLabel}</p>
                </div>
                <div className="rounded-lg bg-primary/8 px-3 py-2 text-right">
                  <p className="text-xs font-medium text-primary">{order.credits} credit AI</p>
                  <p className="mt-0.5 max-w-28 text-[11px] text-muted-foreground">{order.packTitle}</p>
                </div>
              </div>
              <div className="mt-5 flex items-center justify-between gap-3 rounded-lg bg-muted/60 px-3.5 py-3">
                <span className="inline-flex items-center gap-2 text-xs font-medium text-muted-foreground"><Clock3Icon size={14} aria-hidden="true" /> Thời gian giữ đơn</span>
                <span className={`font-mono text-sm font-semibold tabular-nums ${msLeft > 0 ? 'text-foreground' : 'text-amber-700'}`}>
                  {msLeft > 0 ? formatCountdown(msLeft) : 'Hết hạn'}
                </span>
              </div>
              <div
                className="mt-2 h-1 overflow-hidden rounded-full bg-muted"
                role="progressbar"
                aria-label="Thời gian còn lại của đơn hàng"
                aria-valuemin={0}
                aria-valuemax={300}
                aria-valuenow={Math.max(0, Math.min(300, Math.ceil(msLeft / 1000)))}
              >
                <div className="h-full origin-left rounded-full bg-primary transition-transform duration-1000 ease-linear" style={{ transform: `scaleX(${Math.max(0, Math.min(1, msLeft / 300_000))})` }} />
              </div>
              <p className="mt-2 text-[11px] leading-4 text-muted-foreground">Chuyển khoản sau khi hết giờ? Tiền vẫn được đối soát, không bị mất.</p>
            </div>
            <div className="border-t border-border px-5 pb-5 pt-4 sm:px-6 sm:pb-6">
              <p className="mb-1 font-mono text-[11px] tracking-[0.14em] text-muted-foreground uppercase">Bước 2 / 2 · Thông tin nhận tiền</p>
              {canCancel && (
                <div className="mt-4 border-t border-border pt-4">
                  <button
                    type="button"
                    onClick={() => setConfirmOpen(true)}
                    disabled={cancelling}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60"
                  >
                    {cancelling ? <LoaderCircleIcon size={14} className="animate-spin" /> : null}
                    Hủy đơn thanh toán
                  </button>
                  {cancelError ? <p role="alert" className="mt-2 text-xs text-red-600">{cancelError}</p> : null}
                </div>
              )}
            </div>
            </>}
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
          </aside>
      </div>

      {canCancel && (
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
      )}

      {/* P0-2 (run-6): kênh hỗ trợ ngay trên trang tiền — tiền chưa về là lúc
          user cần giúp nhất */}
      {liveStatus !== 'paid' && (
        <p className="text-left text-xs text-muted-foreground">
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
