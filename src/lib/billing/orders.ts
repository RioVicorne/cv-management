// Service đơn mua gói việc + đối soát SePay (ADR-198). Mỗi đơn có mã memo
// 8 ký tự 1-lần-dùng ('VNH' + 5 ký tự không mơ hồ) in trong nội dung chuyển
// khoản; đối soát 3 điều kiện của owner: đơn pending + đúng số tiền + bank
// txn id chưa xử lý (PK sepay_events chặn webhook trùng trước khi đụng đơn).
// markPaid chạy 1 D1 batch: UPDATE orders (guard status='pending') → UPDATE
// users cộng followup_credits (guard vé txn vừa ghi xong tồn tại) — cùng
// transaction nên không có trạng thái "trừ/thiếu nửa chừng".

import type { CreditPack } from '@/lib/billing/packs';

export const ORDER_CODE_PREFIX = 'VNH';
export const ORDER_TTL_HOURS = 24;
export const MAX_PENDING_ORDERS = 3;

/** Bỏ 0/O/1/I (và L) — đọc nhầm khi user gõ tay mã vào app ngân hàng. */
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_SUFFIX_LENGTH = 5;

export type OrderStatus = 'pending' | 'paid' | 'mismatch' | 'cancelled' | 'expired';

export interface OrderRow {
  id: string;
  code: string;
  userId: string;
  packId: string;
  credits: number;
  amountVnd: number;
  status: OrderStatus;
  sepayTxnId: string | null;
  paidAmountVnd: number | null;
  paidAt: string | null;
  createdAt: string;
  expiresAt: string;
}

interface OrderDbRow {
  id: string;
  code: string;
  user_id: string;
  pack_id: string;
  credits: number;
  amount_vnd: number;
  status: string;
  sepay_txn_id: string | null;
  paid_amount_vnd: number | null;
  paid_at: string | null;
  created_at: string;
  expires_at: string;
}

function toOrder(row: OrderDbRow): OrderRow {
  return {
    id: row.id,
    code: row.code,
    userId: row.user_id,
    packId: row.pack_id,
    credits: row.credits,
    amountVnd: row.amount_vnd,
    status: row.status as OrderStatus,
    sepayTxnId: row.sepay_txn_id,
    paidAmountVnd: row.paid_amount_vnd,
    paidAt: row.paid_at,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  };
}

const ORDER_COLUMNS =
  'id, code, user_id, pack_id, credits, amount_vnd, status, sepay_txn_id, paid_amount_vnd, paid_at, created_at, expires_at';

/** Sinh mã memo 'VNH' + 5 ký tự — pure, test riêng. */
export function generateOrderCode(): string {
  let suffix = '';
  const bytes = new Uint8Array(CODE_SUFFIX_LENGTH);
  crypto.getRandomValues(bytes);
  for (let i = 0; i < CODE_SUFFIX_LENGTH; i++) {
    suffix += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return ORDER_CODE_PREFIX + suffix;
}

/** Chuyển đơn pending quá 24h sang 'expired' (lazy — tiền về muộn vẫn do admin duyệt). */
export async function expireStaleOrders(db: D1Database): Promise<void> {
  await db
    .prepare("UPDATE orders SET status = 'expired' WHERE status = 'pending' AND expires_at <= datetime('now')")
    .run();
}

export type CreateOrderResult =
  | { ok: true; order: OrderRow; reused: boolean }
  | { ok: false; reason: 'too_many_pending' };

export async function createOrder(db: D1Database, userId: string, pack: CreditPack): Promise<CreateOrderResult> {
  await expireStaleOrders(db);

  // Tận dụng đơn pending cùng gói cùng giá (chưa QR lại đơn mới gây rác)
  const reusable = await db
    .prepare(
      `SELECT ${ORDER_COLUMNS} FROM orders
       WHERE user_id = ? AND pack_id = ? AND amount_vnd = ? AND status = 'pending'
         AND expires_at > datetime('now')
       ORDER BY created_at DESC LIMIT 1`
    )
    .bind(userId, pack.id, pack.amountVnd)
    .first<OrderDbRow>();
  if (reusable) return { ok: true, order: toOrder(reusable), reused: true };

  const pending = await db
    .prepare("SELECT COUNT(*) AS n FROM orders WHERE user_id = ? AND status = 'pending' AND expires_at > datetime('now')")
    .bind(userId)
    .first<{ n: number }>();
  if ((pending?.n ?? 0) >= MAX_PENDING_ORDERS) return { ok: false, reason: 'too_many_pending' };

  for (let attempt = 0; attempt < 4; attempt++) {
    const id = crypto.randomUUID();
    const code = generateOrderCode();
    try {
      await db
        .prepare(
          `INSERT INTO orders (id, code, user_id, pack_id, credits, amount_vnd, status, expires_at)
           VALUES (?, ?, ?, ?, ?, ?, 'pending', datetime('now', '+24 hours'))`
        )
        .bind(id, code, userId, pack.id, pack.credits, pack.amountVnd)
        .run();
      const row = await db.prepare(`SELECT ${ORDER_COLUMNS} FROM orders WHERE id = ?`).bind(id).first<OrderDbRow>();
      if (row) return { ok: true, order: toOrder(row), reused: false };
    } catch (err) {
      // Trùng code (UNIQUE) hiếm — sinh lại; lỗi khác ném tiếp
      const msg = String(err);
      if (!/UNIQUE|constraint/i.test(msg)) throw err;
    }
  }
  throw new Error('Không sinh được mã đơn duy nhất sau 4 lần thử.');
}

export async function getOrderByCode(db: D1Database, code: string): Promise<OrderRow | null> {
  const row = await db.prepare(`SELECT ${ORDER_COLUMNS} FROM orders WHERE UPPER(code) = ?`).bind(code.toUpperCase()).first<OrderDbRow>();
  return row ? toOrder(row) : null;
}

export async function getOrderForUser(db: D1Database, userId: string, code: string): Promise<OrderRow | null> {
  const order = await getOrderByCode(db, code);
  return order && order.userId === userId ? order : null;
}

// ===== Đối soát SePay (ADR-198) =====

export interface SepayTxnInfo {
  txnId: string;
  accountNumber: string;
  transferType: string;
  code: string;
  transferAmount: number;
}

export type ReconcileAction =
  | { kind: 'pay'; order: OrderRow }
  | { kind: 'mismatch'; order: OrderRow }
  | { kind: 'unmatched' };

/**
 * Quyết định đối soát cho 1 giao dịch — pure để test đủ nhánh:
 * - 'pay': đơn pending khớp mã memo VÀ đúng số tiền;
 * - 'mismatch': khớp mã nhưng sai số tiền (admin duyệt tay ở /admin/payments);
 * - 'unmatched': không có đơn pending nào khớp mã (user gõ sai nội dung / spam).
 * Giao dịch rút tiền / sai tài khoản đã bị lọc ở webhook trước khi vào đây.
 */
export function decideReconciliation(txn: SepayTxnInfo, order: OrderRow | null): ReconcileAction {
  if (!order) return { kind: 'unmatched' };
  if (txn.transferAmount !== order.amountVnd) return { kind: 'mismatch', order };
  return { kind: 'pay', order };
}

/**
 * Ghi nhận webhook vào sepay_events (PK txn_id). Trả false khi txn đã có —
 * webhook bị Sepay retry tới 7 lần (Fibonacci) nên lớp dedup này chạy TRƯỚC
 * mọi xử lý để idempotent tuyệt đối.
 */
export async function recordSepayEvent(
  db: D1Database,
  txnId: string,
  payloadJson: string,
  matchedOrderId: string | null
): Promise<boolean> {
  const res = await db
    .prepare('INSERT OR IGNORE INTO sepay_events (txn_id, payload_json, matched_order_id) VALUES (?, ?, ?)')
    .bind(txnId, payloadJson, matchedOrderId)
    .run();
  return (res.meta.changes ?? 0) > 0;
}

export async function setEventMatchedOrder(db: D1Database, txnId: string, orderId: string): Promise<void> {
  await db.prepare('UPDATE sepay_events SET matched_order_id = ? WHERE txn_id = ?').bind(orderId, txnId).run();
}

/**
 * Mark paid + cộng việc trong 1 D1 batch (transaction nguyên tố). Check status
 * TRƯỚC batch rồi early-return — batch luôn chạy đủ 2 lệnh nên tuyệt đối không
 * gọi khi đơn đã paid (stmt2 cộng việc vô điều kiện một khi EXISTS thấy sepay_txn_id
 * của lần trả trước). Các guard trong batch là lớp an toàn cho race khác-txn:
 * stmt2 chỉ cộng khi stmt1 vừa ghi paid với đúng txn NÀY.
 * Trả false khi đơn không còn pending (đã xử lý rồi).
 */
export async function markPaid(
  db: D1Database,
  order: OrderRow,
  txnId: string,
  paidAmountVnd: number,
  metaJson: string
): Promise<boolean> {
  const current = await db.prepare('SELECT status FROM orders WHERE id = ?').bind(order.id).first<{ status: string }>();
  if (!current || current.status !== 'pending') return false;

  const results = await db.batch([
    db
      .prepare(
        `UPDATE orders
         SET status = 'paid', sepay_txn_id = ?, paid_amount_vnd = ?, paid_at = datetime('now'), meta_json = ?
         WHERE id = ? AND status = 'pending'`
      )
      .bind(txnId, paidAmountVnd, metaJson, order.id),
    db
      .prepare(
        `UPDATE users SET followup_credits = followup_credits + ?
         WHERE id = ? AND EXISTS (
           SELECT 1 FROM orders WHERE id = ? AND status = 'paid' AND sepay_txn_id = ?
         )`
      )
      .bind(order.credits, order.userId, order.id, txnId),
  ]);
  return (results[0].meta.changes ?? 0) > 0;
}

/** Đơn khớp mã nhưng sai số tiền → để admin duyệt tay (không cộng việc). */
export async function markMismatch(db: D1Database, order: OrderRow, txnId: string, paidAmountVnd: number, metaJson: string): Promise<void> {
  await db
    .prepare(
      `UPDATE orders
       SET status = 'mismatch', sepay_txn_id = ?, paid_amount_vnd = ?, meta_json = ?
       WHERE id = ? AND status = 'pending'`
    )
    .bind(txnId, paidAmountVnd, metaJson, order.id)
    .run();
}

/**
 * Admin duyệt tay đơn pending/mismatch (tiền thực đã về nhưng lệch đối soát tự
 * động) → paid + cộng việc. Tuần tự có early-return theo status: click lần 2
 * (hoặc 2 admin song song) không bao giờ cộng đôi — ai nhận được changes>0
 * người đó cộng. Rủi ro kẹt giữa 2 lệnh (paid mà chưa cộng việc) rất hiếm với
 * thao tác admin; audit log ghi rõ actor để xử lý thủ công nếu xảy ra.
 */
export async function manualConfirm(db: D1Database, orderId: string, actor: string): Promise<{ order: OrderRow; credited: boolean } | null> {
  const order = await db.prepare(`SELECT ${ORDER_COLUMNS} FROM orders WHERE id = ?`).bind(orderId).first<OrderDbRow>();
  if (!order) return null;
  if (order.status !== 'pending' && order.status !== 'mismatch') return { order: toOrder(order), credited: false };

  const meta = JSON.stringify({ confirmedBy: actor, confirmedAt: new Date().toISOString(), prevStatus: order.status });
  const res = await db
    .prepare(
      `UPDATE orders
       SET status = 'paid', paid_amount_vnd = COALESCE(paid_amount_vnd, amount_vnd),
           paid_at = datetime('now'), meta_json = ?
       WHERE id = ? AND status IN ('pending','mismatch')`
    )
    .bind(meta, orderId)
    .run();
  const credited = (res.meta.changes ?? 0) > 0;
  if (credited) {
    await db.prepare('UPDATE users SET followup_credits = followup_credits + ? WHERE id = ?').bind(order.credits, order.user_id).run();
  }
  const updated = await db.prepare(`SELECT ${ORDER_COLUMNS} FROM orders WHERE id = ?`).bind(orderId).first<OrderDbRow>();
  if (!updated) return null;
  return { order: toOrder(updated), credited };
}

export interface AdminOrderView extends OrderRow {
  userEmail: string | null;
}

export async function listOrdersForAdmin(db: D1Database, status: OrderStatus | null, limit = 50): Promise<AdminOrderView[]> {
  const base = `SELECT o.id, o.code, o.user_id, o.pack_id, o.credits, o.amount_vnd, o.status, o.sepay_txn_id,
                       o.paid_amount_vnd, o.paid_at, o.created_at, o.expires_at, u.email AS user_email
                FROM orders o LEFT JOIN users u ON u.id = o.user_id`;
  const { results } = status
    ? await db.prepare(`${base} WHERE o.status = ? ORDER BY o.created_at DESC LIMIT ?`).bind(status, limit).all<OrderDbRow & { user_email: string | null }>()
    : await db.prepare(`${base} ORDER BY o.created_at DESC LIMIT ?`).bind(limit).all<OrderDbRow & { user_email: string | null }>();
  return results.map((r) => ({ ...toOrder(r), userEmail: r.user_email }));
}

export interface SepayEventView {
  txnId: string;
  payloadJson: string;
  receivedAt: string;
  matchedOrderId: string | null;
}

export async function listUnmatchedEvents(db: D1Database, limit = 30): Promise<SepayEventView[]> {
  const { results } = await db
    .prepare('SELECT txn_id, payload_json, received_at, matched_order_id FROM sepay_events WHERE matched_order_id IS NULL ORDER BY received_at DESC LIMIT ?')
    .bind(limit)
    .all<{ txn_id: string; payload_json: string; received_at: string; matched_order_id: string | null }>();
  return results.map((r) => ({ txnId: r.txn_id, payloadJson: r.payload_json, receivedAt: r.received_at, matchedOrderId: r.matched_order_id }));
}
