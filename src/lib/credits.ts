// Credit dùng AI (ADR-189, hợp nhất ADR-285): mỗi account nhận
// MATCH_CREDITS_DEFAULT credit. MỘT pool duy nhất cho MỌI tính năng AI/LLM:
// - Quét việc (/api/match, MCP run_match): mỗi lần chạy thành công trừ 1
//   credit (lượt chạy match ĐẦU TIÊN miễn phí — auto-run sau onboarding,
//   ADR-188; toàn cache hoặc hỏng hết thì hoàn lại).
// - Mỗi lần SINH MỚI kết quả AI (tailor/roadmap/plan/coach/rescore): trừ đúng
//   1 credit — kể cả tạo lại (ADR-285 supersedes vé việc ADR-197/272: không
//   còn vé 30 ngày, không còn cap 3 lần/hạng mục).
// Chống lạm dụng: trừ atomic 1 statement (WHERE > 0, không double-spend kể cả
// request song song); refund CHỈ khi LLM thật sự không trả kết quả; cache còn
// mới trả TRƯỚC khi trừ (không charge lần 2 khi input không đổi); rate limit
// per-user per-route + guardLlmBudget (F29) giới hạn trần thiệt hại.
//
// ADR-299: mọi consume/refund ghi 1 dòng credit_transactions (sổ cái
// append-only theo data contract ADR-243). Refund nhận relatedTxId của debit
// gốc để liên kết. Dòng usage là statement rời sau RETURNING (best-effort —
// lỗi chỉ log, đối chiếu bằng SUM(delta) vs users.match_credits).

import { appendLedger } from '@/lib/billing/ledger';

/** Số lượt miễn phí mỗi tài khoản (ADR-326: hạ 20→3). Set TƯỜNG MINH ở mọi
 * đường tạo user (identity.ts / email-flow.ts) — DDL migration 0021 vẫn
 * DEFAULT 20 (SQLite không ALTER COLUMN DEFAULT được) — không được để đường
 * INSERT users nào thiếu cột này kẻo user mới nhận mức cũ. */
export const MATCH_CREDITS_DEFAULT = 3;

export const CREDITS_EXHAUSTED_MESSAGE =
  `Bạn đã dùng hết ${MATCH_CREDITS_DEFAULT} credit AI của tài khoản này. ` +
  'Nạp thêm credit để tiếp tục dùng các tính năng AI — xem trang Nâng cấp (/upgrade).';

/** Kết quả tiêu credit: txId = id dòng debit ledger (cho refund liên kết). */
export interface CreditSpend {
  ok: boolean;
  txId: string | null;
}

/** Ngữ cảnh hoàn credit AI — liên kết debit gốc + tính năng (ADR-243/297). */
export interface RefundContext {
  task?: string;
  relatedTxId?: string | null;
}

/** Đọc số credit còn lại của user (mất phiên/không tồn tại → mặc định). */
export async function getMatchCredits(db: D1Database, userId: string): Promise<number> {
  const row = await db
    .prepare('SELECT match_credits FROM users WHERE id = ?')
    .bind(userId)
    .first<{ match_credits: number }>();
  return row?.match_credits ?? MATCH_CREDITS_DEFAULT;
}

/**
 * User đã từng có lần chạy match THÀNH CÔNG nào chưa (bất kỳ provider ok)?
 * Lần đầu tiên → miễn phí credit. Đếm từ llm_usage (mọi attempt 1 dòng) —
 * account-level nên user đổi/đóng profile không được miễn thêm lần nữa.
 */
export async function hasSuccessfulMatchRun(db: D1Database, userId: string): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT 1 FROM llm_usage
       WHERE user_id = ? AND task = 'match' AND status = 'ok' AND cache_hit = 0
       LIMIT 1`
    )
    .bind(userId)
    .first();
  return row !== null;
}

/**
 * F19 (ADR-212): tiêu 1 credit TRƯỚC khi chạy LLM quét — 1 statement atomic gộp
 * luôn điều kiện "lượt đầu miễn phí" (chưa có llm_usage match ok nào), chặn
 * TOCTOU giữa 2 kênh web × MCP cùng đọc "còn 1 credit"/"chưa chạy lần nào" rồi
 * cùng chạy. số trừ = (có credit VÀ đã từng chạy ok) — lượt đầu miễn phí
 * KHÔNG trừ (SQLite bool = 0/1). Trả { ok, usedCredit, txId } — caller hoàn
 * lại bằng refundMatchCredit (kèm txId để ledger liên kết) khi chạy không
 * ra kết quả.
 */
export async function consumeMatchCreditOrFirstRun(
  db: D1Database,
  userId: string
): Promise<{ ok: boolean; usedCredit: boolean; txId: string | null }> {
  // Run-3 REG3: used_credit tính NGUYÊN TỬ ngay trong statement qua RETURNING —
  // đọc riêng sau UPDATE (cũ) mở cửa sổ race: request khác ghi llm_usage ok vào
  // giữa 2 lệnh thì lượt-đầu (không trừ) lại nhận usedCredit=true → refund bừa +1.
  // RETURNING không row = WHERE không khớp → hết quyền.
  const row = await db
    .prepare(
      `UPDATE users
       SET match_credits = match_credits - (
         match_credits > 0 AND EXISTS (
           SELECT 1 FROM llm_usage WHERE user_id = ? AND task = 'match' AND status = 'ok' AND cache_hit = 0
         )
       )
       WHERE id = ?
         AND (match_credits > 0 OR NOT EXISTS (
           SELECT 1 FROM llm_usage WHERE user_id = ? AND task = 'match' AND status = 'ok' AND cache_hit = 0
         ))
       RETURNING (match_credits > 0 OR EXISTS (
         SELECT 1 FROM llm_usage WHERE user_id = ? AND task = 'match' AND status = 'ok' AND cache_hit = 0
       )) AND EXISTS (
         SELECT 1 FROM llm_usage WHERE user_id = ? AND task = 'match' AND status = 'ok' AND cache_hit = 0
       ) AS used_credit, match_credits`
    )
    .bind(userId, userId, userId, userId, userId)
    .first<{ used_credit: number; match_credits: number }>();
  if (!row) return { ok: false, usedCredit: false, txId: null };
  const usedCredit = row.used_credit === 1;
  let txId: string | null = null;
  if (usedCredit) {
    txId = await appendLedger(db, { userId, delta: -1, reason: 'usage', task: 'match', balanceAfter: row.match_credits }).catch(
      (err) => {
        console.error('[ledger] mất dòng usage match (đối chiếu SUM(delta) sẽ lệch):', err);
        return null;
      }
    );
  }
  return { ok: true, usedCredit, txId };
}

/** F19: hoàn 1 credit khi run đã tiêu nhưng không chấm được việc mới nào (toàn cache / LLM hỏng hết). */
export async function refundMatchCredit(db: D1Database, userId: string, ctx?: RefundContext): Promise<void> {
  await db.batch([
    db.prepare('UPDATE users SET match_credits = match_credits + 1 WHERE id = ?').bind(userId),
    db
      .prepare(
        `INSERT INTO credit_transactions (id, user_id, delta, reason, task, related_tx_id, balance_after)
         SELECT ?, u.id, 1, 'usage_refund', 'match', ?, u.match_credits FROM users u WHERE u.id = ?`
      )
      .bind(crypto.randomUUID(), ctx?.relatedTxId ?? null, userId),
  ]);
}

// ===== Sinh mới kết quả AI: mỗi lần = 1 credit (ADR-285) =====

/**
 * Trừ 1 credit cho MỘT lần sinh mới (coach/plan/roadmap/tailor/rescore) —
 * atomic; gọi SAU validation rẻ + cache check, TRƯỚC LLM. Trả false khi hết
 * credit (route chặn 429 credits_exhausted + CTA nạp). txId = dòng debit
 * ledger để refund liên kết (ADR-299).
 */
export async function consumeCredit(db: D1Database, userId: string, task?: string): Promise<CreditSpend> {
  const row = await db
    .prepare('UPDATE users SET match_credits = match_credits - 1 WHERE id = ? AND match_credits > 0 RETURNING match_credits')
    .bind(userId)
    .first<{ match_credits: number }>();
  if (!row) return { ok: false, txId: null };
  const txId = await appendLedger(db, { userId, delta: -1, reason: 'usage', task, balanceAfter: row.match_credits }).catch(
    (err) => {
      console.error(`[ledger] mất dòng usage ${task ?? '(không rõ task)'} (đối chiếu SUM(delta) sẽ lệch):`, err);
      return null;
    }
  );
  return { ok: true, txId };
}

/** Hoàn 1 credit khi lần sinh đã trừ nhưng LLM fail / không trả kết quả (ADR-285). */
export async function refundCredit(db: D1Database, userId: string, ctx?: RefundContext): Promise<void> {
  await db.batch([
    db.prepare('UPDATE users SET match_credits = match_credits + 1 WHERE id = ?').bind(userId),
    db
      .prepare(
        `INSERT INTO credit_transactions (id, user_id, delta, reason, task, related_tx_id, balance_after)
         SELECT ?, u.id, 1, 'usage_refund', ?, ?, u.match_credits FROM users u WHERE u.id = ?`
      )
      .bind(crypto.randomUUID(), ctx?.task ?? null, ctx?.relatedTxId ?? null, userId),
  ]);
}

/**
 * ADR-308: tiêu 1 credit cho MỘT job sinh AI (llm_jobs) — trừ credit + gắn
 * debit vào job + ghi sổ cái trong MỘT batch tương quan, đóng khe hở crash
 * giữa "đã trừ" và "đã ghi" của consumeCredit (statement rời) đối với đường
 * có job. Không trừ khi hết credit HOẶC job không còn running (bị chốt chết
 * ngay trước đó) — caller đọc lại job để phân biệt hai trường hợp. txId đồng
 * thời là id dòng debit để releaseJob liên kết hoàn sau này.
 */
export async function consumeCreditForJob(
  db: D1Database,
  userId: string,
  jobId: string,
  task?: string
): Promise<CreditSpend> {
  const txId = crypto.randomUUID();
  const results = await db.batch([
    // (1) gắn debit vào job — chỉ khi job đang chạy, chưa trả tiền, user còn credit
    db
      .prepare(
        `UPDATE llm_jobs SET credit_tx_id = ?
         WHERE id = ? AND status = 'running' AND credit_tx_id IS NULL
           AND (SELECT match_credits FROM users WHERE id = ?) > 0`
      )
      .bind(txId, jobId, userId),
    // (2) trừ credit — chỉ khi (1) đã ghi debit này (cùng transaction)
    db
      .prepare(
        `UPDATE users SET match_credits = match_credits - 1
         WHERE id = ? AND EXISTS (SELECT 1 FROM llm_jobs WHERE id = ? AND credit_tx_id = ?)`
      )
      .bind(userId, jobId, txId),
    // (3) sổ cái — cùng điều kiện, balance_after đọc sau (2)
    db
      .prepare(
        `INSERT INTO credit_transactions (id, user_id, delta, reason, task, balance_after)
         SELECT ?, ?, -1, 'usage', ?, u.match_credits FROM users u
         WHERE u.id = ? AND EXISTS (SELECT 1 FROM llm_jobs WHERE id = ? AND credit_tx_id = ?)`
      )
      .bind(txId, userId, task ?? null, userId, jobId, txId),
  ]);
  const charged = (results[1].meta.changes ?? 0) === 1;
  return { ok: charged, txId: charged ? txId : null };
}
