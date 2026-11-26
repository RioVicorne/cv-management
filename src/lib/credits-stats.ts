// Tổng quan credit/lượt dùng của MỘT user (ADR-224; ADR-285 bỏ vé việc) —
// composition layer gom dữ liệu rải rác (users / orders / llm_usage) thành một
// payload duy nhất cho trang /credits và GET /api/credits/overview; sau này
// MCP tool hay widget đều gọi lại đây. KHÔNG tạo ledger credit_events (chốt
// ADR-224): số dư lấy thẳng từ users (chính xác tuyệt đối), lượt dùng tháng
// là proxy đếm từ llm_usage (gần đúng — gồm cả lượt chạy miễn phí đầu tiên).
//
// Kiến trúc: usage gọi service module sở hữu bảng (llm/usage.ts); orders
// query đặt ngay đây vì src/lib/billing/orders.ts là write-path đang được mở
// rộng riêng (trang /upgrade, ADR-235) — SELECT read-only này không cần đụng
// module đó.

import {
  hasSuccessfulUsage,
  monthUsageByTask,
  usageByDay,
  usageByTaskInWindow,
  type MonthTaskUsage,
} from '@/lib/llm/usage';
import type { OrderStatus } from '@/lib/billing/orders';

export interface CreditsBalance {
  /** Số credit AI còn lại — pool chung mọi tính năng AI (ADR-285). */
  credits: number;
}

export interface CreditsOrderView {
  code: string;
  packId: string;
  credits: number;
  amountVnd: number;
  status: OrderStatus;
  paidAt: string | null;
  createdAt: string;
}

export interface CreditsOverview {
  balances: CreditsBalance;
  /** 20 đơn gần nhất (pending lên đầu, còn lại theo ngày tạo) — lịch sử mua. */
  orders: CreditsOrderView[];
  /** Lượt chạy thật tháng hiện tại nhóm theo tính năng. */
  monthUsage: MonthTaskUsage[];
}

const ORDER_HISTORY_LIMIT = 20;

interface OrderStatRow {
  code: string;
  pack_id: string;
  credits: number;
  amount_vnd: number;
  status: string;
  paid_at: string | null;
  created_at: string;
}

async function listOrdersForStats(db: D1Database, userId: string): Promise<CreditsOrderView[]> {
  const { results } = await db
    .prepare(
      `SELECT code, pack_id, credits, amount_vnd, status, paid_at, created_at
       FROM orders
       WHERE user_id = ?
       ORDER BY CASE WHEN status = 'pending' THEN 0 ELSE 1 END, created_at DESC
       LIMIT ?`
    )
    .bind(userId, ORDER_HISTORY_LIMIT)
    .all<OrderStatRow>();
  return (results ?? []).map((r) => ({
    code: r.code,
    packId: r.pack_id,
    credits: r.credits,
    amountVnd: r.amount_vnd,
    status: r.status as OrderStatus,
    paidAt: r.paid_at,
    createdAt: r.created_at,
  }));
}

/**
 * Gom toàn bộ dữ liệu trang /credits cho 1 user. Caller đã có SessionUser thì
 * truyền sẵn `balances` (Astro.locals.user.matchCredits) để tiết kiệm 1 query
 * — để trống sẽ tự đọc từ users.
 */
export async function getCreditsOverview(
  db: D1Database,
  userId: string,
  balances?: CreditsBalance
): Promise<CreditsOverview> {
  const [balanceRow, orders, usage] = await Promise.all([
    balances
      ? Promise.resolve(balances)
      : db
          .prepare('SELECT match_credits AS credits FROM users WHERE id = ?')
          .bind(userId)
          .first<CreditsBalance>(),
    listOrdersForStats(db, userId),
    monthUsageByTask(db, userId),
  ]);
  return {
    balances: balanceRow ?? { credits: 0 },
    orders,
    monthUsage: usage,
  };
}

// ---- Kỳ xem lượt dùng + thống kê theo ngày (ADR-353) ----
// Trang /credits v2 lấy lượt dùng từ đây thay vì `monthUsage` ở trên (cắt theo
// UTC): ngày/tháng tính theo giờ Việt Nam để khớp với cái người dùng nhìn thấy.
// `monthUsage` giữ nguyên cho GET /api/credits/overview.

export const USAGE_PERIODS = [
  { id: '7d', days: 7 },
  { id: '30d', days: 30 },
  { id: 'month', days: 0 },
] as const;
export type UsagePeriodId = (typeof USAGE_PERIODS)[number]['id'];

export interface UsagePeriod {
  id: UsagePeriodId;
  /** Nhãn nút chọn kỳ: "7 ngày", "30 ngày", "Tháng này". */
  label: string;
  /** Dạng trong câu: "7 ngày qua", "30 ngày qua", "tháng này". */
  phrase: string;
  /** YYYY-MM-DD, bao gồm hai đầu. */
  since: string;
  until: string;
}

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const PERIOD_TEXT: Record<UsagePeriodId, { label: string; phrase: string }> = {
  '7d': { label: '7 ngày', phrase: '7 ngày qua' },
  '30d': { label: '30 ngày', phrase: '30 ngày qua' },
  month: { label: 'Tháng này', phrase: 'tháng này' },
};

/** Chuyển giá trị query `?ky=` thành khoảng ngày theo giờ Việt Nam; giá trị lạ → "Tháng này". */
export function resolveUsagePeriod(raw: string | string[] | undefined, now = new Date()): UsagePeriod {
  const hit = USAGE_PERIODS.find((p) => p.id === raw);
  const id: UsagePeriodId = hit?.id ?? 'month';
  const base = Number.isNaN(now.getTime()) ? Date.now() : now.getTime();
  const today = new Date(base + VN_OFFSET_MS);
  const y = today.getUTCFullYear();
  const m = today.getUTCMonth();
  const d = today.getUTCDate();
  const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
  return {
    id,
    ...PERIOD_TEXT[id],
    since: iso(hit?.days ? Date.UTC(y, m, d - (hit.days - 1)) : Date.UTC(y, m, 1)),
    until: iso(Date.UTC(y, m, d)),
  };
}

export interface UsageDay {
  /** YYYY-MM-DD theo giờ Việt Nam. */
  date: string;
  /** dd/mm. */
  label: string;
  runs: number;
}

export interface UsagePeriodStats {
  period: UsagePeriod;
  /** Đủ mọi ngày của kỳ — ngày không có lượt chạy vẫn có (runs = 0). */
  days: UsageDay[];
  total: number;
  max: number;
  /** Chỉ tính năng có lượt chạy, runs giảm dần. */
  byTask: MonthTaskUsage[];
}

/** Lượt chạy thật theo ngày + theo tính năng trong một kỳ (biểu đồ + bảng trang /credits). */
export async function getUsagePeriodStats(
  db: D1Database,
  userId: string,
  period: UsagePeriod
): Promise<UsagePeriodStats> {
  const window = { since: period.since, until: period.until };
  const [byDay, byTask] = await Promise.all([
    usageByDay(db, userId, window),
    usageByTaskInWindow(db, userId, window),
  ]);
  const runs = new Map(byDay.map((r) => [r.day, r.runs]));
  const days: UsageDay[] = [];
  const from = Date.parse(`${period.since}T00:00:00Z`);
  const to = Date.parse(`${period.until}T00:00:00Z`);
  for (let t = from; t <= to; t += 86_400_000) {
    const date = new Date(t).toISOString().slice(0, 10);
    days.push({ date, label: `${date.slice(8, 10)}/${date.slice(5, 7)}`, runs: runs.get(date) ?? 0 });
  }
  return {
    period,
    days,
    total: days.reduce((sum, d) => sum + d.runs, 0),
    max: days.reduce((m, d) => Math.max(m, d.runs), 0),
    byTask: [...byTask].sort((a, b) => b.runs - a.runs),
  };
}

/**
 * Tài khoản đã "bắt đầu dùng": đã từng chạy AI thành công hoặc đã có đơn mua
 * gói. Cảnh báo "sắp hết Job" trên /credits và /upgrade chỉ hiện với tài khoản
 * này — tài khoản mới có đúng mức miễn phí (3 Job) không bị báo (ADR-353/354).
 */
export async function hasAccountActivity(db: D1Database, userId: string): Promise<boolean> {
  const [used, bought] = await Promise.all([
    hasSuccessfulUsage(db, userId),
    db.prepare('SELECT EXISTS(SELECT 1 FROM orders WHERE user_id = ?) AS ok').bind(userId).first<{ ok: number }>(),
  ]);
  return used || (bought?.ok ?? 0) > 0;
}

/**
 * Ước số ngày số Job còn lại đủ dùng, theo nhịp dùng trung bình mỗi ngày đã qua
 * của kỳ (lượt chạy ÷ số ngày). `null` = chưa có lượt chạy để ước; 0 = đã hết Job.
 * Là ƯỚC TÍNH thô: lượt chạy gồm cả lượt miễn phí/được hoàn, không phải số Job trừ.
 */
export function estimateDaysLeft(credits: number, periodRuns: number, elapsedDays: number): number | null {
  if (credits <= 0) return 0;
  if (periodRuns <= 0 || elapsedDays <= 0) return null;
  return credits / (periodRuns / elapsedDays);
}
