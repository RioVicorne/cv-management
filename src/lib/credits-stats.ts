// Tổng quan credit/lượt dùng của MỘT user (ADR-224) — composition layer gom
// dữ liệu rải rác (users / followup_tickets / orders / llm_usage) thành một
// payload duy nhất cho trang /credits và GET /api/credits/overview; sau này
// MCP tool hay widget đều gọi lại đây. KHÔNG tạo ledger credit_events (chốt
// ADR-224): số dư lấy thẳng từ users (chính xác tuyệt đối), lượt dùng tháng
// là proxy đếm từ llm_usage (gần đúng — gồm cả lượt chạy miễn phí đầu tiên).
//
// Kiến trúc: tickets/usage gọi service module sở hữu bảng (credits.ts,
// llm/usage.ts); orders query đặt ngay đây vì src/lib/billing/orders.ts là
// write-path đang được mở rộng riêng (trang /upgrade, ADR-235) — SELECT read-only
// này không cần đụng module đó.

import { listActiveTickets, type ActiveTicketView } from '@/lib/credits';
import { monthUsageByTask, type MonthTaskUsage } from '@/lib/llm/usage';
import type { OrderStatus } from '@/lib/billing/orders';

export interface CreditsBalance {
  matchCredits: number;
  followupCredits: number;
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
  /** Vé còn hạn, sắp hết hạn lên đầu. */
  tickets: ActiveTicketView[];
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
 * truyền sẵn `balances` (Astro.locals.user.matchCredits/followupCredits) để
 * tiết kiệm 1 query — để trống sẽ tự đọc từ users.
 */
export async function getCreditsOverview(
  db: D1Database,
  userId: string,
  balances?: CreditsBalance
): Promise<CreditsOverview> {
  const [balanceRow, tickets, orders, usage] = await Promise.all([
    balances
      ? Promise.resolve(balances)
      : db
          .prepare('SELECT match_credits AS matchCredits, followup_credits AS followupCredits FROM users WHERE id = ?')
          .bind(userId)
          .first<CreditsBalance>(),
    listActiveTickets(db, userId),
    listOrdersForStats(db, userId),
    monthUsageByTask(db, userId),
  ]);
  return {
    balances: balanceRow ?? { matchCredits: 0, followupCredits: 0 },
    tickets,
    orders,
    monthUsage: usage,
  };
}
