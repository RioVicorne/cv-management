// Nút mua gói việc trên /pricing (ADR-198): POST /api/orders → redirect sang
// /checkout/:code. Island chỉ dùng react + lucide-react (đã trong optimizeDeps).

import { useState } from 'react';
import { ArrowRightIcon, LoaderCircleIcon } from 'lucide-react';

interface PricingBuyButtonProps {
  packId: string;
  label: string;
  className?: string;
}

export default function PricingBuyButton({ packId, label, className }: PricingBuyButtonProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const buy = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ packId }),
      });
      const data = (await res.json().catch(() => null)) as { checkoutUrl?: string; message?: string; error?: string } | null;
      if (!res.ok || !data?.checkoutUrl) {
        setError(data?.message ?? 'Không tạo được đơn — thử lại sau ít phút.');
        return;
      }
      window.location.href = data.checkoutUrl;
    } catch {
      setError('Lỗi mạng — kiểm tra kết nối và thử lại.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col items-center gap-1.5">
      <button
        type="button"
        onClick={buy}
        disabled={busy}
        className={
          className ??
          'inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-md bg-foreground px-5 text-sm font-semibold text-background transition-opacity hover:opacity-90 disabled:opacity-60'
        }
      >
        {busy ? <LoaderCircleIcon size={16} className="animate-spin" /> : null}
        {busy ? 'Đang tạo đơn…' : label}
        {!busy ? <ArrowRightIcon size={15} /> : null}
      </button>
      {error ? <p className="text-xs text-red-600">{error}</p> : null}
    </div>
  );
}
