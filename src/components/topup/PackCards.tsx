// Island chọn gói kiểu subscription (ADR-229 → card redesign ADR-231 theo
// reference ChatGPT Go/Plus của owner): mỗi card tự chứa theo đúng thứ tự
// reference — tên gói (+badge pill phải cho gói nổi bật) → headline lớn →
// subtitle → CTA PILL (trước giá!) → giá to + dòng đơn vị → danh sách tính
// năng icon outline → footnote. Bấm CTA tạo đơn (POST /api/orders, TTL 5
// phút chạy từ ý định thật) rồi chuyển TRANG CHECKOUT RIÊNG /checkout/:code.
// KHÔNG pending-list (ADR-230): mua lại tự reuse đơn pending cùng gói.
// Chỉ react + lucide-react (optimizeDeps — HC#15).

import { useState } from 'react';
import {
  BriefcaseIcon,
  CalendarClockIcon,
  CheckIcon,
  LayersIcon,
  LoaderCircleIcon,
  QrCodeIcon,
  RefreshCwIcon,
  TrendingDownIcon,
} from 'lucide-react';

/** Key icon serialize được qua props Astro → island (HC#15 island boundary). */
export type PackFeatureIcon = 'layers' | 'calendar' | 'refresh' | 'qr' | 'check' | 'briefcase' | 'trending';

const FEATURE_ICONS: Record<PackFeatureIcon, typeof LayersIcon> = {
  layers: LayersIcon,
  calendar: CalendarClockIcon,
  refresh: RefreshCwIcon,
  qr: QrCodeIcon,
  check: CheckIcon,
  briefcase: BriefcaseIcon,
  trending: TrendingDownIcon,
};

export interface TopupPackFeature {
  icon: PackFeatureIcon;
  text: string;
}

export interface TopupPackCard {
  id: string;
  title: string;
  /** Headline lớn bold dưới tên gói (đúng vị trí "Expanded access" reference). */
  headline: string;
  /** Subtitle xám dưới headline. */
  subtitle: string;
  credits: number;
  amountLabel: string;
  /** Dòng đơn vị dưới giá: "+N việc · giá/việc · một lần". */
  perJobLabel: string;
  /** Badge pill "Tiết kiệm X%" cho gói per-job rẻ hơn — undefined với gói cơ bản. */
  badge?: string;
  /** Card nổi bật (gói lớn): nền tint + icon/CTA tím (idiom /pricing duyệt). */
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
      <div className="grid items-stretch gap-6 md:grid-cols-2 lg:gap-8">
        {packs.map((p) => {
          const featured = p.featured ?? false;
          const busy = busyPackId === p.id;
          return (
            <div
              key={p.id}
              className={[
                'flex flex-col rounded-3xl border p-6 sm:p-8',
                featured ? 'border-primary/25 bg-primary/[0.045]' : 'border-border bg-card',
                preselectPackId === p.id ? 'ring-2 ring-primary/30' : '',
              ].join(' ')}
            >
              {/* Hàng tên gói + badge pill phải (reference: Plus "LIMITED TIME") */}
              <div className="flex items-center justify-between gap-3">
                <p className="text-[15px] font-medium text-foreground">{p.title}</p>
                {p.badge ? (
                  <span className="rounded-full border border-primary/30 bg-primary/10 px-2.5 py-[3px] text-[10.5px] font-semibold uppercase tracking-wide text-primary">
                    {p.badge}
                  </span>
                ) : null}
              </div>

              {/* Headline + subtitle (reference: "Expanded access" / mô tả) */}
              <h2 className="mt-3 text-[24px] leading-[1.15] font-bold tracking-[-0.02em] text-foreground sm:text-[26px]">
                {p.headline}
              </h2>
              <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted-foreground">{p.subtitle}</p>

              {/* CTA đặt TRƯỚC giá (đúng reference Go/Plus) */}
              <button
                type="button"
                onClick={() => buy(p.id)}
                disabled={busyPackId !== null}
                className={[
                  'mt-6 inline-flex h-[46px] w-full items-center justify-center gap-1.5 rounded-full text-sm font-semibold transition-opacity hover:opacity-90 disabled:opacity-60',
                  featured ? 'bg-primary text-primary-foreground' : 'bg-foreground text-background',
                ].join(' ')}
              >
                {busy ? <LoaderCircleIcon size={16} className="animate-spin" /> : null}
                {busy ? 'Đang tạo đơn…' : `Mua ${p.title}`}
              </button>

              {/* Giá to + dòng đơn vị */}
              <p className="mt-7 text-[30px] leading-none font-bold tracking-[-0.02em] tabular-nums text-foreground">
                {p.amountLabel}
              </p>
              <p className="mt-1.5 text-[13px] tabular-nums text-muted-foreground">
                +{p.credits} việc · {p.perJobLabel} · một lần
              </p>

              {/* Tính năng — icon outline (xám / tím card nổi bật), không divider */}
              <ul className="mt-7 flex flex-col gap-[18px]">
                {p.features.map((f) => {
                  const Icon = FEATURE_ICONS[f.icon] ?? LayersIcon;
                  return (
                    <li key={f.text} className="flex items-start gap-3 text-[13.5px] leading-5 text-foreground/85">
                      <Icon
                        size={17}
                        strokeWidth={1.75}
                        className={`mt-[2px] shrink-0 ${featured ? 'text-primary' : 'text-muted-foreground'}`}
                        aria-hidden="true"
                      />
                      <span>{f.text}</span>
                    </li>
                  );
                })}
              </ul>

              {/* Footnote neo đáy (reference: "This plan may include ads") */}
              <p className="mt-auto pt-8 text-[12px] leading-relaxed text-muted-foreground">
                Không thuê bao, không tự gia hạn.
              </p>
            </div>
          );
        })}
      </div>

      {error ? <p className="text-xs text-red-600">{error}</p> : null}

      <p className="text-xs leading-5 text-muted-foreground">
        Chuyển khoản qua QR ngân hàng — đơn tự xác nhận trong ~1 phút sau khi nhận tiền, không cần thẻ. Lỗi kỹ thuật
        hoàn tiền trong 7 ngày làm việc.
      </p>
    </div>
  );
}
