// Credit dùng AI tìm việc (ADR-189): mỗi account nhận MATCH_CREDITS_DEFAULT lượt.
// Lượt chạy ĐẦU TIÊN miễn phí (auto-run sau onboarding — ADR-188); từ lượt thứ hai,
// mỗi lần chạy có gọi LLM VÀ chấm được ≥1 việc sẽ trừ đúng 1 credit — chạy toàn
// cache (TTL reuse) hoặc hỏng hết thì không trừ. Áp dụng cho CẢ web (/api/match)
// và MCP (run_match) — cùng một pool mỗi user.
//
// Follow-up credit "việc" (ADR-197, pricing.md P1 §2): mỗi account nhận
// FOLLOWUP_CREDITS_DEFAULT việc miễn phí. Trừ 1 việc khi user LẦN ĐẦU bật
// "Tạo CV tối ưu" cho một việc → sinh vé followup_tickets gắn (user_id, job_id),
// hiệu lực 30 ngày, trọn bộ 5 hạng mục (tailor/roadmap/plan/coach/rescore);
// mỗi hạng mục sinh mới tối đa 3 lần (1 gốc + 2 tạo lại), cache reuse không tính.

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

// ===== Follow-up credit "việc" + vé theo từng việc (ADR-197) =====

/** Số việc miễn phí mỗi tài khoản (đặt ở migration 0022 — giữ hai chỗ đồng bộ). */
export const FOLLOWUP_CREDITS_DEFAULT = 3;

/** Vé hiệu lực 30 ngày kể từ lúc xé (pricing.md P1 §2). */
export const TICKET_TTL_DAYS = 30;

/** Mỗi hạng mục sinh mới tối đa 3 lần: 1 lần gốc + 2 lần tạo lại (P1 §2). */
export const TICKET_FEATURE_GEN_LIMIT = 3;

export const FOLLOWUP_CREDITS_EXHAUSTED_MESSAGE =
  `Bạn đã dùng hết ${FOLLOWUP_CREDITS_DEFAULT} việc miễn phí của tài khoản. ` +
  'Nạp thêm gói việc để tiếp tục tạo CV riêng cho từng vị trí — xem trang Giá cả (/pricing).';

export const FOLLOWUP_TICKET_REQUIRED_MESSAGE =
  'Tính năng này nằm trong gói theo từng việc. Tạo CV tối ưu cho việc này trước để mở trọn bộ: ' +
  'lộ trình học, kế hoạch + chiến lược phỏng vấn, chấm lại điểm phù hợp.';

export const TICKET_GENS_EXHAUSTED_MESSAGE =
  'Việc này đã tạo mới đủ số lần cho hạng mục này (1 lần gốc + tối đa 2 lần tạo lại). ' +
  'Hãy dùng kết quả hiện có hoặc chọn việc khác.';

export type TicketFeature = 'tailor' | 'roadmap' | 'plan' | 'coach' | 'rescore';

export interface FollowupTicket {
  id: string;
  userId: string;
  jobId: string;
  expiresAt: string;
  /** Số lần sinh mới đã dùng của từng hạng mục trong vé này. */
  gens: Record<TicketFeature, number>;
}

interface TicketRow {
  id: string;
  user_id: string;
  job_id: string;
  expires_at: string;
  gen_tailor: number;
  gen_roadmap: number;
  gen_plan: number;
  gen_coach: number;
  gen_rescore: number;
}

function toTicket(row: TicketRow): FollowupTicket {
  return {
    id: row.id,
    userId: row.user_id,
    jobId: row.job_id,
    expiresAt: row.expires_at,
    gens: {
      tailor: row.gen_tailor,
      roadmap: row.gen_roadmap,
      plan: row.gen_plan,
      coach: row.gen_coach,
      rescore: row.gen_rescore,
    },
  };
}

/** Đọc số việc còn lại của user (mất phiên/không tồn tại → mặc định). */
export async function getFollowupCredits(db: D1Database, userId: string): Promise<number> {
  const row = await db
    .prepare('SELECT followup_credits FROM users WHERE id = ?')
    .bind(userId)
    .first<{ followup_credits: number }>();
  return row?.followup_credits ?? FOLLOWUP_CREDITS_DEFAULT;
}

/** Vé còn hạn kèm tiêu đề việc (trang /credits — ADR-224). */
export interface ActiveTicketView extends FollowupTicket {
  jobTitle: string | null;
  company: string | null;
}

/**
 * TOÀN BỘ vé còn hạn của user, JOIN jobs lấy tiêu đề + công ty để hiển thị
 * (trang /credits — ADR-224). Sắp theo hết hạn tăng dần — vé sắp cháy lên đầu.
 */
export async function listActiveTickets(db: D1Database, userId: string): Promise<ActiveTicketView[]> {
  const { results } = await db
    .prepare(
      `SELECT t.id, t.user_id, t.job_id, t.expires_at, t.gen_tailor, t.gen_roadmap, t.gen_plan, t.gen_coach, t.gen_rescore,
              j.title AS job_title, j.company AS job_company
       FROM followup_tickets t
       LEFT JOIN jobs j ON j.id = t.job_id
       WHERE t.user_id = ? AND t.expires_at > datetime('now')
       ORDER BY t.expires_at ASC`
    )
    .bind(userId)
    .all<TicketRow & { job_title: string | null; job_company: string | null }>();
  return (results ?? []).map((row) => ({
    ...toTicket(row),
    jobTitle: row.job_title ?? null,
    company: row.job_company ?? null,
  }));
}

/** Vé còn hạn của (user, việc) — null khi chưa xé vé hoặc đã quá 30 ngày. */
export async function getActiveTicket(db: D1Database, userId: string, jobId: string): Promise<FollowupTicket | null> {
  const row = await db
    .prepare(
      `SELECT id, user_id, job_id, expires_at, gen_tailor, gen_roadmap, gen_plan, gen_coach, gen_rescore
       FROM followup_tickets
       WHERE user_id = ? AND job_id = ? AND expires_at > datetime('now')`
    )
    .bind(userId, jobId)
    .first<TicketRow>();
  return row ? toTicket(row) : null;
}

export type EnsureTicketResult =
  | { ok: true; ticket: FollowupTicket; created: boolean }
  | { ok: false; reason: 'no_credits' };

/**
 * Lấy vé còn hạn cho việc; chưa có thì XÉ VÉ: trừ đúng 1 credit và sinh vé mới.
 * Cả ba lệnh chạy trong 1 D1 batch (transaction tuần tự): dọn vé hết hạn, rồi
 * INSERT chỉ chạy khi còn credit VÀ chưa có vé (không xé đúp kể cả request song
 * song), rồi UPDATE chỉ trừ khi vé đã tồn tại trong transaction. Vé được xé
 * ngay lúc bắt đầu tạo CV lần đầu — nếu LLM fail, user thử lại trong 30 ngày
 * mà không tốn thêm credit (counter chỉ tăng sau lần sinh mới THÀNH CÔNG —
 * "lỗi hệ thống không tính").
 */
export async function ensureTicket(db: D1Database, userId: string, jobId: string): Promise<EnsureTicketResult> {
  const existing = await getActiveTicket(db, userId, jobId);
  if (existing) return { ok: true, ticket: existing, created: false };

  const id = crypto.randomUUID();
  // Batch 3 lệnh = 1 transaction tuần tự:
  //   1. dọn vé hết hạn của việc này — giải phóng UNIQUE(user_id, job_id) cho vé mới
  //      (vé cũ quá 30 ngày bị thay bằng vé mới, counter reset);
  //   2. INSERT chỉ chạy khi còn credit VÀ chưa có vé còn hạn;
  //   3. UPDATE chỉ trừ khi vé (vừa INSERT ở lệnh 2) tồn tại.
  const cleanup = db
    .prepare(
      `DELETE FROM followup_tickets
       WHERE user_id = ? AND job_id = ? AND expires_at <= datetime('now')`
    )
    .bind(userId, jobId);
  const insert = db
    .prepare(
      `INSERT INTO followup_tickets (id, user_id, job_id)
       SELECT ?, ?, ?
       WHERE NOT EXISTS (
         SELECT 1 FROM followup_tickets
         WHERE user_id = ? AND job_id = ? AND expires_at > datetime('now')
       ) AND (SELECT followup_credits FROM users WHERE id = ?) > 0`
    )
    .bind(id, userId, jobId, userId, jobId, userId);
  const consume = db
    .prepare(
      `UPDATE users SET followup_credits = followup_credits - 1
       WHERE id = ? AND followup_credits > 0
         AND EXISTS (SELECT 1 FROM followup_tickets WHERE id = ?)`
    )
    .bind(userId, id);
  const results = await db.batch([cleanup, insert, consume]);

  if ((results[1].meta.changes ?? 0) === 0) {
    // Không INSERT được: hoặc hết credit, hoặc request song song vừa xé vé xong
    const raced = await getActiveTicket(db, userId, jobId);
    if (raced) return { ok: true, ticket: raced, created: false };
    return { ok: false, reason: 'no_credits' };
  }
  const row = await db
    .prepare(
      `SELECT id, user_id, job_id, expires_at, gen_tailor, gen_roadmap, gen_plan, gen_coach, gen_rescore
       FROM followup_tickets WHERE id = ?`
    )
    .bind(id)
    .first<TicketRow>();
  if (!row) return { ok: false, reason: 'no_credits' };
  return { ok: true, ticket: toTicket(row), created: true };
}

/**
 * Hạng mục còn được sinh mới không (đếm < 3 và vé còn hạn)? Check TRƯỚC khi gọi
 * LLM; counter tăng SAU lần sinh thành công (bumpTicketGen) — LLM fail không tốn.
 */
export async function ticketAllowsGen(db: D1Database, ticketId: string, feature: TicketFeature): Promise<boolean> {
  const col = `gen_${feature}`;
  const row = await db
    .prepare(`SELECT ${col} AS used FROM followup_tickets WHERE id = ? AND expires_at > datetime('now')`)
    .bind(ticketId)
    .first<{ used: number }>();
  return row !== null && row.used < TICKET_FEATURE_GEN_LIMIT;
}

/** Đếm +1 lần sinh mới cho hạng mục — gọi SAU khi sinh thành công (route tự quyết). */
export async function bumpTicketGen(db: D1Database, ticketId: string, feature: TicketFeature): Promise<void> {
  const col = `gen_${feature}`;
  // F17 (ADR-212): guard trong SQL — check-then-act cũ cho phép N request song song
  // cùng qua check ở biên counter=2 rồi cùng bump, vượt cap 3 lần/vé (ADR-197).
  await db
    .prepare(`UPDATE followup_tickets SET ${col} = ${col} + 1 WHERE id = ? AND ${col} < ${TICKET_FEATURE_GEN_LIMIT}`)
    .bind(ticketId)
    .run();
}

/**
 * F19 (ADR-212): tiêu 1 credit match TRƯỚC khi chạy LLM — 1 statement atomic gộp
 * luôn điều kiện "lượt đầu miễn phí" (chưa có llm_usage match ok nào), chặn TOCTOU
 * giữa 2 kênh web × MCP cùng đọc "còn 1 credit"/"chưa chạy lần nào" rồi cùng chạy.
 * số trừ = (có credit VÀ đã từng chạy ok) — lượt đầu miễn phí KHÔNG trừ
 * (SQLite bool = 0/1). Trả { ok } + usedCredit (lượt này có trừ credit thật
 * không — caller hoàn lại bằng refundMatchCredit khi chạy không ra kết quả).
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
