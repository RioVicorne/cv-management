// Telemetry + ngân sách LLM (audit LLM P0/P1, 2026-10-31).
// Mọi attempt provider (kể cả fail) ghi 1 dòng llm_usage — KHÔNG lưu
// prompt/output/API key. Quota tháng = đếm; ngân sách = tokens × bảng giá.

export type LlmTask = 'match' | 'extract' | 'roadmap' | 'plan' | 'tailor' | 'coach';

export type UsageStatus = 'ok' | 'http_error' | 'schema_error' | 'fabrication' | 'timeout' | 'no_content';

export interface UsageAttempt {
  task: LlmTask;
  provider: string;
  model: string | null; // model THỰC TẾ từ response (Gateway fallback đổi model)
  status: UsageStatus;
  tokensIn: number | null;
  tokensOut: number | null;
  estimated: 0 | 1;
  durationMs: number;
}

/**
 * Bảng giá USD/1M token (in, out) theo model thực tế — giá công bố 2026-10
 * (Gemini 2.5 Flash & GPT-4o-mini $0.15/$0.60; Groq llama-3.3-70b $0.59/$0.79).
 * Model lạ dùng giá bảo thủ {0.5, 1.5} — ngân sách thiên về ước THỪA (an toàn
 * cho guard) thay vì thiếu. Đổi provider = sửa bảng này bằng PR + đối chiếu
 * hóa đơn Gateway lần đầu (tiêu chí nghiệm thu).
 */
const MODEL_PRICES: Array<{ match: RegExp; in: number; out: number }> = [
  { match: /gemini-2\.5-flash/i, in: 0.15, out: 0.6 },
  { match: /gemini-2\.0-flash/i, in: 0.1, out: 0.4 },
  { match: /gpt-4o-mini/i, in: 0.15, out: 0.6 },
  { match: /llama-3\.3-70b/i, in: 0.59, out: 0.79 },
  { match: /mistral-small/i, in: 0.1, out: 0.3 },
  { match: /glm-4\.6/i, in: 0.6, out: 2.2 },
];
const FALLBACK_PRICE = { in: 0.5, out: 1.5 };

export function modelPrice(model: string | null): { in: number; out: number } {
  if (!model) return FALLBACK_PRICE;
  const p = MODEL_PRICES.find((p) => p.match.test(model));
  return p ? { in: p.in, out: p.out } : FALLBACK_PRICE;
}

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3.5); // ước lượng khi Gateway không trả usage
}

/** Ghi batch mọi attempt của một request. Đ feathers: cache-hit ghi 1 dòng 0-token. */
export async function recordUsage(
  db: D1Database,
  userId: string,
  attempts: UsageAttempt[],
  cacheHit?: { task: LlmTask }
): Promise<void> {
  const rows: D1PreparedStatement[] = attempts.map((a) =>
    db
      .prepare(
        `INSERT INTO llm_usage (id, user_id, task, provider, model, tokens_in, tokens_out, estimated, status, duration_ms)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(crypto.randomUUID(), userId, a.task, a.provider, a.model, a.tokensIn, a.tokensOut, a.estimated, a.status, a.durationMs)
  );
  if (cacheHit) {
    rows.push(
      db
        .prepare(
          `INSERT INTO llm_usage (id, user_id, task, provider, model, tokens_in, tokens_out, estimated, status, cache_hit)
           VALUES (?, ?, ?, 'cache', NULL, 0, 0, 0, 'ok', 1)`
        )
        .bind(crypto.randomUUID(), userId, cacheHit.task)
    );
  }
  if (rows.length === 0) return;
  await db.batch(rows);
}

// ---- Ngân sách tháng toàn hệ thống (guard 70/90/100 — LLM_MONTHLY_BUDGET_USD) ----

let budgetCache: { at: number; costUsd: number } | null = null;
const BUDGET_CACHE_MS = 5 * 60 * 1000;

export interface BudgetState {
  enabled: boolean;
  limitUsd: number;
  spentUsd: number;
  ratio: number; // 0..1+
  blocked: boolean; // ≥100%
  warnLevel: 'none' | '70' | '90' | '100';
}

/** Chi phí ước tính tháng hiện tại — token × giá theo model; cache isolate 5 phút. */
export async function monthSpendUsd(db: D1Database, forceRefresh = false): Promise<number> {
  if (!forceRefresh && budgetCache && Date.now() - budgetCache.at < BUDGET_CACHE_MS) {
    return budgetCache.costUsd;
  }
  const { results } = await db
    .prepare(
      `SELECT model, SUM(tokens_in) AS tin, SUM(tokens_out) AS tout FROM llm_usage
       WHERE created_at >= strftime('%Y-%m-01', 'now') AND cache_hit = 0 AND status != 'no_content'
       GROUP BY model`
    )
    .all<{ model: string | null; tin: number | null; tout: number | null }>();
  let cost = 0;
  for (const r of results ?? []) {
    const price = modelPrice(r.model);
    cost += ((r.tin ?? 0) / 1_000_000) * price.in + ((r.tout ?? 0) / 1_000_000) * price.out;
  }
  budgetCache = { at: Date.now(), costUsd: cost };
  return cost;
}

export function resetBudgetCache(): void {
  budgetCache = null;
}

export async function budgetState(db: D1Database, limitUsd: number): Promise<BudgetState> {
  const enabled = limitUsd > 0;
  const spent = await monthSpendUsd(db);
  const ratio = enabled ? spent / limitUsd : 0;
  return {
    enabled,
    limitUsd,
    spentUsd: Math.round(spent * 1000) / 1000,
    ratio,
    blocked: enabled && ratio >= 1,
    warnLevel: !enabled ? 'none' : ratio >= 1 ? '100' : ratio >= 0.9 ? '90' : ratio >= 0.7 ? '70' : 'none',
  };
}

// ---- Quota tháng theo user + feature (đếm từ llm_usage, chỉ op thành công) ----

export async function countMonthSuccess(db: D1Database, userId: string, task: LlmTask): Promise<number> {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS n FROM llm_usage
       WHERE user_id = ? AND task = ? AND cache_hit = 0 AND status = 'ok'
         AND created_at >= strftime('%Y-%m-01', 'now')`
    )
    .bind(userId, task)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

export interface MonthTaskUsage {
  task: LlmTask;
  /** Số lần chạy THẬT (ok, không tính cache) trong tháng hiện tại. */
  runs: number;
}

/**
 * Lượt chạy thật của 1 user nhóm theo tính năng trong tháng hiện tại (trang
 * /credits — ADR-224). Cùng điều kiện đếm countMonthSuccess nhưng GROUP BY
 * task: proxy từ llm_usage — gồm cả lượt chạy miễn phí đầu tiên, không phân
 * biệt trừ credit hay hoàn lại.
 */
export async function monthUsageByTask(db: D1Database, userId: string): Promise<MonthTaskUsage[]> {
  const { results } = await db
    .prepare(
      `SELECT task, COUNT(*) AS runs FROM llm_usage
       WHERE user_id = ? AND cache_hit = 0 AND status = 'ok'
         AND created_at >= strftime('%Y-%m-01', 'now')
       GROUP BY task`
    )
    .bind(userId)
    .all<{ task: LlmTask; runs: number }>();
  return (results ?? []).map((r) => ({ task: r.task, runs: r.runs }));
}

// ---- Lượt chạy theo ngày / theo tính năng trong một khoảng ngày (ADR-353) ----
// Ngày tính theo GIỜ VIỆT NAM (UTC+7): created_at đang lưu UTC (datetime('now')),
// cắt theo UTC sẽ đẩy lượt chạy 00:00–07:00 sang cột của hôm trước.

/** Khoảng ngày [since, until] dạng YYYY-MM-DD theo giờ Việt Nam, bao gồm hai đầu. */
export interface DayWindow {
  since: string;
  until: string;
}

/** Số lần chạy thật của 1 user theo ngày trong khoảng — cùng điều kiện đếm với monthUsageByTask. */
export async function usageByDay(
  db: D1Database,
  userId: string,
  window: DayWindow
): Promise<Array<{ day: string; runs: number }>> {
  const { results } = await db
    .prepare(
      `SELECT date(created_at, '+7 hours') AS day, COUNT(*) AS runs FROM llm_usage
       WHERE user_id = ? AND cache_hit = 0 AND status = 'ok'
         AND date(created_at, '+7 hours') BETWEEN ? AND ?
       GROUP BY day`
    )
    .bind(userId, window.since, window.until)
    .all<{ day: string; runs: number }>();
  return results ?? [];
}

/** User đã từng chạy AI thành công (lượt chạy thật, bất kỳ tháng nào) hay chưa. */
export async function hasSuccessfulUsage(db: D1Database, userId: string): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT EXISTS(SELECT 1 FROM llm_usage
                    WHERE user_id = ? AND cache_hit = 0 AND status = 'ok') AS ok`
    )
    .bind(userId)
    .first<{ ok: number }>();
  return (row?.ok ?? 0) > 0;
}

/** Số lần chạy thật của 1 user nhóm theo tính năng trong khoảng (chỉ tính năng có lượt chạy). */
export async function usageByTaskInWindow(
  db: D1Database,
  userId: string,
  window: DayWindow
): Promise<MonthTaskUsage[]> {
  const { results } = await db
    .prepare(
      `SELECT task, COUNT(*) AS runs FROM llm_usage
       WHERE user_id = ? AND cache_hit = 0 AND status = 'ok'
         AND date(created_at, '+7 hours') BETWEEN ? AND ?
       GROUP BY task`
    )
    .bind(userId, window.since, window.until)
    .all<{ task: LlmTask; runs: number }>();
  return (results ?? []).map((r) => ({ task: r.task, runs: r.runs }));
}

/** Chuyển attempts của client.ts (AttemptInfo) sang UsageAttempt ghi DB. */
export function toUsageAttempts(
  task: LlmTask,
  attempts: Array<{ providerId: string; model: string | null; status: UsageStatus; tokensIn: number | null; tokensOut: number | null; estimated: 0 | 1; durationMs: number }>
): UsageAttempt[] {
  return attempts.map((a) => ({
    task,
    provider: a.providerId,
    model: a.model,
    status: a.status,
    tokensIn: a.tokensIn,
    tokensOut: a.tokensOut,
    estimated: a.estimated,
    durationMs: a.durationMs,
  }));
}
