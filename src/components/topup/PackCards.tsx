// Island chọn gói kiểu subscription (ADR-229, thay bước 1 của TopupFlow):
// 2 card lớn tự chứa (giá + checklist + CTA riêng như pricing ChatGPT/Claude)
// — bấm CTA tạo đơn (POST /api/orders, TTL chạy từ ý định thật) rồi chuyển
// sang TRANG CHECKOUT RIÊNG /checkout/:code. Đơn pending hiện dưới cards với
// link tiếp tục sang checkout. Chỉ react + lucide-react (optimizeDeps — HC#15).

import { useState } from 'react';
import { ArrowRightIcon, CheckIcon, LoaderCircleIcon } from 'lucide-react';
import type { TopupOrderView } from '@/components/topup/CheckoutPanel';

export interface TopupPackCard {
  id: string;
  title: string;
  tagline: string;
  credits: number;
  amountLabel: string;
  perJobLabel: string;
  /** Badge "Tiết kiệm X%" cho gói per-job rẻ hơn — undefined với gói cơ bản. */
  badge?: string;
  /** Card nổi bật (gói lớn): viền tím + CTA primary (idiom /pricing owner duyệt). */
  featured?: boolean;
  /** Checklist trong card — precompute từ page (HC#13). */
  features: string[];
}

interface PackCardsProps {
  packs: TopupPackCard[];
  /** ?pack= từ CTA /pricing — highlight card tương ứng. */
  preselectPackId: string | null;
  pendingOrders: TopupOrderView[];
}

export default function PackCards({ packs, preselectPackId, pendingOrders }: PackCardsProps) {
  const [busyPackId, setBusyPackId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const buy = async (packId: string) => {
    if (busyPackId) return;
    setBusyPackId(packId);
    setError(null);
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ packId }),
      });
      const data = (await res.json().catch(() => null)) as { code?: string; message?: string } | null;
      if (!res.ok || !data?.code) {
        setError(data?.message ?? 'Không tạo được đơn — thử lại sau ít phút.');
        setBusyPackId(null);
        return;
      }
      window.location.href = `/checkout/${data.code}`;
    } catch {
      setError('Lỗi mạng — kiểm tra kết nối và thử lại.');
      setBusyPackId(null);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="grid items-stretch gap-5 md:grid-cols-2">
        {packs.map((p) => {
          const featured = p.featured ?? false;
          const busy = busyPackId === p.id;
          return (
            <div
              key={p.id}
              className={[
                'relative flex flex-col rounded-xl border bg-card p-5 shadow-xs sm:p-6',
                featured ? 'border-primary/50' : 'border-border',
                preselectPackId === p.id ? 'ring-2 ring-primary/30' : '',
              ].join(' ')}
            >
              {p.badge ? (
                <span className="absolute -top-2.5 left-5 rounded-full bg-primary px-2.5 py-[3px] text-[10px] font-semibold uppercase tracking-wider text-primary-foreground shadow-sm">
                  {p.badge}
                </span>
              ) : null}

              <p className="text-[15px] font-semibold tracking-[-0.01em] text-foreground">{p.title}</p>
              <p className="mt-0.5 text-[12.5px] leading-5 text-muted-foreground">{p.tagline}</p>

              <p className="mt-5 flex items-baseline gap-1.5">
                <span className="text-[30px] font-bold leading-none tracking-[-0.02em] tabular-nums text-foreground">
                  {p.amountLabel}
                </span>
                <span className="text-[12px] font-medium text-muted-foreground">một lần</span>
              </p>
              <p className="mt-1.5 text-[12.5px] tabular-nums">
                <span className="font-semibold text-foreground">+{p.credits} việc</span>
                <span className="text-muted-foreground"> · {p.perJobLabel}</span>
              </p>

              <ul className="mt-5 space-y-2.5 border-t border-border pt-5">
                {p.features.map((f) => (
                  <li key={f} className="flex items-start gap-2.5 text-[13px] leading-5 text-foreground/80">
                    <CheckIcon size={15} className="mt-[3px] shrink-0 text-primary" aria-hidden="true" />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>

              <div className="mt-auto w-full pt-6">
                <button
                  type="button"
                  onClick={() => buy(p.id)}
                  disabled={busyPackId !== null}
                  className={[
                    'inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-lg text-sm font-semibold transition-opacity hover:opacity-90 disabled:opacity-60',
                    featured
                      ? 'bg-primary text-primary-foreground'
                      : 'border border-border bg-card text-foreground hover:bg-muted',
                  ].join(' ')}
                >
                  {busy ? <LoaderCircleIcon size={16} className="animate-spin" /> : null}
                  {busy ? 'Đang tạo đơn…' : `Mua ${p.title}`}
                  {!busy ? <ArrowRightIcon size={15} /> : null}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {error ? <p className="text-xs text-red-600">{error}</p> : null}

      {pendingOrders.length > 0 && (
        <section>
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            Đơn chờ thanh toán
          </p>
          <ul className="mt-2">
            {pendingOrders.map((o) => (
              <li
                key={o.code}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border py-2.5 last:border-b-0"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">
                    {o.packTitle} · +{o.credits} việc
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    Mã {o.code} · {o.amountLabel}
                  </span>
                </span>
                <a
                  href={`/checkout/${o.code}`}
                  className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-border px-3 text-xs font-semibold transition-colors hover:bg-muted"
                >
                  Tiếp tục <ArrowRightIcon size={13} />
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="text-xs leading-5 text-muted-foreground">
        Chuyển khoản qua QR ngân hàng — đơn tự xác nhận trong ~1 phút sau khi nhận tiền, không cần thẻ. Lỗi kỹ thuật
        hoàn tiền trong 7 ngày làm việc.
      </p>
    </div>
  );
}
