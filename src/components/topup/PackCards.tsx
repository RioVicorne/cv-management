// Island chọn gói /upgrade (ADR-229 → 311 → 354 → 355): HAI card tự chứa, mỗi
// gói có nút riêng, nút ĐỨNG TRƯỚC giá (action-first, ADR-311). ADR-354: trình
// bày business SaaS phẳng — card viền 1px bo 8px (bỏ bóng tím + bo 24px), nút gói
// tiết kiệm là pill gradient (cùng ngôn ngữ ADR-348/350), gói cơ bản là nút
// viền. ADR-355: card CHỈ chứa thông tin gói — bỏ "≈ đủ thêm N ngày" (ước tính
// theo nhịp dùng); khối giá là hàng "trả | nhận": giá bán thật bên trái, số Job
// + đơn giá bên phải. ADR-345: chỉ MỘT số tiền là giá bán thật — không giá
// gạch, không chip −N%. Bấm nút KHÔNG tạo đơn: mở dialog xác nhận (ADR-331);
// POST /api/orders chỉ chạy khi xác nhận xong rồi sang /checkout/:code
// (ADR-229/230).
// Chỉ react + lucide-react (optimizeDeps — HC#15).

import { useRef, useState, type MouseEvent } from 'react';
import {
  ArrowRightIcon,
  InfinityIcon,
  LayersIcon,
  LoaderCircleIcon,
  PiggyBankIcon,
  ScanSearchIcon,
  ShapesIcon,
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
  /** Câu "Dành cho…" dưới tên gói (ADR-314). */
  headline: string;
  /** Câu tả giá trị cụ thể, chữ xám dưới headline. */
  subtitle: string;
  credits: number;
  /** Giá dạng số đã format KHÔNG unit ("99.000") — vẽ "đ" nhỏ hơn. */
  priceNumber: string;
  /** Đơn giá "9.900đ mỗi Job" cạnh số Job. */
  perJobLabel: string;
  /** Badge phải tên gói: "Tiết kiệm" (gói featured) hoặc "Mua lẻ". */
  badge?: string;
  featured?: boolean;
  features: TopupPackFeature[];
}

interface PackCardsProps {
  packs: TopupPackCard[];
  /** ?pack= từ CTA /pricing — highlight card tương ứng. */
  preselectPackId: string | null;
}

// Pill gradient — cùng ngôn ngữ với nút "Ứng tuyển" (ADR-350) và CTA bảng
// Theo dõi (ADR-348): chữ trắng 13px semibold trên violet-600 → indigo-700.
const PILL =
  'group relative mt-5 inline-flex h-11 w-full items-center justify-center gap-3 overflow-hidden rounded-full bg-gradient-to-br from-violet-600 to-indigo-700 pl-4 pr-2 text-[13px] font-semibold text-white shadow-[0_8px_18px_-8px_rgba(79,70,229,0.6),inset_0_1px_0_rgba(255,255,255,0.25)] transition-[transform,box-shadow] duration-200 hover:-translate-y-px hover:shadow-[0_12px_22px_-8px_rgba(79,70,229,0.75),inset_0_1px_0_rgba(255,255,255,0.25)] disabled:opacity-60 disabled:hover:translate-y-0 motion-reduce:transition-none motion-reduce:hover:translate-y-0';
const PILL_ARROW =
  'relative z-10 grid size-7 shrink-0 place-items-center rounded-full bg-white text-indigo-700 shadow-sm transition-transform duration-200 group-hover:translate-x-0.5 motion-reduce:transition-none';
const PILL_SHINE =
  'pointer-events-none absolute inset-y-0 -left-10 w-10 -skew-x-12 bg-white/20 transition-transform duration-700 ease-out group-hover:translate-x-[22rem] motion-reduce:hidden';
const QUIET =
  'mt-5 inline-flex h-11 w-full items-center justify-center rounded-full border border-slate-300 bg-card px-4 text-[13px] font-semibold text-foreground transition-colors hover:bg-muted disabled:opacity-60';
// Hàng "trả | nhận" (ADR-355): dưới 1280px xếp dọc; từ 1280px giá và dòng "Số
// Job · đơn giá" chung đường chân — card lúc này đủ rộng cho cả hai.
const PRICE_ROW =
  'mt-5 flex flex-col gap-1 min-[1280px]:flex-row min-[1280px]:items-baseline min-[1280px]:justify-between min-[1280px]:gap-4';
const PRICE_JOBS = 'text-sm leading-5 whitespace-nowrap min-[1280px]:text-right';

export default function PackCards({ packs, preselectPackId }: PackCardsProps) {
  const [busyPackId, setBusyPackId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // ADR-331: bấm "Mua gói" KHÔNG POST ngay — mở dialog xác nhận bộc lộ chi phí
  // trước; POST chỉ chạy khi user bấm "Tiếp tục thanh toán" trong dialog.
  const [confirming, setConfirming] = useState<TopupPackCard | null>(null);
  // Nút mở dialog — đóng dialog thì focus quay về đây (ADR-354).
  const triggerRef = useRef<HTMLButtonElement | null>(null);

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

  const askConfirm = (p: TopupPackCard, event: MouseEvent<HTMLButtonElement>) => {
    triggerRef.current = event.currentTarget;
    setError(null);
    setConfirming(p);
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="grid items-stretch gap-4 md:grid-cols-2 lg:gap-5">
        {packs.map((p) => {
          const featured = p.featured ?? false;
          const busy = busyPackId === p.id;
          return (
            <div
              key={p.id}
              className={cn(
                'flex flex-col rounded-lg border bg-card p-5 sm:p-6',
                featured ? 'border-indigo-300' : 'border-border',
                preselectPackId === p.id && 'ring-2 ring-primary/40'
              )}
            >
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-sm leading-5 font-semibold text-foreground">{p.title}</h2>
                {p.badge ? (
                  <span
                    className={cn(
                      'inline-flex shrink-0 items-center rounded-full px-3 text-xs leading-4 whitespace-nowrap',
                      // Hai badge cao đúng 24px (gói cơ bản dày thêm 2px viền nên bớt 1px padding dọc)
                      // — nếu lệch thì nút và giá của hai gói không thẳng hàng.
                      featured ? 'bg-primary/10 py-1 font-semibold text-primary' : 'border border-border bg-muted py-[3px] font-medium text-slate-600'
                    )}
                  >
                    {p.badge}
                  </span>
                ) : null}
              </div>

              <p className="mt-4 text-base leading-snug font-semibold text-foreground">{p.headline}</p>
              {/* Dưới 1440 một trong hai câu xuống 2 dòng — chừa 2 dòng để nút và giá
                  của hai gói thẳng hàng với nhau; text-pretty cân dòng, không để một
                  từ lạc dòng cuối. */}
              <p className="mt-1 text-pretty text-sm leading-normal text-slate-600 md:min-h-[42px] min-[1440px]:min-h-0">{p.subtitle}</p>

              {/* CTA NGAY sau mô tả — action-first (ADR-311). */}
              {featured ? (
                <button
                  type="button"
                  onClick={(event) => askConfirm(p, event)}
                  disabled={busyPackId !== null}
                  className={PILL}
                >
                  {busy ? (
                    <>
                      <LoaderCircleIcon size={16} className="relative z-10 animate-spin" aria-hidden="true" />
                      <span className="relative z-10">Đang tạo đơn…</span>
                    </>
                  ) : (
                    <>
                      <span className="relative z-10">Mua {p.title}</span>
                      <span className={PILL_ARROW}>
                        <ArrowRightIcon className="size-3.5" aria-hidden="true" />
                      </span>
                      <span className={PILL_SHINE} aria-hidden="true"></span>
                    </>
                  )}
                </button>
              ) : (
                <button type="button" onClick={(event) => askConfirm(p, event)} disabled={busyPackId !== null} className={QUIET}>
                  {busy ? <LoaderCircleIcon size={16} className="animate-spin" aria-hidden="true" /> : null}
                  {busy ? 'Đang tạo đơn…' : `Mua ${p.title}`}
                </button>
              )}

              {/* Giá — "trả | nhận": MỘT số tiền là giá bán thật (ADR-345) + "đã gồm
                  VAT"; bên cạnh là số Job và đơn giá. Không ước tính theo nhịp dùng
                  (ADR-355). */}
              <div className={PRICE_ROW}>
                <div>
                  <p className="text-[32px] leading-none font-semibold tracking-[-0.025em] tabular-nums text-foreground">
                    {p.priceNumber}
                    <span className="text-lg leading-none">đ</span>
                  </p>
                  <p className="mt-1 text-xs leading-4 text-slate-500">một lần · đã gồm VAT</p>
                </div>
                <p className={PRICE_JOBS}>
                  <span className="font-semibold tabular-nums text-foreground">+{p.credits} Job</span>
                  <span className="text-slate-600"> · {p.perJobLabel}</span>
                </p>
              </div>

              {/* Lợi ích — icon theo đúng việc AI làm (ADR-311). */}
              <ul className="mt-5 flex flex-col gap-2.5 border-t border-border pt-4">
                {p.features.map((f) => {
                  const Icon = FEATURE_ICONS[f.icon] ?? ScanSearchIcon;
                  return (
                    <li key={f.text} className="grid grid-cols-[16px_minmax(0,1fr)] items-start gap-2.5 text-sm leading-5 text-foreground">
                      <Icon size={16} strokeWidth={1.75} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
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
        returnFocusTo={triggerRef}
      />
    </div>
  );
}
