import { useEffect, useState } from 'react';
import { CheckCircle2Icon, ChevronDownIcon, CircleIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { WalletKind } from '@/lib/schemas/wallet';
import { WALLET_SECTIONS } from '@/lib/wallet-ui';
import WalletSectionEditor, { SECTION_META, type WalletItemProp } from './WalletSectionEditor';
import ConfirmSkills from './ConfirmSkills';

// ADR-121 — accordion 7 nhóm giấy tờ trên tab Hồ sơ /wallet: MỘT nhóm mở tại
// một thời điểm; trạng thái mở ghi vào URL hash (#slug) để sau save (page reload
// theo cơ chế hiện có) nhóm vẫn mở và cuộn đúng chỗ; link ngoài (redirect shim
// /wallet/[slug], cột "Cần bổ sung") mở nhóm qua custom event 'wallet:open-section'.
// Editor từng nhóm tái dùng WalletSectionEditor (hideHeader) — CRUD/validate
// giữ nguyên 100%, không API mới.

export interface AccordionSectionProp {
  kind: WalletKind;
  filled: boolean;
  items: WalletItemProp[];
  unconfirmedSkills?: { id: string; name: string }[];
}

function kindFromHash(): WalletKind | null {
  if (typeof window === 'undefined') return null;
  const slug = window.location.hash.replace('#', '');
  const found = WALLET_SECTIONS.find((s) => s.slug === slug);
  return found ? found.kind : null;
}

export default function WalletAccordion({ sections }: { sections: AccordionSectionProp[] }) {
  const byKind = new Map(sections.map((s) => [s.kind, s]));
  // SSR-safe: hash chỉ đọc được phía client — đọc trong effect (island SSR renders
  // tất cả nhóm thu gọn, hydrate xong mới mở nhóm theo #hash).
  const [open, setOpen] = useState<WalletKind | null>(null);

  useEffect(() => {
    const fromHash = kindFromHash();
    if (fromHash) setOpen(fromHash);
    const onOpenSection = (event: Event) => {
      const slug = (event as CustomEvent<string>).detail;
      const found = WALLET_SECTIONS.find((s) => s.slug === slug);
      if (found) setOpen(found.kind);
    };
    window.addEventListener('wallet:open-section', onOpenSection);
    return () => window.removeEventListener('wallet:open-section', onOpenSection);
  }, []);

  const toggle = (kind: WalletKind) => {
    setOpen((prev) => {
      const nextKind = prev === kind ? null : kind;
      try {
        if (nextKind) {
          const sec = WALLET_SECTIONS.find((s) => s.kind === nextKind);
          if (sec) history.replaceState(null, '', `#${sec.slug}`);
        } else {
          history.replaceState(null, '', `${location.pathname}${location.search}`);
        }
      } catch {
        // history không khả dụng (iframe cũ) — vẫn đổi state, chỉ mất deep-link
      }
      return nextKind;
    });
  };

  return (
    <div className="flex flex-col">
      {WALLET_SECTIONS.map((meta, idx) => {
        const data = byKind.get(meta.kind);
        if (!data) return null;
        const { Icon, label, unit } = SECTION_META[meta.kind];
        const isOpen = open === meta.kind;
        const count = meta.kind === 'basic_info' ? (data.items.length > 0 ? '1' : '0') : String(data.items.length);
        return (
          <section
            key={meta.kind}
            id={meta.slug}
            className={cn('scroll-mt-20', idx > 0 && 'border-t border-border/70')}
          >
            <button
              type="button"
              onClick={() => toggle(meta.kind)}
              aria-expanded={isOpen}
              aria-controls={`wallet-panel-${meta.slug}`}
              className="flex min-h-12 w-full cursor-pointer items-center justify-between gap-3 rounded-lg py-1.5 text-left transition-colors hover:bg-muted/40"
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="truncate text-sm font-semibold text-foreground">{label}</span>
                <span className="shrink-0 text-[13px] tabular-nums text-muted-foreground">
                  {count} {unit}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-2">
                {data.filled ? (
                  <CheckCircle2Icon className="size-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                ) : (
                  <CircleIcon className="size-4 text-amber-500" aria-hidden="true" />
                )}
                <ChevronDownIcon
                  className={cn('size-4 text-muted-foreground transition-transform', isOpen && 'rotate-180')}
                  aria-hidden="true"
                />
              </span>
            </button>
            {isOpen && (
              <div id={`wallet-panel-${meta.slug}`} className="pb-4 pt-1">
                {data.unconfirmedSkills && data.unconfirmedSkills.length > 0 && <ConfirmSkills items={data.unconfirmedSkills} />}
                <WalletSectionEditor kind={meta.kind} items={data.items} hideHeader />
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
