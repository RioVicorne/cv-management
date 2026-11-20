// Island chọn gói kiểu subscription (ADR-229 → card redesign ADR-231 →
// composition cập nhật ADR-256 → phân cấp chữ + checklist + footer ADR-258):
// mỗi card tự chứa — huy hiệu credit (số lượng + TicketIcon; badge tiết kiệm
// bên phải cho gói nổi bật) → headline 20 semibold → subtitle → GIÁ 32 to
// (điểm nhấn lớn nhất card,
// ĐẶT TRƯỚC CTA — giá là input của quyết định mua) → checklist MỘT loại
// check + MỘT màu duy nhất (ADR-258 bỏ icon lẫn lộn từng dòng) → CTA "Mua
// gói" neo đáy card. Gói featured giữ CTA filled primary DUY NHẤT; gói cơ
// bản CTA secondary viền (dẫn dắt lên gói tiết kiệm). Bấm CTA tạo đơn (POST
// /api/orders, TTL 5 phút chạy từ ý định thật) rồi chuyển TRANG CHECKOUT
// RIÊNG /checkout/:code. KHÔNG pending-list (ADR-230): mua lại tự reuse đơn
// pending cùng gói. Chỉ react + lucide-react (optimizeDeps — HC#15).

import { useState } from 'react';
import {
  CheckIcon,
  LoaderCircleIcon,
  QrCodeIcon,
  RefreshCwIcon,
  ShieldCheckIcon,
  TicketIcon,
} from 'lucide-react';

export interface TopupPackCard {
  id: string;
  title: string;
  /** Headline 20 semibold dưới huy hiệu số credit. */
  headline: string;
  /** Subtitle xám dưới headline. */
  subtitle: string;
  credits: number;
  amountLabel: string;
  /** Dòng đơn vị dưới giá: "+N credit · giá/credit · một lần". */
  perJobLabel: string;
  /** Badge pill "Tiết kiệm X%" cho gói per-job rẻ hơn — undefined với gói cơ bản. */
  badge?: string;
  /** Card nổi bật (gói lớn): nền tint + CTA tím (idiom /pricing duyệt). */
  featured?: boolean;
  features: string[];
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
              {/* Huy hiệu số credit thay nhãn gói trùng lặp, giúp so lượng ngay. */}
              <div className="flex items-center justify-between gap-3">
                <div
                  className={[
                    'inline-flex items-center gap-2 rounded-xl border px-3 py-2',
                    featured
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-foreground bg-foreground text-background',
                  ].join(' ')}
                >
                  <TicketIcon size={17} strokeWidth={1.9} aria-hidden="true" />
                  <span className="text-xl leading-none font-bold tabular-nums">{p.credits}</span>
                  <span className="text-xs font-medium">credit</span>
                </div>
                {p.badge ? (
                  <span className="rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-[10.5px] font-semibold uppercase tracking-wide text-primary">
                    {p.badge}
                  </span>
                ) : null}
              </div>

              {/* Headline 20 semibold + subtitle (ADR-258: hạ từ 24–26 bold —
                  giá mới là điểm nhấn lớn nhất card, headline chỉ dẫn dắt) */}
              <h2 className="mt-3 text-[20px] leading-snug font-semibold tracking-[-0.01em] text-foreground">
                {p.headline}
              </h2>
              <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted-foreground">{p.subtitle}</p>

              {/* Giá to + dòng đơn vị — đặt TRƯỚC tính năng và CTA (ADR-256/UX-07:
                  giá là input của quyết định, user phải thấy giá trước nút Mua) */}
              <p className="mt-7 text-[32px] leading-none font-bold tracking-[-0.02em] tabular-nums text-foreground">
                {p.amountLabel}
              </p>
              <p className="mt-2 text-[13px] tabular-nums text-muted-foreground">
                {p.perJobLabel} · thanh toán một lần
              </p>

              {/* Tính năng — MỘT loại check + MỘT màu cho cả hai card (ADR-258) */}
              <ul className="mt-7 flex flex-col gap-4">
                {p.features.map((f) => (
                  <li key={f} className="flex items-start gap-3 text-[13.5px] leading-5 text-foreground/85">
                    <CheckIcon
                      size={17}
                      strokeWidth={2}
                      className="mt-[2px] shrink-0 text-primary"
                      aria-hidden="true"
                    />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>

              {/* CTA neo đáy (ADR-256): gói featured = filled primary DUY NHẤT,
                  gói cơ bản = secondary viền — trọng số dẫn dắt lên gói tiết kiệm */}
              <div className="mt-auto pt-7">
                <button
                  type="button"
                  onClick={() => buy(p.id)}
                  disabled={busyPackId !== null}
                  className={[
                    'inline-flex h-[46px] w-full items-center justify-center gap-1.5 rounded-full text-sm font-semibold transition-colors disabled:opacity-60',
                    featured
                      ? 'bg-primary text-primary-foreground hover:opacity-90'
                      : 'border border-border bg-card text-foreground hover:bg-muted',
                  ].join(' ')}
                >
                  {busy ? <LoaderCircleIcon size={16} className="animate-spin" /> : null}
                  {busy ? 'Đang tạo đơn…' : `Mua ${p.title}`}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {error ? <p className="text-xs text-red-600">{error}</p> : null}

      {/* UX-07 gộp copy thanh toán 1 chỗ; ADR-258 tách 3 cam kết ngắn có icon,
          3 cột desktop / xếp dọc mobile, 13px đọc được (trước đây 1 dòng dài
          12px — "~1 phút" dễ đọc nhầm thành "-1 phút", viết rõ "khoảng"). */}
      <div className="grid gap-3 border-t border-border/70 pt-5 sm:grid-cols-3 sm:gap-5">
        {[
          { Icon: RefreshCwIcon, text: 'Không thuê bao, không tự gia hạn.' },
          { Icon: QrCodeIcon, text: 'Chuyển khoản QR ngân hàng — tự xác nhận trong khoảng 1 phút, không cần thẻ.' },
          { Icon: ShieldCheckIcon, text: 'Lỗi kỹ thuật hoàn tiền trong 7 ngày làm việc.' },
        ].map(({ Icon, text }) => (
          <div key={text} className="flex items-start gap-2.5 text-[13px] leading-5 text-muted-foreground">
            <Icon size={16} strokeWidth={1.75} className="mt-[2px] shrink-0 text-primary" aria-hidden="true" />
            <span>{text}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
