// Island chọn gói kiểu subscription (ADR-229 → 231 → 256 → 258 → REDESIGN
// ADR-311 theo pricing ChatGPT "action-first" và đẹp hơn): mỗi card tự chứa —
// tên gói 15 semibold + badge (featured: solid tím "TIẾT KIỆM X%", base: viền
// "MUA LẺ") → headline 22 semibold + subtitle → CTA NGAY (ChatGPT đặt hành
// động trước giá — supersedes "giá trước CTA" ADR-256) → GIÁ số to 38 + dòng
// đơn vị "một lần · đã gồm VAT" (minh bạch hơn ChatGPT) → hairline → checklist
// PER-FEATURE ICON màu primary (ChatGPT dùng icon theo từng lợi ích —
// supersedes "một loại check" ADR-258). Gói featured: ring + halo tím thay
// nền tint. Bấm CTA tạo đơn (POST /api/orders, TTL 5 phút) rồi sang TRANG
// CHECKOUT RIÊNG /checkout/:code; mua lại tự reuse đơn pending (ADR-230).
// Chỉ react + lucide-react (optimizeDeps — HC#15).

import { useState } from 'react';
import {
  InfinityIcon,
  LayersIcon,
  LoaderCircleIcon,
  PiggyBankIcon,
  ScanSearchIcon,
  ShapesIcon,
  SparklesIcon,
  TicketIcon,
} from 'lucide-react';
import PurchaseConfirmDialog from '@/components/topup/PurchaseConfirmDialog';
import { cn } from '@/lib/utils';

/** Icon lucide cho từng lợi ích — map từ tên SSR gửi sang (không bundle icon object). */
export type PackFeatureIcon = 'scan' | 'shapes' | 'layers' | 'piggy' | 'infinity';

const FEATURE_ICONS: Record<PackFeatureIcon, typeof ScanSearchIcon> = {
  scan: ScanSearchIcon,
  shapes: ShapesIcon,
  layers: LayersIcon,
  piggy: PiggyBankIcon,
  infinity: InfinityIcon,
};

export interface TopupPackFeature {
  icon: PackFeatureIcon;
  text: string;
}

export interface TopupPackCard {
  id: string;
  title: string;
  /** Headline 22 semibold dưới tên gói. */
  headline: string;
  /** Subtitle xám dưới headline. */
  subtitle: string;
  credits: number;
  /** Giá dạng số đã format KHÔNG unit ("99.000") — vẽ "đ" nhỏ hơn kiểu ChatGPT. */
  priceNumber: string;
  /** Giá "mua lẻ tương đương" (credits × đơn giá gói base) — gạch ngang làm
   *  neo giảm giá CHO FEATURED; số thật, không bịa giá gốc (ADR-312). */
  strikePriceNumber?: string;
  /** % giảm làm tròn cho chip "−20%" cạnh giá (ADR-312). */
  discountPct?: number;
  /** Đơn giá "9.900đ/credit" cho dòng đơn vị. */
  perJobLabel: string;
  /** Badge phải tên gói; tone solid chỉ cho gói featured. */
  badge?: string;
  featured?: boolean;
  features: TopupPackFeature[];
}

interface PackCardsProps {
  packs: TopupPackCard[];
  /** ?pack= từ CTA /pricing — highlight card tương ứng. */
  preselectPackId: string | null;
}

export default function PackCards({ packs, preselectPackId }: PackCardsProps) {
  const [busyPackId, setBusyPackId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // ADR-330: bấm "Mua gói" KHÔNG POST ngay — mở dialog xác nhận bộc lộ chi phí
  // trước; POST chỉ chạy khi user bấm "Tiếp tục thanh toán" trong dialog.
  const [confirming, setConfirming] = useState<TopupPackCard | null>(null);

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
      <div className="grid items-stretch gap-5 md:grid-cols-2 lg:gap-6">
        {packs.map((p) => {
          const featured = p.featured ?? false;
          const busy = busyPackId === p.id;
          return (
            <div
              key={p.id}
              className={cn(
                'flex flex-col rounded-3xl border p-6 sm:p-7',
                featured
                  ? 'border-primary/30 bg-card ring-1 ring-primary/20 shadow-[0_18px_50px_-24px_rgba(67,24,224,0.35)]'
                  : 'border-border bg-card hover:border-foreground/15',
                preselectPackId === p.id && 'ring-2 ring-primary/40'
              )}
            >
              {/* Tên gói + badge — kiểu "Plus / RECOMMENDED" của ChatGPT. */}
              <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
                <h2 className="text-[15px] leading-6 font-semibold tracking-[-0.01em] text-foreground">{p.title}</h2>
                {p.badge ? (
                  <span
                    className={cn(
                      'inline-flex items-center rounded-full px-2.5 py-1 text-[10.5px] font-bold tracking-wide uppercase',
                      featured ? 'bg-primary text-primary-foreground' : 'border border-border text-muted-foreground'
                    )}
                  >
                    {p.badge}
                  </span>
                ) : null}
              </div>

              <p className="mt-3 text-[22px] leading-[1.25] font-semibold tracking-[-0.015em] text-foreground">
                {p.headline}
              </p>
              <p className="mt-1.5 min-h-[40px] text-[13.5px] leading-relaxed text-muted-foreground">{p.subtitle}</p>

              {/* CTA NGAY sau mô tả — action-first như ChatGPT ("Start now" nằm
                  TRÊN giá); giá là xác nhận, không phải chướng ngại trước nút. */}
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setConfirming(p);
                }}
                disabled={busyPackId !== null}
                className={cn(
                  'mt-5 inline-flex h-11 w-full items-center justify-center gap-2 rounded-full text-sm font-semibold transition-colors disabled:opacity-60',
                  featured
                    ? 'bg-primary text-primary-foreground shadow-[0_10px_28px_-12px_rgba(67,24,224,0.55)] hover:opacity-90'
                    : 'border border-border bg-card text-foreground hover:bg-muted'
                )}
              >
                {busy ? (
                  <LoaderCircleIcon size={16} className="animate-spin" aria-hidden="true" />
                ) : featured ? (
                  <SparklesIcon size={16} aria-hidden="true" />
                ) : null}
                {busy ? 'Đang tạo đơn…' : `Mua ${p.title}`}
              </button>

              {/* Giá — số to tabular + "đ" nhỏ + dòng đơn vị (ChatGPT style,
                  cộng thêm minh bạch VN: một lần, đã gồm VAT, đơn giá Job).
                  ADR-312: featured kèm NEO GIẢM GIÁ — giá mua-lẻ tương đương
                  gạch ngang + chip −N% đỏ cạnh giá (số mua lẻ THẬT, không bịa
                  "giá gốc" — title giải thích phép so sánh). */}
              <div className="mt-5 flex flex-wrap items-end gap-x-2.5">
                <p className="text-[38px] leading-none font-bold tracking-[-0.02em] tabular-nums text-foreground">
                  {p.priceNumber}
                  <span className="text-[22px] leading-none">đ</span>
                </p>
                {p.strikePriceNumber && typeof p.discountPct === 'number' ? (
                  <span
                    className="mb-0.5 flex items-center gap-2"
                    title={`So với mua ${p.credits} credit theo đơn giá gói mua lẻ (${p.strikePriceNumber}đ)`}
                  >
                    <span className="text-[14.5px] leading-none text-muted-foreground line-through decoration-foreground/35 tabular-nums">
                      {p.strikePriceNumber}đ
                    </span>
                    <span className="inline-flex items-center rounded-full bg-red-600 px-2 py-[3px] text-[11px] leading-none font-bold text-white tabular-nums">
                      −{p.discountPct}%
                    </span>
                  </span>
                ) : (
                  <p className="pb-0.5 text-[13px] text-muted-foreground">một lần · đã gồm VAT</p>
                )}
              </div>
              <p className="mt-1.5 text-[12.5px] tabular-nums text-muted-foreground">
                +{p.credits} credit · {p.perJobLabel}
                {p.strikePriceNumber ? ' · một lần · đã gồm VAT' : ''}
              </p>

              {/* Lợi ích — PER-FEATURE ICON màu primary (ADR-311 supersedes
                  "một loại check" của ADR-258): icon theo đúng việc AI làm. */}
              <ul className="mt-5 flex flex-col gap-3.5 border-t border-border/70 pt-5">
                {p.features.map((f) => {
                  const Icon = FEATURE_ICONS[f.icon] ?? ScanSearchIcon;
                  return (
                    <li key={f.text} className="flex items-start gap-3 text-[14px] leading-5 text-foreground/85">
                      <Icon size={18} strokeWidth={1.9} className="mt-px shrink-0 text-primary" aria-hidden="true" />
                      <span>{f.text}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>

      <PurchaseConfirmDialog
        open={confirming !== null}
        onOpenChange={(next) => {
          if (!next) {
            setConfirming(null);
            setError(null);
          }
        }}
        pack={confirming}
        busy={busyPackId !== null}
        error={error}
        onConfirm={() => confirming && void buy(confirming.id)}
      />
    </div>
  );
}
