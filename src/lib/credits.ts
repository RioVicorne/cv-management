// Credit dùng AI tìm việc (ADR-189): mỗi account nhận MATCH_CREDITS_DEFAULT lượt.
// Lượt chạy ĐẦU TIÊN miễn phí (auto-run sau onboarding — ADR-188); từ lượt thứ hai,
// mỗi lần chạy có gọi LLM VÀ chấm được ≥1 việc sẽ trừ đúng 1 credit — chạy toàn
// cache (TTL reuse) hoặc hỏng hết thì không trừ. Áp dụng cho CẢ web (/api/match)
// và MCP (run_match) — cùng một pool mỗi user.

/** Số lượt mặc định mỗi tài khoản (đặt ở migration 0021 — giữ hai chỗ đồng bộ). */
export const MATCH_CREDITS_DEFAULT = 20;

export const CREDITS_EXHAUSTED_MESSAGE =
  `Bạn đã dùng hết ${MATCH_CREDITS_DEFAULT} lượt dùng AI tìm việc của tài khoản này. ` +
  'Hãy bổ sung hồ sơ để kết quả chính xác hơn trước khi chạy lại, hoặc liên hệ hỗ trợ.';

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
 * Trừ đúng 1 credit, atomic: `WHERE match_credits > 0` đảm bảo không bao giờ âm
 * kể cả 2 request chạy song song. Trả false khi đã hết (caller quyết định bỏ qua).
 */
export async function consumeMatchCredit(db: D1Database, userId: string): Promise<boolean> {
  const res = await db
    .prepare('UPDATE users SET match_credits = match_credits - 1 WHERE id = ? AND match_credits > 0')
    .bind(userId)
    .run();
  return (res.meta.changes ?? 0) > 0;
}
