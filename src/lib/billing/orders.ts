// Service đơn mua gói việc + đối soát SePay (ADR-198). Mỗi đơn có mã memo
// 8 ký tự 1-lần-dùng ('VNH' + 5 ký tự không mơ hồ) in trong nội dung chuyển
// khoản; đối soát 3 điều kiện của owner: đơn pending + đúng số tiền + bank
// txn id chưa xử lý (PK sepay_transactions chặn webhook trùng trước khi đụng đơn).
// markPaid chạy 1 D1 batch: UPDATE orders (guard status='pending') → UPDATE
// users cộng match_credits (credit chung ADR-285) (guard vé txn vừa ghi xong tồn tại) →
// INSERT credit_transactions dòng topup (ADR-299) — cùng transaction nên không
// có trạng thái "trừ/thiếu nửa chừng".

import type { CreditPack } from '@/lib/billing/packs';

export const ORDER_CODE_PREFIX = 'VNH';
/** ADR-230: đơn chỉ giữ hiệu lực 5 phút — thanh toán là ý định tức thời (quét
 *  QR ngay); tiền về muộn hơn vẫn vào sổ SePay và admin duyệt tay như trước. */
export const ORDER_TTL_MINUTES = 5;
export const MAX_PENDING_ORDERS = 3;

/** Bỏ 0/O/1/I (và L) — đọc nhầm khi user gõ tay mã vào app ngân hàng. */
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_SUFFIX_LENGTH = 5;

export type OrderStatus = 'pending' | 'paid' | 'mismatch' | 'cancelled' | 'expired' | 'refunded';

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

/** Chuyển đơn pending quá TTL (5p — ADR-230) sang 'expired' (lazy — tiền về muộn vẫn do admin duyệt). */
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
           VALUES (?, ?, ?, ?, ?, ?, 'pending', datetime('now', '+5 minutes'))`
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

/**
 * User chủ động hủy đơn pending từ trang checkout (ADR-232) — "Hủy thanh
 * toán". 1 statement atomic guard đủ 3 điều kiện: đúng mã + đúng user +
 * đang pending (đơn paid/mismatch/expired không đụng). Trả false khi không
 * khớp (caller đọc lại trạng thái thật để trả lời).
 */
export async function cancelPendingOrder(db: D1Database, userId: string, code: string): Promise<boolean> {
  const res = await db
    .prepare("UPDATE orders SET status = 'cancelled' WHERE UPPER(code) = ? AND user_id = ? AND status = 'pending'")
    .bind(code.toUpperCase(), userId)
    .run();
  return (res.meta.changes ?? 0) > 0;
}

export async function getOrderForUser(db: D1Database, userId: string, code: string): Promise<OrderRow | null> {
  const order = await getOrderByCode(db, code);
  return order && order.userId === userId ? order : null;
}

/** Đơn pending còn hạn của user — trang Nâng cấp /upgrade hiện "đơn chờ thanh toán" (ADR-223). */
export async function listPendingOrdersForUser(db: D1Database, userId: string, limit = 3): Promise<OrderRow[]> {
  const { results } = await db
    .prepare(
      `SELECT ${ORDER_COLUMNS} FROM orders
       WHERE user_id = ? AND status = 'pending' AND expires_at > datetime('now')
       ORDER BY created_at DESC LIMIT ?`
    )
    .bind(userId, limit)
    .all<OrderDbRow>();
  return results.map(toOrder);
}

// ===== Đối soát SePay (ADR-198) =====

/** Env subset để đọc cấu hình STK nhận đối soát (webhook + /admin/payments). */
export interface SepayAccountEnv {
  SEPAY_WEBHOOK_ACCOUNTS?: string;
  SEPAY_WEBHOOK_ACCOUNT?: string;
  SEPAY_BANK_ACCOUNT?: string;
}

/**
 * Danh sách STK nhận được đối soát (ADR-297): SEPAY_WEBHOOK_ACCOUNTS cho phép
 * NHIỀU tài khoản — prod chạy song song giao dịch thật (BIDV 8886612856 qua
 * webhook Live) và giao dịch GIẢ LẬP SePay Test mode (STK sandbox riêng qua
 * webhook testmode thứ hai cùng key — thay check 1-STK của ADR-234). Phân tách
 * bằng phẩy/khoảng trắng, bỏ ô rỗng, dedupe. Rỗng → fallback chuỗi cũ:
 * SEPAY_WEBHOOK_ACCOUNT (ADR-234) → SEPAY_BANK_ACCOUNT (QR khách thấy).
 * Trả [] khi không cấu hình gì — caller phải fail-closed (F21, ADR-212).
 */
export function expectedReceivingAccounts(env: SepayAccountEnv): string[] {
  const parse = (raw: string | undefined): string[] =>
    (raw ?? '')
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  const fromList = parse(env.SEPAY_WEBHOOK_ACCOUNTS);
  if (fromList.length > 0) return [...new Set(fromList)];
  const single = parse(env.SEPAY_WEBHOOK_ACCOUNT);
  if (single.length > 0) return single;
  return parse(env.SEPAY_BANK_ACCOUNT);
}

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
 * Ghi NHẬP sổ giao dịch ngân hàng (ADR-199): mọi webhook SePay — tiền vào LẪN
 * tiền ra, kể cả giao dịch không khớp đơn/sai tài khoản — đều bung vào cột cấu
 * trúc của sepay_transactions; PK txn_id đồng thời là lớp dedup (SePay retry 7
 * lần Fibonacci). Trả false khi txn đã có → caller bỏ qua xử lý.
 */
export interface SepayTxnRecord {
  txnId: string;
  gateway: string | null;
  accountNumber: string;
  subAccount: string | null;
  transferType: string;
  amountVnd: number;
  code: string | null;
  content: string | null;
  description: string | null;
  referenceCode: string | null;
  transactionDate: string | null;
  accumulatedVnd: number | null;
}

export async function recordSepayTransaction(
  db: D1Database,
  txn: SepayTxnRecord,
  payloadJson: string
): Promise<boolean> {
  const res = await db
    .prepare(
      `INSERT OR IGNORE INTO sepay_transactions
         (txn_id, gateway, account_number, sub_account, transfer_type, amount_vnd, code,
          content, description, reference_code, transaction_date, accumulated_vnd, payload_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      txn.txnId,
      txn.gateway,
      txn.accountNumber,
      txn.subAccount,
      txn.transferType,
      txn.amountVnd,
      txn.code,
      txn.content,
      txn.description,
      txn.referenceCode,
      txn.transactionDate,
      txn.accumulatedVnd,
      payloadJson
    )
    .run();
  return (res.meta.changes ?? 0) > 0;
}

/** Gắn giao dịch vào đơn đã đối soát (pay/mismatch đều ghi vết). */
export async function markTxnMatched(db: D1Database, txnId: string, orderId: string): Promise<void> {
  await db.prepare('UPDATE sepay_transactions SET matched_order_id = ? WHERE txn_id = ?').bind(orderId, txnId).run();
}

export interface SepayTxnView {
  txnId: string;
  gateway: string | null;
  accountNumber: string | null;
  subAccount: string | null;
  transferType: string;
  amountVnd: number;
  code: string | null;
  content: string | null;
  description: string | null;
  referenceCode: string | null;
  transactionDate: string | null;
  accumulatedVnd: number | null;
  receivedAt: string;
  matchedOrderId: string | null;
  matchedOrderCode: string | null;
  /** Trạng thái đơn đã khớp (ADR-246) — 'cancelled' → sổ hiện "Đã hủy" thay "Chưa khớp". */
  matchedOrderStatus: string | null;
  matchedOrderUserId: string | null;
  matchedOrderUserName: string | null;
  matchedOrderUserEmail: string | null;
  matchedOrderPackId: string | null;
  matchedOrderCredits: number | null;
  matchedOrderAmountVnd: number | null;
  matchedOrderPaidAmountVnd: number | null;
  /** Order found by memo only; this does not mean the transaction was credited to it. */
  memoOrderId: string | null;
  memoOrderCode: string | null;
  memoOrderStatus: string | null;
  memoOrderUserId: string | null;
  memoOrderUserName: string | null;
  memoOrderUserEmail: string | null;
  memoOrderPackId: string | null;
  memoOrderCredits: number | null;
  memoOrderAmountVnd: number | null;
  memoOrderPaidAmountVnd: number | null;
  /** Nguyên văn payload webhook SePay (ADR-242) — JSON gốc chưa qua zod. */
  payloadJson: string;
}

/** Sổ giao dịch cho /admin/payments — lọc chưa khớp / loại tiền + tìm kiếm rà soát
 * (ADR-245: q khớp code/content/description/txn_id, LIKE escape chuẩn như admin/users). */
export async function listTransactionsForAdmin(
  db: D1Database,
  opts: { unmatchedOnly?: boolean; transferType?: 'in' | 'out'; q?: string; limit?: number } = {}
): Promise<SepayTxnView[]> {
  const conds: string[] = [];
  const binds: unknown[] = [];
  if (opts.unmatchedOnly) conds.push("t.matched_order_id IS NULL AND NOT EXISTS (SELECT 1 FROM orders exact WHERE exact.sepay_txn_id = t.txn_id)");
  if (opts.transferType) {
    conds.push('t.transfer_type = ?');
    binds.push(opts.transferType);
  }
  const q = opts.q?.trim();
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    conds.push(
      "(t.code LIKE ? ESCAPE '\\' OR t.content LIKE ? ESCAPE '\\' OR t.description LIKE ? ESCAPE '\\' OR t.txn_id LIKE ? ESCAPE '\\' OR linked_user.email LIKE ? ESCAPE '\\' OR linked_user.name LIKE ? ESCAPE '\\' OR memo_user.email LIKE ? ESCAPE '\\' OR memo_user.name LIKE ? ESCAPE '\\')"
    );
    binds.push(like, like, like, like, like, like, like, like);
  }
  const where = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
  const { results } = await db
    .prepare(
      `SELECT t.txn_id, t.gateway, t.account_number, t.sub_account, t.transfer_type, t.amount_vnd,
              t.code, t.content, t.description, t.reference_code, t.transaction_date, t.accumulated_vnd,
              t.received_at, t.matched_order_id,
              COALESCE(linked.id, by_txn.id) AS linked_order_id,
              COALESCE(linked.code, by_txn.code) AS matched_order_code,
              COALESCE(linked.status, by_txn.status) AS matched_order_status,
              COALESCE(linked.pack_id, by_txn.pack_id) AS matched_pack_id,
              COALESCE(linked.credits, by_txn.credits) AS matched_credits,
              COALESCE(linked.amount_vnd, by_txn.amount_vnd) AS matched_amount_vnd,
              COALESCE(linked.paid_amount_vnd, by_txn.paid_amount_vnd) AS matched_paid_amount_vnd,
              linked_user.id AS matched_user_id, linked_user.name AS matched_user_name,
              linked_user.email AS matched_user_email,
              memo.id AS memo_order_id, memo.code AS memo_order_code, memo.status AS memo_order_status,
              memo.pack_id AS memo_pack_id, memo.credits AS memo_credits,
              memo.amount_vnd AS memo_amount_vnd, memo.paid_amount_vnd AS memo_paid_amount_vnd,
              memo_user.id AS memo_user_id, memo_user.name AS memo_user_name, memo_user.email AS memo_user_email,
              t.payload_json
       FROM sepay_transactions t
       LEFT JOIN orders linked ON linked.id = t.matched_order_id
       LEFT JOIN orders by_txn ON by_txn.sepay_txn_id = t.txn_id AND linked.id IS NULL
       LEFT JOIN users linked_user ON linked_user.id = COALESCE(linked.user_id, by_txn.user_id)
       LEFT JOIN orders memo ON memo.code = t.code AND linked.id IS NULL AND by_txn.id IS NULL
       LEFT JOIN users memo_user ON memo_user.id = memo.user_id
       ${where}
       ORDER BY t.received_at DESC LIMIT ?`
    )
    .bind(...binds, opts.limit ?? 50)
    .all<{
      txn_id: string;
      gateway: string | null;
      account_number: string | null;
      sub_account: string | null;
      transfer_type: string;
      amount_vnd: number;
      code: string | null;
      content: string | null;
      description: string | null;
      reference_code: string | null;
      transaction_date: string | null;
      accumulated_vnd: number | null;
      received_at: string;
      matched_order_id: string | null;
      linked_order_id: string | null;
      matched_order_code: string | null;
      matched_order_status: string | null;
      matched_pack_id: string | null;
      matched_credits: number | null;
      matched_amount_vnd: number | null;
      matched_paid_amount_vnd: number | null;
      matched_user_id: string | null;
      matched_user_name: string | null;
      matched_user_email: string | null;
      memo_order_id: string | null;
      memo_order_code: string | null;
      memo_order_status: string | null;
      memo_pack_id: string | null;
      memo_credits: number | null;
      memo_amount_vnd: number | null;
      memo_paid_amount_vnd: number | null;
      memo_user_id: string | null;
      memo_user_name: string | null;
      memo_user_email: string | null;
      payload_json: string;
    }>();
  return results.map((r) => ({
    txnId: r.txn_id,
    gateway: r.gateway,
    accountNumber: r.account_number,
    subAccount: r.sub_account,
    transferType: r.transfer_type,
    amountVnd: r.amount_vnd,
    code: r.code,
    content: r.content,
    description: r.description,
    referenceCode: r.reference_code,
    transactionDate: r.transaction_date,
    accumulatedVnd: r.accumulated_vnd,
    receivedAt: r.received_at,
    matchedOrderId: r.linked_order_id,
    matchedOrderCode: r.matched_order_code,
    matchedOrderStatus: r.matched_order_status,
    matchedOrderUserId: r.matched_user_id,
    matchedOrderUserName: r.matched_user_name,
    matchedOrderUserEmail: r.matched_user_email,
    matchedOrderPackId: r.matched_pack_id,
    matchedOrderCredits: r.matched_credits,
    matchedOrderAmountVnd: r.matched_amount_vnd,
    matchedOrderPaidAmountVnd: r.matched_paid_amount_vnd,
    memoOrderId: r.memo_order_id,
    memoOrderCode: r.memo_order_code,
    memoOrderStatus: r.memo_order_status,
    memoOrderUserId: r.memo_user_id,
    memoOrderUserName: r.memo_user_name,
    memoOrderUserEmail: r.memo_user_email,
    memoOrderPackId: r.memo_pack_id,
    memoOrderCredits: r.memo_credits,
    memoOrderAmountVnd: r.memo_amount_vnd,
    memoOrderPaidAmountVnd: r.memo_paid_amount_vnd,
    payloadJson: r.payload_json,
  }));
}

export interface LedgerStats {
  inTodayVnd: number;
  inTodayCount: number;
  unmatchedCount: number;
  totalInVnd: number;
  pendingOrders: number;
}

/** Tổng quan sổ SePay cho stat strip /admin/payments (ADR-245). "Hôm nay" theo
 * giờ VN — received_at lưu UTC nên so date(...,'+7 hours') với date('now','+7 hours'). */
export async function getLedgerStats(db: D1Database): Promise<LedgerStats> {
  const txn = await db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN date(received_at, '+7 hours') = date('now', '+7 hours') THEN amount_vnd END), 0) AS in_today,
         COALESCE(SUM(CASE WHEN date(received_at, '+7 hours') = date('now', '+7 hours') THEN 1 END), 0) AS in_today_n,
         COALESCE(SUM(CASE WHEN matched_order_id IS NULL AND NOT EXISTS (
           SELECT 1 FROM orders exact WHERE exact.sepay_txn_id = sepay_transactions.txn_id
         ) THEN 1 END), 0) AS unmatched_n,
         COALESCE(SUM(amount_vnd), 0) AS total_in
       FROM sepay_transactions WHERE transfer_type = 'in'`
    )
    .first<{ in_today: number; in_today_n: number; unmatched_n: number; total_in: number }>();
  const pending = await db
    .prepare("SELECT COUNT(*) AS n FROM orders WHERE status = 'pending' AND expires_at > datetime('now')")
    .first<{ n: number }>();
  return {
    inTodayVnd: txn?.in_today ?? 0,
    inTodayCount: txn?.in_today_n ?? 0,
    unmatchedCount: txn?.unmatched_n ?? 0,
    totalInVnd: txn?.total_in ?? 0,
    pendingOrders: pending?.n ?? 0,
  };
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
        `UPDATE users SET match_credits = match_credits + ?
         WHERE id = ? AND EXISTS (
           SELECT 1 FROM orders WHERE id = ? AND status = 'paid' AND sepay_txn_id = ?
         )`
      )
      .bind(order.credits, order.userId, order.id, txnId),
    // ADR-299: dòng ledger topup — cùng correlation guard stmt2 (request thua
    // cuộc không cộng cũng không ghi); balance_after đọc post-credit trong
    // cùng transaction.
    db
      .prepare(
        `INSERT INTO credit_transactions (id, user_id, delta, reason, reference_type, reference_id, balance_after, meta_json)
         SELECT ?, u.id, ?, 'topup', 'order', ?, u.match_credits, ? FROM users u
         WHERE u.id = ? AND EXISTS (
           SELECT 1 FROM orders WHERE id = ? AND status = 'paid' AND sepay_txn_id = ?
         )`
      )
      .bind(crypto.randomUUID(), order.credits, order.id, metaJson, order.userId, order.id, txnId),
  ]);
  return (results[0].meta.changes ?? 0) > 0;
}

// F22 (ADR-212): markMismatch đã XÓA — sai số tiền không đổi status đơn nữa.
// Trước đây đúng 1 giao dịch nháp bôi đúng memo là khóa vĩnh viễn auto-pay của
// đơn (giao dịch ĐÚNG tiền sau đó thành 'unmatched'). Giờ giao dịch sai tiền
// chỉ được ghi sổ + liên kết matched_order_id (webhook), đơn giữ 'pending';
// 'mismatch' cũ (nếu còn row) vẫn duyệt tay được qua manualConfirm.

/**
 * Admin duyệt tay đơn pending/mismatch/expired (tiền thực đã về nhưng lệch
 * đối soát tự động — kể cả đơn đã lazy-expire, F05) → paid + cộng việc trong
 * MỘT db.batch (F18 — trước đây 2 lệnh rời, crash giữa chừng làm đơn paid mà
 * mất việc vĩnh viễn vì retry trả credited:false). Early-return theo status
 * + guard changes>0: click lần 2 (hoặc 2 admin song song) không cộng đôi.
 */
export async function manualConfirm(db: D1Database, orderId: string, actor: string): Promise<{ order: OrderRow; credited: boolean } | null> {
  const order = await db.prepare(`SELECT ${ORDER_COLUMNS} FROM orders WHERE id = ?`).bind(orderId).first<OrderDbRow>();
  if (!order) return null;
  // F05 (ADR-212): nhận cả 'expired' — tiền về muộn cho đơn hết hạn vẫn được
  // duyệt tay cộng việc, đúng lời hứa "đội ngũ sẽ đối soát và xử lý" trên UI
  // checkout và comment thiết kế (migration 0023).
  if (order.status !== 'pending' && order.status !== 'mismatch' && order.status !== 'expired') {
    return { order: toOrder(order), credited: false };
  }

  // Run-3 REG1: meta có nonce duy nhất MỖI lần confirm — statement cộng việc
  // correlate theo đúng meta của lần confirm NÀY. Guard EXISTS theo status/paid_at
  // cũ khiến request thua cuộc (stmt1 changes=0 vì winner đã set paid) vẫn cộng
  // credit lần hai khi 2 request confirm chạy chồng nhau (đã chứng minh bằng
  // sqlite: 3+25+25). Với nonce, stmt2 của loser không thấy meta của mình → no-op.
  const meta = JSON.stringify({
    confirmedBy: actor,
    confirmedAt: new Date().toISOString(),
    confirmNonce: crypto.randomUUID(),
    prevStatus: order.status,
  });
  const results = await db.batch([
    db
      .prepare(
        `UPDATE orders
         SET status = 'paid', paid_amount_vnd = COALESCE(paid_amount_vnd, amount_vnd),
             paid_at = datetime('now'), meta_json = ?
         WHERE id = ? AND status IN ('pending','mismatch','expired')`
      )
      .bind(meta, orderId),
    // Cộng việc chỉ ăn khi statement 1 của CHÍNH batch này vừa ghi meta của lần
    // confirm này (meta_json duy nhất theo nonce) — request thua cuộc không cộng
    db
      .prepare(
        `UPDATE users SET match_credits = match_credits + ?
         WHERE id = ? AND EXISTS (
           SELECT 1 FROM orders WHERE id = ? AND status = 'paid' AND meta_json = ?
         )`
      )
      .bind(order.credits, order.user_id, orderId, meta),
    // ADR-299: dòng ledger topup_manual — correlate theo nonce meta của lần
    // confirm NÀY (cùng guard stmt2).
    db
      .prepare(
        `INSERT INTO credit_transactions (id, user_id, delta, reason, reference_type, reference_id, balance_after, meta_json)
         SELECT ?, u.id, ?, 'topup_manual', 'order', ?, u.match_credits, ? FROM users u
         WHERE u.id = ? AND EXISTS (
           SELECT 1 FROM orders WHERE id = ? AND status = 'paid' AND meta_json = ?
         )`
      )
      .bind(crypto.randomUUID(), order.credits, orderId, meta, order.user_id, orderId, meta),
  ]);
  const credited = (results[0].meta.changes ?? 0) > 0;
  const updated = await db.prepare(`SELECT ${ORDER_COLUMNS} FROM orders WHERE id = ?`).bind(orderId).first<OrderDbRow>();
  if (!updated) return null;
  return { order: toOrder(updated), credited };
}

/**
 * Admin hoàn tiền đơn đã paid (ADR-299): flip status → 'refunded' + trừ lại
 * credit đã cộng + ghi ledger 'refund' trong MỘT db.batch (nonce meta chống
 * hoàn 2 lần — cùng pattern manualConfirm). Chính sách số dư (owner chốt qua
 * spec billing): KHÔNG cho số dư âm — mặc định yêu cầu user còn đủ credit;
 * force=true là lối ngoại lệ admin chủ động (trừ tối đa phần credit còn lại,
 * ghi rõ requested/deducted vào meta + ledger).
 */
export type RefundOrderResult =
  | { ok: true; order: OrderRow; deducted: number; requested: number; deductFailed?: boolean }
  | { ok: false; code: 'not_found' }
  | { ok: false; code: 'not_refundable'; order: OrderRow }
  | { ok: false; code: 'insufficient_credits'; order: OrderRow; available: number };

export async function refundOrder(
  db: D1Database,
  orderId: string,
  actor: string,
  reason: string,
  force = false
): Promise<RefundOrderResult> {
  const order = await db.prepare(`SELECT ${ORDER_COLUMNS} FROM orders WHERE id = ?`).bind(orderId).first<OrderDbRow>();
  if (!order) return { ok: false, code: 'not_found' };
  if (order.status !== 'paid') return { ok: false, code: 'not_refundable', order: toOrder(order) };

  const user = await db.prepare('SELECT match_credits FROM users WHERE id = ?').bind(order.user_id).first<{ match_credits: number }>();
  const available = user?.match_credits ?? 0;
  if (!force && available < order.credits) {
    return { ok: false, code: 'insufficient_credits', order: toOrder(order), available };
  }
  const deduct = force ? Math.min(available, order.credits) : order.credits;

  const meta = JSON.stringify({
    refundedBy: actor,
    refundedAt: new Date().toISOString(),
    refundNonce: crypto.randomUUID(),
    reason,
    requested: order.credits,
    deducted: deduct,
    force,
  });
  const ledgerId = crypto.randomUUID();
  // deduct = 0 (force khi user đã hết credit): chỉ flip status — không có
  // mutation credit nên KHÔNG ghi ledger (CHECK delta <> 0).
  const results = await db.batch([
    db.prepare(`UPDATE orders SET status = 'refunded', meta_json = ? WHERE id = ? AND status = 'paid'`).bind(meta, orderId),
    ...(deduct > 0
      ? [
          db
            .prepare(
              `UPDATE users SET match_credits = match_credits - ?
               WHERE id = ? AND match_credits >= ? AND EXISTS (
                 SELECT 1 FROM orders WHERE id = ? AND status = 'refunded' AND meta_json = ?
               )`
            )
            .bind(deduct, order.user_id, deduct, orderId, meta),
          db
            .prepare(
              `INSERT INTO credit_transactions (id, user_id, delta, reason, reference_type, reference_id, balance_after, meta_json)
               SELECT ?, u.id, -?, 'refund', 'order', ?, u.match_credits, ? FROM users u
               WHERE u.id = ? AND EXISTS (
                 SELECT 1 FROM orders WHERE id = ? AND status = 'refunded' AND meta_json = ?
               )`
            )
            .bind(ledgerId, deduct, orderId, meta, order.user_id, orderId, meta),
        ]
      : []),
  ]);
  if ((results[0].meta.changes ?? 0) === 0) {
    // Đơn không còn 'paid' — request thua cuộc (admin khác vừa xử lý xong)
    const current = await db.prepare(`SELECT ${ORDER_COLUMNS} FROM orders WHERE id = ?`).bind(orderId).first<OrderDbRow>();
    return current ? { ok: false, code: 'not_refundable', order: toOrder(current) } : { ok: false, code: 'not_found' };
  }
  // Race bù (hẹp): stmt1 ăn nhưng stmt2 thua — balance tụt dưới deduct giữa
  // lúc đọc và batch → dòng ledger vừa ghi là SAI (chưa trừ mà ghi trừ) → xoá
  // bù ngay trong request và báo admin xử lý lại; nonce đảm bảo không thể
  // hoàn đơn lần 2 nên không bao giờ trừ kép.
  const deductFailed = deduct > 0 && (results[1]?.meta.changes ?? 0) === 0;
  if (deductFailed) {
    await db.prepare('DELETE FROM credit_transactions WHERE id = ?').bind(ledgerId).run().catch(() => {});
    console.error(`[refund] đơn ${orderId}: trừ credit thất bại (số dư đổi giữa chừng) — đơn đã refunded, credit chưa trừ.`);
  }
  const updated = await db.prepare(`SELECT ${ORDER_COLUMNS} FROM orders WHERE id = ?`).bind(orderId).first<OrderDbRow>();
  if (!updated) return { ok: false, code: 'not_found' };
  return { ok: true, order: toOrder(updated), deducted: deductFailed ? 0 : deduct, requested: order.credits, deductFailed };
}

export interface AdminOrderView extends OrderRow {
  userEmail: string | null;
  userName: string | null;
}

export async function listOrdersForAdmin(db: D1Database, status: OrderStatus | null, limit = 50): Promise<AdminOrderView[]> {
  const base = `SELECT o.id, o.code, o.user_id, o.pack_id, o.credits, o.amount_vnd, o.status, o.sepay_txn_id,
                       o.paid_amount_vnd, o.paid_at, o.created_at, o.expires_at, u.email AS user_email, u.name AS user_name
                FROM orders o LEFT JOIN users u ON u.id = o.user_id`;
  const { results } = status
    ? await db.prepare(`${base} WHERE o.status = ? ORDER BY o.created_at DESC LIMIT ?`).bind(status, limit).all<OrderDbRow & { user_email: string | null; user_name: string | null }>()
    : await db.prepare(`${base} ORDER BY o.created_at DESC LIMIT ?`).bind(limit).all<OrderDbRow & { user_email: string | null; user_name: string | null }>();
  return results.map((r) => ({ ...toOrder(r), userEmail: r.user_email, userName: r.user_name }));
}
