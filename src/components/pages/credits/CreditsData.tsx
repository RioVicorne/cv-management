// Island /credits (ADR-351 shell-first): fetch GET /api/credits/overview sau
// khi hydrate (endpoint có sẵn từ ADR-224; shell .astro đã PreloadData cùng
// endpoint nên không fetch đôi), view render với placeholder lúc chưa có data.
import { LazyData } from '@/components/skeletons/LazyData'
import { CreditsView, CREDITS_PLACEHOLDER } from '@/components/pages/credits/CreditsView'
import type { CreditsOverview } from '@/lib/credits-stats'

export interface CreditsDataProps {
  canBuy: boolean
  monthLabel: string
}

export default function CreditsData({ canBuy, monthLabel }: CreditsDataProps) {
  return (
    <LazyData<CreditsOverview> endpoint="/api/credits/overview" placeholder={CREDITS_PLACEHOLDER}>
      {(overview) => <CreditsView overview={overview} canBuy={canBuy} monthLabel={monthLabel} />}
    </LazyData>
  )
}
