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

/** Số lượt mặc định mỗi tài khoản (đặt ở migration 0021 — giữ hai chỗ đồng bộ). */
export const MATCH_CREDITS_DEFAULT = 20;

export const CREDITS_EXHAUSTED_MESSAGE =
  `Bạn đã dùng hết ${MATCH_CREDITS_DEFAULT} credit AI của tài khoản này. ` +
  'Nạp thêm credit để tiếp tục dùng các tính năng AI — xem trang Nâng cấp (/upgrade).';

/** Đọc số credit còn lại của user (mất phiên/không tồn tại → mặc định). */
export async function getMatchCredits(db: D1Database, userId: string): Promise<number> {
  const row = await db
    .prepare('SELECT match_credits FROM users WHERE id = ?')
    .bind(userId)
    .first<{ match_credits: number }>();
  return row?.match_credits ?? MATCH_CREDITS_DEFAULT;
}

/**
 * Trừ đúng 1 credit, atomic: `WHERE match_credits > 0` đảm bảo không bao giờ âm
 * kể cả 2 request chạy song song. Trả false khi đã hết (caller quyết định chặn).
 */
export async function consumeMatchCredit(db: D1Database, userId: string): Promise<boolean> {
  const res = await db
    .prepare('UPDATE users SET match_credits = match_credits - 1 WHERE id = ? AND match_credits > 0')
    .bind(userId)
    .run();
  return (res.meta.changes ?? 0) > 0;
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
 * KHÔNG trừ (SQLite bool = 0/1). Trả { ok } + usedCredit (lượt này có trừ
 * credit thật không — caller hoàn lại bằng refundMatchCredit khi chạy không
 * ra kết quả).
 */
export async function consumeMatchCreditOrFirstRun(
  db: D1Database,
  userId: string
): Promise<{ ok: boolean; usedCredit: boolean }> {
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
       ) AS used_credit`
    )
    .bind(userId, userId, userId, userId, userId)
    .first<{ used_credit: number }>();
  if (!row) return { ok: false, usedCredit: false };
  return { ok: true, usedCredit: row.used_credit === 1 };
}

/** F19: hoàn 1 credit khi run đã tiêu nhưng không chấm được việc mới nào (toàn cache / LLM hỏng hết). */
export async function refundMatchCredit(db: D1Database, userId: string): Promise<void> {
  await db.prepare('UPDATE users SET match_credits = match_credits + 1 WHERE id = ?').bind(userId).run();
}

// ===== Sinh mới kết quả AI: mỗi lần = 1 credit (ADR-285) =====

/**
 * Trừ 1 credit cho MỘT lần sinh mới (coach/plan/roadmap/tailor/rescore) —
 * atomic như consumeMatchCredit; gọi SAU validation rẻ + cache check, TRƯỚC
 * LLM. Trả false khi hết credit (route chặn 429 credits_exhausted + CTA nạp).
 */
export async function consumeCredit(db: D1Database, userId: string): Promise<boolean> {
  const res = await db
    .prepare('UPDATE users SET match_credits = match_credits - 1 WHERE id = ? AND match_credits > 0')
    .bind(userId)
    .run();
  return (res.meta.changes ?? 0) > 0;
}

/** Hoàn 1 credit khi lần sinh đã trừ nhưng LLM fail / không trả kết quả (ADR-285). */
export async function refundCredit(db: D1Database, userId: string): Promise<void> {
  await db.prepare('UPDATE users SET match_credits = match_credits + 1 WHERE id = ?').bind(userId).run();
}
