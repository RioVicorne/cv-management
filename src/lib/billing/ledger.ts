// Sổ cái credit — credit_transactions, append-only (ADR-299, hiện thực data
// contract ADR-243 sau khi ADR-285 hợp nhất pool credit). Mọi biến thiên
// users.match_credits PHẢI kèm đúng 1 dòng ledger; các đường ghi batch
// (topup/manualConfirm/refund) nhúng statement vào db.batch hiện có để ghi
// nguyên tử cùng balance mutation — yêu cầu cốt lõi của ADR-243.
//
// Giới hạn đã biết (ADR-299): consume dùng UPDATE...RETURNING nên dòng usage
// là statement thứ hai rời (best-effort, lỗi chỉ console.error) — thiếu dòng
// phát hiện được qua truy vấn đối chiếu SUM(delta) với users.match_credits.

export type CreditReason =
  | 'backfill'
  | 'grant_signup'
  | 'topup'
  | 'topup_manual'
  | 'usage'
  | 'usage_refund'
  | 'refund'
  | 'admin_adjustment';

export interface CreditLedgerEvent {
  userId: string;
  /** Dương = cộng (topup/grant/refund AI), âm = trừ (usage/refund đơn). */
  delta: number;
  reason: CreditReason;
  /** Tính năng AI với usage/usage_refund: match/tailor/roadmap/plan/coach/rescore. */
  task?: string;
  referenceType?: 'order' | 'admin';
  referenceId?: string;
  /** usage_refund trỏ id dòng debit gốc (ADR-243: liên kết refund với debit). */
  relatedTxId?: string | null;
  balanceAfter: number;
  metaJson?: string;
}

const INSERT_SQL = `INSERT INTO credit_transactions
  (id, user_id, delta, reason, task, reference_type, reference_id, related_tx_id, balance_after, meta_json)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

/** Statement nhúng vào db.batch của caller (ghi nguyên tử cùng mutation). */
export function ledgerInsertStmt(db: D1Database, id: string, e: CreditLedgerEvent): D1PreparedStatement {
  return db
    .prepare(INSERT_SQL)
    .bind(
      id,
      e.userId,
      e.delta,
      e.reason,
      e.task ?? null,
      e.referenceType ?? null,
      e.referenceId ?? null,
      e.relatedTxId ?? null,
      e.balanceAfter,
      e.metaJson ?? null
    );
}

/** Ghi 1 dòng rời — dùng khi balance mutation không gom batch được (consume).
 *  Trả id dòng để caller liên kết refund sau này; lỗi do caller quyết định
 *  (consume nuốt lỗi + log, các đường khác nên nằm trong batch). */
export async function appendLedger(db: D1Database, e: CreditLedgerEvent): Promise<string> {
  const id = crypto.randomUUID();
  await db
    .prepare(INSERT_SQL)
    .bind(
      id,
      e.userId,
      e.delta,
      e.reason,
      e.task ?? null,
      e.referenceType ?? null,
      e.referenceId ?? null,
      e.relatedTxId ?? null,
      e.balanceAfter,
      e.metaJson ?? null
    )
    .run();
  return id;
}

/** Dòng grant signup (+mức miễn phí) — nhúng vào batch tạo user: delta và
 *  balance_after đọc từ chính users row vừa INSERT trong cùng transaction
 *  (match_credits set tường minh lúc tạo user — ADR-326), không hardcode số ở đây. */
export function signupGrantLedgerStmt(db: D1Database, userId: string): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO credit_transactions (id, user_id, delta, reason, balance_after)
       SELECT ?, id, match_credits, 'grant_signup', match_credits FROM users WHERE id = ?`
    )
    .bind(crypto.randomUUID(), userId);
}
