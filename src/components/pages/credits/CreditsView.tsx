// View /credits (ADR-296 business redesign) — port y nguyên template .astro
// sang React cho shell-first (ADR-351). MỘT đường code cho cả hai trạng thái:
// nhận `overview` là data thật hoặc CREDITS_PLACEHOLDER (khi chưa fetch xong);
// mỗi vùng phụ thuộc data bọc <Bone> — khung card, tiêu đề, chú thích tĩnh hiện
// ngay từ shell. Mọi chuỗi hiển thị/class precompute trong thân component.
import { Bone } from '@/components/skeletons/Bone'
import { CheckIcon, SparklesIcon } from 'lucide-react'
import type { CreditsOverview } from '@/lib/credits-stats'
import type { LlmTask } from '@/lib/llm/usage'
import { MATCH_CREDITS_DEFAULT } from '@/lib/credits'
import { formatBudget } from '@/lib/labels'

// ---- Dữ liệu mẫu dựng skeleton: số lượng/độ dài ĐẠI DIỆN dữ liệu thật ----
export const CREDITS_PLACEHOLDER: CreditsOverview = {
  balances: { credits: 12 },
  orders: [0, 1, 2, 3].map((i) => ({
    code: `VNH0000${i}`,
    packId: 'pack_10',
    credits: 10,
    amountVnd: 99000,
    status: 'expired',
    paidAt: null,
    createdAt: '2026-11-20 00:00:00',
  })),
  monthUsage: [
    { task: 'match', runs: 18 },
    { task: 'coach', runs: 8 },
    { task: 'tailor', runs: 2 },
    { task: 'roadmap', runs: 1 },
  ],
}

// ---- Cách tính credit: 3 quy tắc, card phụ gọn cột phải (tĩnh — không data) ----
const CREDIT_RULES = [
  'Mỗi lần chạy AI — quét việc hoặc tạo mới kết quả — tốn đúng 1 Job.',
  'Không tính khi: kết quả trùng chưa đổi (cache), hoặc hệ thống lỗi (Job được hoàn lại).',
  'Dùng chung cho mọi công cụ: tìm việc, CV riêng, lộ trình học, kế hoạch, chiến lược phỏng vấn, chấm lại điểm.',
]

const TASK_LABELS: Record<LlmTask, string> = {
  match: 'Tìm việc',
  extract: 'Đọc hồ sơ CV',
  roadmap: 'Lộ trình học',
  plan: 'Kế hoạch phỏng vấn',
  tailor: 'CV tối ưu',
  coach: 'Coach phỏng vấn',
}

const ORDER_STATUS_VIEWS: Record<string, { label: string; cls: string }> = {
  pending: { label: 'Đang chờ thanh toán', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  paid: { label: 'Đã thanh toán', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  mismatch: { label: 'Sai số tiền', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  cancelled: { label: 'Đã huỷ', cls: 'bg-muted text-muted-foreground border-border' },
  expired: { label: 'Đã hết hạn', cls: 'bg-muted text-muted-foreground border-border' },
  refunded: { label: 'Đã hoàn tiền', cls: 'bg-red-50 text-red-700 border-red-200' },
}

const PACK_TITLES: Record<string, string> = { pack_10: 'Gói 10 Job', pack_25: 'Gói 25 Job' }

// ---- Class dùng chung (precompute) ----
const CARD_CLS = 'overflow-hidden rounded-xl border border-border/80 bg-card'
const MICRO_LABEL_CLS = 'text-[11px] font-semibold uppercase tracking-[0.13em] text-muted-foreground'
const TH_CLS = 'text-[10.5px] font-semibold uppercase tracking-[0.09em] text-muted-foreground'
// Grid cột bảng giao dịch: mã đơn | gói | số tiền | trạng thái | thời gian | hành động
const ORDER_GRID_COLS_CLS = 'sm:grid-cols-[104px_minmax(0,1fr)_118px_150px_104px_auto]'
const ORDER_ROW_CLS = `flex flex-col gap-1.5 px-5 py-3.5 transition-colors hover:bg-muted/30 sm:grid sm:items-center sm:gap-4 sm:px-6 sm:py-3 ${ORDER_GRID_COLS_CLS}`

function fmtDate(s: string): string {
  return `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`
}

function BalanceCard({ overview }: { overview: CreditsOverview }) {
  // ---- Số dư (ADR-296): "X / 20" + bar phần CÒN; nạp thêm vượt 20 → bar cap 100%. ----
  const credits = overview.balances.credits
  const freeRemaining = Math.min(credits, MATCH_CREDITS_DEFAULT)
  const creditsLow = credits <= 3 // cảnh báo sớm — còn ≤3 credit
  const creditsLeftPct = Math.min(100, Math.round((credits / MATCH_CREDITS_DEFAULT) * 100))
  const creditsLeftWidthStyle = { width: `${creditsLeftPct}%` }
  const creditsBarFillCls = creditsLow ? 'bg-amber-500' : 'bg-primary'
  const creditsPctCls = creditsLow ? 'text-amber-700' : 'text-primary'
  const freeLeftText = `Còn ${freeRemaining}/${MATCH_CREDITS_DEFAULT} · ${creditsLeftPct}%`
  const toppedUp = Math.max(0, credits - MATCH_CREDITS_DEFAULT)
  const toppedUpNote: string | null = toppedUp > 0 ? `Đã nạp thêm ${toppedUp} Job ngoài mức miễn phí.` : null

  // ---- Chỉ số phụ trong card số dư: metric strip hairline ----
  const monthTotal = overview.monthUsage.reduce((sum, u) => sum + u.runs, 0)
  const pendingCount = overview.orders.filter((o) => o.status === 'pending').length
  const balanceMetrics = [
    { key: 'm', label: 'Đã dùng tháng này', value: String(monthTotal), unit: 'lượt' },
    { key: 'o', label: 'Giao dịch', value: String(overview.orders.length), unit: 'đơn' },
    { key: 'p', label: 'Đơn chờ thanh toán', value: String(pendingCount), unit: 'đơn' },
  ]

  return (
    <article aria-labelledby="balance-title" className={`flex flex-col p-5 sm:p-6 lg:col-span-7 lg:p-7 ${CARD_CLS}`}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <SparklesIcon className="size-4 shrink-0 text-primary" aria-hidden="true" />
          <h2 id="balance-title" className={MICRO_LABEL_CLS}>Số dư Job AI</h2>
        </div>
        {creditsLow && (
          <span className="shrink-0 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-700">
            Sắp hết — nên nạp thêm
          </span>
        )}
      </div>

      <Bone id="balance-number" index={0} className="mt-4 w-fit">
        <p className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
          <span className="text-[46px] leading-none font-semibold tracking-[-0.045em] tabular-nums text-foreground sm:text-[56px]">{credits}</span>
          <span className="text-base font-medium text-muted-foreground">Job còn lại</span>
        </p>
      </Bone>

      <Bone id="balance-bar" index={1} className="mt-5">
        <div>
          <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Tỷ lệ mức miễn phí còn lại" aria-valuemin={0} aria-valuemax={100} aria-valuenow={creditsLeftPct}>
            <div className={`h-full rounded-full transition-[width] ${creditsBarFillCls}`} style={creditsLeftWidthStyle}></div>
          </div>
          <div className="mt-2.5 flex items-center justify-between gap-3 text-xs">
            <span className="text-muted-foreground">Mức miễn phí: <span className="font-semibold tabular-nums text-foreground">{MATCH_CREDITS_DEFAULT}</span> Job</span>
            <span className={`font-semibold tabular-nums ${creditsPctCls}`}>{freeLeftText}</span>
          </div>
          {toppedUpNote && <p className="mt-1.5 text-xs text-muted-foreground">{toppedUpNote}</p>}
        </div>
      </Bone>

      <Bone id="balance-metrics" index={2} className="mt-6 sm:mt-auto">
        <div className="grid grid-cols-1 divide-y divide-border/70 border-t border-border/70 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          {balanceMetrics.map((m) => (
            <div key={m.key} className="flex items-baseline justify-between gap-3 py-2.5 sm:flex-col sm:items-start sm:justify-center sm:gap-1 sm:py-4 sm:pl-5 sm:first:pl-0">
              <span className="text-xs text-muted-foreground">{m.label}</span>
              <p className="text-lg font-semibold leading-none tabular-nums text-foreground">
                {m.value}<span className="ml-1 text-[11px] font-normal text-muted-foreground">{m.unit}</span>
              </p>
            </div>
          ))}
        </div>
      </Bone>
    </article>
  )
}

function UsagePanel({ overview, monthLabel }: { overview: CreditsOverview; monthLabel: string }) {
  // ---- Lượt dùng theo tính năng: bảng bar ngang (label | bar | lượt | % tổng) ----
  const monthTotal = overview.monthUsage.reduce((sum, u) => sum + u.runs, 0)
  const maxRuns = Math.max(1, ...overview.monthUsage.map((u) => u.runs))
  const usageRows = [...overview.monthUsage]
    .sort((a, b) => b.runs - a.runs)
    .map((u) => ({
      key: u.task,
      label: TASK_LABELS[u.task] ?? u.task,
      runsText: `${u.runs} lượt`,
      barWidthStyle: { width: `${Math.round((u.runs / maxRuns) * 100)}%` },
      shareText: `${monthTotal > 0 ? Math.round((u.runs / monthTotal) * 100) : 0}%`,
    }))
  const usageEmptyText =
    'Chưa có lượt chạy AI thành công nào trong tháng này. Lượt chạy sẽ xuất hiện ở đây sau lần chạy đầu tiên.'

  return (
    <section aria-labelledby="usage-title" className={CARD_CLS}>
      <div className="flex items-center justify-between gap-3 border-b border-border/70 px-5 py-3.5 sm:px-6">
        <h2 id="usage-title" className={MICRO_LABEL_CLS}>Lượt dùng theo tính năng</h2>
        <div className="flex shrink-0 items-center gap-2.5">
          <span className="hidden text-[11px] font-medium text-muted-foreground sm:inline">{monthLabel}</span>
          <Bone id="usage-total" className="w-fit rounded-full">
            <span className="rounded-full bg-muted px-2.5 py-1 text-[11px] font-semibold tabular-nums text-foreground">{monthTotal} lượt</span>
          </Bone>
        </div>
      </div>
      {usageRows.length === 0 ? (
        <p className="px-5 py-8 text-sm leading-6 text-muted-foreground sm:px-6">{usageEmptyText}</p>
      ) : (
        <ul className="divide-y divide-border/70">
          {usageRows.map((r, i) => (
            <Bone key={r.key} as="li" index={i} id={`usage-row-${r.key}`}>
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-5 py-3.5 transition-colors hover:bg-muted/30 sm:grid-cols-[172px_minmax(0,1fr)_92px_52px] sm:gap-4 sm:px-6 sm:py-3.5">
                <span className="min-w-0 truncate text-sm font-medium text-foreground">{r.label}</span>
                <span className="text-sm font-semibold tabular-nums text-foreground sm:hidden">{r.runsText}</span>
                <div className="col-span-2 h-1.5 overflow-hidden rounded-full bg-muted/80 sm:col-span-1" aria-hidden="true">
                  <div className="h-full rounded-full bg-primary/85" style={r.barWidthStyle}></div>
                </div>
                <span className="hidden text-sm font-semibold tabular-nums text-foreground sm:text-right">{r.runsText}</span>
                <span className="hidden text-xs tabular-nums text-muted-foreground sm:text-right">{r.shareText}</span>
              </div>
            </Bone>
          ))}
        </ul>
      )}
      <div className="border-t border-border/70 bg-muted/25 px-5 py-3 sm:px-6">
        <p className="max-w-[100ch] text-xs leading-5 text-muted-foreground">
          Tổng lượt chạy thành công trong tháng, không phải số Job bị trừ — có thể gồm lượt miễn phí hoặc lượt được hoàn. Chưa lưu lịch sử từng lần chạy.
        </p>
      </div>
    </section>
  )
}

function OrdersPanel({ overview, canBuy }: { overview: CreditsOverview; canBuy: boolean }) {
  // ---- Lịch sử giao dịch: bảng luôn hiển thị (ADR-296, bỏ disclosure) ----
  const orderViews = overview.orders.map((o) => {
    const status = ORDER_STATUS_VIEWS[o.status] ?? { label: o.status, cls: 'bg-muted text-muted-foreground border-border' }
    const dateSource = o.paidAt ?? o.createdAt
    return {
      code: o.code,
      packTitle: PACK_TITLES[o.packId] ?? 'Gói Job',
      creditsText: `+${o.credits} Job`,
      amountText: formatBudget(o.amountVnd, o.amountVnd, 'VND') ?? `${o.amountVnd}đ`,
      statusLabel: status.label,
      statusCls: status.cls,
      dateText: fmtDate(dateSource),
      href: o.status === 'pending' ? `/upgrade?code=${o.code}` : null,
    }
  })
  const ordersEmptyText = canBuy
    ? 'Chưa có giao dịch nào. Mở trang Nạp Job để chọn gói.'
    : 'Chưa có giao dịch nào.'
  // Footer đếm chính xác thay label tĩnh "20 gần nhất" (đủ/số thật đang có)
  const ordersShownText = `Hiển thị ${orderViews.length}/20 giao dịch gần nhất`

  return (
    <section aria-labelledby="orders-title" className={CARD_CLS}>
      <div className="flex items-center justify-between gap-3 border-b border-border/70 px-5 py-3.5 sm:px-6">
        <h2 id="orders-title" className={MICRO_LABEL_CLS}>Lịch sử giao dịch</h2>
      </div>
      {orderViews.length === 0 ? (
        <div className="px-5 py-8 sm:px-6">
          <p className="text-sm leading-6 text-muted-foreground">{ordersEmptyText}</p>
          {canBuy && (
            <a href="/upgrade" className="mt-2 inline-block text-sm font-semibold text-primary underline decoration-primary/30 underline-offset-2">Mở trang Nạp Job</a>
          )}
        </div>
      ) : (
        <>
          <div className={`hidden gap-4 bg-muted/25 px-5 py-2.5 sm:grid sm:px-6 ${ORDER_GRID_COLS_CLS}`}>
            <span className={TH_CLS}>Mã đơn</span>
            <span className={TH_CLS}>Gói Job</span>
            <span className={`${TH_CLS} text-right`}>Số tiền</span>
            <span className={TH_CLS}>Trạng thái</span>
            <span className={`${TH_CLS} text-right`}>Thời gian</span>
            <span></span>
          </div>
          <ul className="divide-y divide-border/70">
            {orderViews.map((o, i) => (
              <Bone key={i} as="li" index={i} id={`orders-row-${i}`}>
                <div className={ORDER_ROW_CLS}>
                  <div className="flex items-baseline justify-between gap-3 sm:contents">
                    <span className="min-w-0 truncate text-sm font-medium text-foreground sm:order-2">{o.packTitle}<span className="font-normal text-muted-foreground"> · {o.creditsText}</span></span>
                    <span className="shrink-0 text-sm font-semibold tabular-nums text-foreground sm:order-3 sm:text-right">{o.amountText}</span>
                  </div>
                  <div className="flex items-center justify-between gap-3 sm:contents">
                    <span className="font-mono text-[11px] tracking-wide text-muted-foreground sm:order-1">{o.code}</span>
                    <span className="text-xs tabular-nums text-muted-foreground sm:order-5 sm:text-right">{o.dateText}</span>
                  </div>
                  <div className="flex items-center gap-3 sm:contents">
                    <span className={`w-fit rounded-full border px-2.5 py-1 text-[11px] font-semibold ${o.statusCls} sm:order-4`}>{o.statusLabel}</span>
                    {o.href ? (
                      <a href={o.href} className="ml-auto text-xs font-semibold text-primary underline decoration-primary/30 underline-offset-2 sm:order-6 sm:ml-0 sm:justify-self-end">Tiếp tục</a>
                    ) : (
                      <span className="hidden sm:order-6 sm:block"></span>
                    )}
                  </div>
                </div>
              </Bone>
            ))}
          </ul>
          <div className="border-t border-border/70 bg-muted/25 px-5 py-2.5 sm:px-6">
            <Bone id="orders-footer" className="w-fit">
              <p className="text-xs text-muted-foreground">{ordersShownText}</p>
            </Bone>
          </div>
        </>
      )}
    </section>
  )
}

export interface CreditsViewProps {
  overview: CreditsOverview
  canBuy: boolean
  monthLabel: string
}

export function CreditsView({ overview, canBuy, monthLabel }: CreditsViewProps) {
  return (
    <>
      {/* Hàng A: card số dư (7/12) + cách tính credit (5/12) */}
      <section aria-labelledby="balance-title" className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:gap-5">
        <BalanceCard overview={overview} />
        <article className={`flex flex-col p-5 sm:p-6 lg:col-span-5 lg:p-7 ${CARD_CLS}`}>
          <h2 className={MICRO_LABEL_CLS}>Cách tính Job</h2>
          <ul className="mt-3 flex flex-1 flex-col divide-y divide-border/60">
            {CREDIT_RULES.map((rule) => (
              <li key={rule} className="flex items-start gap-3 py-3.5 first:pt-4 last:pb-0">
                <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-primary/[0.08] text-primary">
                  <CheckIcon className="size-3" aria-hidden="true" />
                </span>
                <p className="text-[13px] leading-5 text-muted-foreground">{rule}</p>
              </li>
            ))}
          </ul>
        </article>
      </section>

      {/* Hàng B: lượt dùng theo tính năng — bảng bar dày */}
      <UsagePanel overview={overview} monthLabel={monthLabel} />

      {/* Hàng C: lịch sử giao dịch — bảng luôn hiển thị (ADR-296) */}
      <OrdersPanel overview={overview} canBuy={canBuy} />
    </>
  )
}
