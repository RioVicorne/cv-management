// Island "Nạp việc" (ADR-223): 2 bước trên 1 trang — (1) chọn gói + tạo đơn
// (POST /api/orders — đơn chỉ tạo khi user bấm, TTL 24h chạy từ ý định thật),
// (2) QR VietQR + đếm ngược TTL + poll trạng thái (tái dùng CheckoutStatus).
// Đơn pending (SSR hoặc tạo trong phiên) hiện ở bước 1 để "Tiếp tục" — không
// đẻ đơn rác. Chỉ dùng react + lucide-react (đã trong optimizeDeps — HC#15).

import { useEffect, useMemo, useState } from 'react';
import { ArrowRightIcon, ClockIcon, LoaderCircleIcon } from 'lucide-react';
import CheckoutStatus, { type CheckoutOrderStatus } from '@/components/checkout/CheckoutStatus';

export interface TopupPackView {
  id: string;
  title: string;
  tagline: string;
  credits: number;
  amountLabel: string;
}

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

interface TopupFlowProps {
  packs: TopupPackView[];
  preselectPackId: string | null;
  /** ?code= — vào thẳng bước thanh toán (deep link / tiếp tục đơn). */
  initialOrder: TopupOrderView | null;
  pendingOrders: TopupOrderView[];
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

export default function TopupFlow({
  packs,
  preselectPackId,
  initialOrder,
  pendingOrders,
  bankName,
  bankAccount,
  accountName,
}: TopupFlowProps) {
  const [selectedPackId, setSelectedPackId] = useState<string>(
    preselectPackId && packs.some((p) => p.id === preselectPackId) ? preselectPackId : (packs[0]?.id ?? '')
  );
  const [order, setOrder] = useState<TopupOrderView | null>(initialOrder);
  // Đơn tạo trong phiên — khi quay lại bước chọn vẫn thấy để tiếp tục
  const [sessionPending, setSessionPending] = useState<TopupOrderView[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  // Đếm ngược TTL — chỉ tick khi đang ở bước thanh toán
  useEffect(() => {
    if (!order) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [order]);

  const pending = useMemo(() => {
    const seen = new Set(sessionPending.map((o) => o.code));
    return [...sessionPending, ...pendingOrders.filter((o) => !seen.has(o.code))];
  }, [sessionPending, pendingOrders]);

  const createOrder = async () => {
    if (busy || !selectedPackId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ packId: selectedPackId }),
      });
      const data = (await res.json().catch(() => null)) as {
        code?: string;
        packId?: string;
        credits?: number;
        amountVnd?: number;
        expiresAt?: string;
        message?: string;
      } | null;
      if (!res.ok || !data?.code || !data.expiresAt) {
        setError(data?.message ?? 'Không tạo được đơn — thử lại sau ít phút.');
        return;
      }
      const pack = packs.find((p) => p.id === data.packId);
      setOrder({
        code: data.code,
        packTitle: pack?.title ?? 'Gói việc',
        credits: data.credits ?? 0,
        amountVnd: data.amountVnd ?? 0,
        amountLabel: pack?.amountLabel ?? `${data.amountVnd ?? 0}đ`,
        status: 'pending',
        expiresAt: data.expiresAt,
      });
    } catch {
      setError('Lỗi mạng — kiểm tra kết nối và thử lại.');
    } finally {
      setBusy(false);
    }
  };

  // ---- Bước 2: thanh toán đơn hiện tại ----
  if (order) {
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
          <p
            className={`mt-2 inline-flex items-center gap-1.5 text-xs font-medium tabular-nums ${
              msLeft > 0 ? 'text-muted-foreground' : 'text-amber-600'
            }`}
          >
            <ClockIcon size={13} aria-hidden="true" />
            {msLeft > 0 ? `Đơn giữ hiệu lực còn ${formatCountdown(msLeft)}` : 'Đơn đã quá 24 giờ — tạo đơn mới nếu chưa chuyển khoản'}
          </p>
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
          <p className="text-xs text-muted-foreground">Quét QR bằng app ngân hàng — số tiền &amp; nội dung tự điền sẵn</p>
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
          <button
            type="button"
            onClick={() => {
              setSessionPending((prev) => (prev.some((o) => o.code === order.code) ? prev : [order, ...prev]));
              setOrder(null);
              setNow(Date.now());
            }}
            className="self-start text-xs font-medium text-muted-foreground underline underline-offset-2 hover:text-foreground"
          >
            ← Chọn gói khác / xem đơn chờ
          </button>
        )}
      </div>
    );
  }

  // ---- Bước 1: chọn gói + đơn chờ thanh toán ----
  return (
    <div className="flex flex-col gap-6">
      {pending.length > 0 && (
        <section>
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Đơn chờ thanh toán</p>
          <ul className="mt-2">
            {pending.map((o) => (
              <li key={o.code} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border py-2.5 last:border-b-0">
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">
                    {o.packTitle} · +{o.credits} việc
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    Mã {o.code} · {o.amountLabel}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setOrder(o);
                    setNow(Date.now());
                  }}
                  className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-border px-3 text-xs font-semibold transition-colors hover:bg-muted"
                >
                  Tiếp tục <ArrowRightIcon size={13} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Chọn gói</p>
        <div className="mt-2 grid gap-2.5 sm:grid-cols-2">
          {packs.map((p) => {
            const selected = p.id === selectedPackId;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setSelectedPackId(p.id)}
                aria-pressed={selected}
                className={`rounded-lg border p-4 text-left transition-colors ${
                  selected ? 'border-primary bg-primary/5' : 'border-border hover:border-foreground/25'
                }`}
              >
                <span className="block text-[15px] font-bold">{p.title}</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">{p.tagline}</span>
                <span className="mt-2.5 block text-lg font-bold tracking-[-0.01em]">{p.amountLabel}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={createOrder}
          disabled={busy || !selectedPackId}
          className="mt-4 inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-md bg-foreground px-5 text-sm font-semibold text-background transition-opacity hover:opacity-90 disabled:opacity-60"
        >
          {busy ? <LoaderCircleIcon size={16} className="animate-spin" /> : null}
          {busy ? 'Đang tạo đơn…' : 'Thanh toán chuyển khoản'}
          {!busy ? <ArrowRightIcon size={15} /> : null}
        </button>
        {error ? <p className="mt-2 text-xs text-red-600">{error}</p> : null}
        <p className="mt-3 text-xs leading-5 text-muted-foreground">
          Chuyển khoản qua QR ngân hàng — đơn tự xác nhận trong ~1 phút sau khi nhận tiền, không cần thẻ.
        </p>
      </section>
    </div>
  );
}
