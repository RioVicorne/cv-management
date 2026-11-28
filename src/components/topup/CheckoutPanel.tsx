// Island thanh toán TRANG RIÊNG /checkout/:code (ADR-229, thay bước 2 của
// TopupFlow): QR VietQR + đếm ngược TTL + poll trạng thái (tái dùng
// CheckoutStatus) + nút "Hủy thanh toán" (ADR-232 — hủy đơn pending rồi về
// /upgrade từ ADR-235). Chỉ react + lucide-react (optimizeDeps — HC#15).

import { useEffect, useState } from 'react';
import { Clock3Icon, LoaderCircleIcon, XCircleIcon } from 'lucide-react';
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
  /** Mốc thời gian (ms) của SERVER lúc render HTML — ADR-356. */
  serverNow: number;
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

export default function CheckoutPanel({ order, bankName, bankAccount, accountName, serverNow }: CheckoutPanelProps) {
  // Trạng thái LIVE: order.status là snapshot SSR đứng yên — poll trong
  // CheckoutStatus báo về đây (onStatusChange) để panel ẩn kịp QR/countdown/
  // nút hủy ngay khi đơn rời pending (paid/mismatch/expired), không chờ reload.
  const [liveStatus, setLiveStatus] = useState<CheckoutOrderStatus>(order.status);
  // ADR-356: lần render đầu (server VÀ lúc hydrate ở trình duyệt) dùng ĐÚNG mốc
  // `serverNow` trong props → ra cùng một chữ đếm ngược, mức thanh, nút hủy. Nếu
  // trình duyệt tự lấy Date.now() thì lệch với HTML của server (mỗi lần hydrate
  // chậm hơn render vài trăm ms) → React báo lỗi hydration và vẽ lại cả panel.
  // Đồng hồ thật chỉ bắt đầu chạy sau khi mount (useEffect bên dưới).
  const [now, setNow] = useState(serverNow);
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

  // Đếm ngược TTL — chỉ tick khi đơn còn pending. Sync với đồng hồ thật ngay sau
  // mount (mốc server đã cũ một nhịp kể từ lúc render HTML), rồi mỗi giây.
  useEffect(() => {
    if (liveStatus !== 'pending') return;
    setNow(Date.now());
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [liveStatus]);

  const expiresMs = parseUtc(order.expiresAt);
  const msLeft = expiresMs - now;
  // Khi TTL kết thúc, đổi UI sang trạng thái hết hạn ngay cả khi poll API chưa
  // kịp cập nhật D1 — tránh để QR tiếp tục xuất hiện sau thời hạn thanh toán.
  const visualStatus = liveStatus === 'pending' && msLeft <= 0 ? 'expired' : liveStatus;
  // Chỉ được hủy khi THẬT SỰ còn hạn: countdown về 0 nhưng status DB vẫn
  // 'pending' (poll 4s chưa kịp chuyển 'expired') thì đơn đã chết — ẩn nút
  // luôn, khỏi đợi poll (owner 13-11: hết hạn thì không hiện nút hủy).
  const canCancel = liveStatus === 'pending' && msLeft > 0;
  const qrSrc =
    `https://vietqr.app/img?bank=${encodeURIComponent(bankName)}` +
    `&acc=${encodeURIComponent(bankAccount)}&amount=${order.amountVnd}` +
    `&des=${encodeURIComponent(order.code)}&template=compact`;

  return (
    <div className={`mx-auto flex w-full flex-col gap-6 ${visualStatus === 'expired' ? 'flex-1 ' : ''}${visualStatus === 'paid' || visualStatus === 'expired' ? '' : 'max-w-6xl'}`}>
      <div className={`grid grid-cols-[minmax(0,1fr)] gap-5 ${visualStatus === 'pending' ? 'lg:grid-cols-[minmax(0,1fr)_minmax(340px,0.82fr)] lg:items-start' : ''} ${visualStatus === 'expired' ? 'flex-1' : ''}`}>
        {visualStatus === 'pending' && (
          <section className="checkout-enter flex flex-col items-center gap-3 border-b border-border pb-6 lg:min-h-[520px] lg:justify-center lg:rounded-2xl lg:border lg:bg-card lg:p-8" aria-labelledby="checkout-qr-title">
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
            <h1 id="checkout-qr-title" className="text-sm font-semibold">Quét QR để thanh toán</h1>
          </section>
        )}

          <aside className={`checkout-enter flex min-w-0 w-full flex-col [animation-delay:100ms] ${visualStatus === 'pending' ? 'overflow-hidden rounded-2xl border border-border bg-card' : ''}`}>
            {visualStatus === 'pending' && (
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
              <p className="mt-2 text-[11px] leading-4 text-muted-foreground">Đơn hết hạn sau 5 phút. Nếu bạn đã chuyển tiền, đội ngũ sẽ kiểm tra giao dịch và xử lý.</p>
            </div>
            )}
            <div className={`${visualStatus === 'pending' ? 'border-t border-border px-5 pb-5 pt-4 sm:px-6 sm:pb-6' : ''} ${visualStatus === 'expired' ? 'flex flex-1 flex-col' : ''} min-w-0`}>
              {visualStatus === 'pending' && <p className="mb-1 font-mono text-[11px] tracking-[0.14em] text-muted-foreground uppercase">Thông tin nhận tiền</p>}
              <CheckoutStatus
                code={order.code}
                initialStatus={visualStatus}
                amountVnd={order.amountVnd}
                credits={order.credits}
                amountLabel={order.amountLabel}
                bankName={bankName}
                bankAccount={bankAccount}
                accountName={accountName}
                packTitle={order.packTitle}
                initialPaidAt={order.paidAt}
                pollWhileLocallyExpired={visualStatus === 'expired' && liveStatus === 'pending'}
                onStatusChange={setLiveStatus}
              />
              {canCancel && (
                <div className="mt-5 border-t border-border pt-4">
                  <button
                    type="button"
                    onClick={() => setConfirmOpen(true)}
                    disabled={cancelling}
                    className="group flex min-h-12 w-full items-center justify-between gap-3 rounded-lg border border-destructive/20 bg-destructive/[0.035] px-3.5 py-2.5 text-left transition-[background-color,border-color,transform] duration-150 hover:border-destructive/35 hover:bg-destructive/[0.07] active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-destructive disabled:opacity-60"
                  >
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold text-destructive">Hủy đơn thanh toán</span>
                      <span className="mt-0.5 block text-[11px] text-muted-foreground">Đóng đơn đang chờ chuyển khoản</span>
                    </span>
                    <span className="grid size-8 shrink-0 place-items-center rounded-md bg-destructive/10 text-destructive transition-transform duration-150 group-hover:scale-105" aria-hidden="true">
                      {cancelling ? <LoaderCircleIcon size={16} className="animate-spin" /> : <XCircleIcon size={16} />}
                    </span>
                  </button>
                  {cancelError ? <p role="alert" className="mt-2 text-xs text-red-600">{cancelError}</p> : null}
                </div>
              )}
            </div>
          </aside>
      </div>

      {canCancel && (
          <AlertDialog open={confirmOpen} onOpenChange={(open) => !cancelling && setConfirmOpen(open)}>
            <AlertDialogContent className="max-h-[min(90dvh,44rem)] max-w-lg gap-5 overflow-y-auto rounded-2xl p-5 shadow-xl sm:p-6">
              <AlertDialogHeader className="items-stretch gap-4 text-left">
                <div className="rounded-xl border border-border bg-muted/35 px-4 py-3">
                  <svg viewBox="0 0 280 118" role="img" aria-labelledby="cancel-visual-title cancel-visual-desc" className="mx-auto block h-auto w-full max-w-[280px]">
                    <title id="cancel-visual-title">Minh họa đóng đơn thanh toán</title>
                    <desc id="cancel-visual-desc">Phiếu chuyển khoản được dừng trước khi hoàn tất.</desc>
                    <rect x="18" y="15" width="104" height="86" rx="10" fill="var(--card)" stroke="var(--border)" />
                    <rect x="29" y="26" width="28" height="28" rx="4" fill="var(--muted)" />
                    <path d="M34 31h7v7h-7zM45 31h7v7h-7zM34 42h7v7h-7z" fill="var(--foreground)" opacity=".72" />
                    <path d="M66 31h43M66 40h32M29 65h80M29 74h54" stroke="var(--muted-foreground)" strokeWidth="3" strokeLinecap="round" opacity=".5" />
                    <path d="M128 58h40" stroke="var(--destructive)" strokeWidth="2" strokeDasharray="5 5" className="motion-safe:animate-[match-dash_900ms_linear_infinite]" />
                    <circle cx="202" cy="58" r="29" fill="var(--destructive)" opacity=".11" />
                    <circle cx="202" cy="58" r="21" fill="var(--card)" stroke="var(--destructive)" strokeWidth="1.5" />
                    <path d="m195 51 14 14m0-14-14 14" stroke="var(--destructive)" strokeWidth="2.5" strokeLinecap="round" className="motion-safe:animate-[checkout-check_350ms_cubic-bezier(0.16,1,0.3,1)_both]" />
                    <path d="M174 91h56" stroke="var(--destructive)" strokeWidth="2" strokeLinecap="round" opacity=".3" />
                  </svg>
                  <p className="mt-1 text-center font-mono text-[10px] tracking-[0.12em] text-muted-foreground uppercase">Đơn {order.code} · trạng thái sẽ kết thúc</p>
                </div>
                <div>
                  <AlertDialogTitle className="text-lg tracking-tight">Hủy đơn thanh toán?</AlertDialogTitle>
                  <AlertDialogDescription className="mt-2 text-sm leading-relaxed">
                    Đơn đang chờ sẽ được đóng và không ghi nợ Job. Nếu bạn đã chuyển tiền, giao dịch vẫn được đối soát và đội ngũ sẽ xử lý.
                  </AlertDialogDescription>
                </div>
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
                  className="w-full gap-2 border border-destructive bg-destructive text-destructive-foreground shadow-none hover:bg-destructive/90"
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
      {visualStatus !== 'paid' && visualStatus !== 'expired' && (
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
