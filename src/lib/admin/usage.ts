// Aggregates llm_usage cho trang Admin "AI & Chi phí" (ADR-153). llm_usage KHÔNG
// có cột cost — chi phí ước tính runtime bằng bảng giá MODEL_PRICES (giống guard
// ngân sách ADR-151), LUÔN phải hiển thị kèm nhãn "ước tính" trong UI.
// Phạm vi thời gian cố định để UI ghi rõ: totals/byTask/byStatus/topUsers/errors
// = 30 ngày; byModel + chi phí = tháng hiện tại (khớp chu kỳ ngân sách).

import { modelPrice } from '@/lib/llm/usage';

export interface AiUsageTotals {
  attempts: number; // 30d, excluding cache_hit
  okAttempts: number;
  okRate: number | null; // 0..100, null khi chưa có attempt nào
  tokensIn: number;
  tokensOut: number;
  estimatedAttempts: number; // attempt có estimated=1 (token ước lượng chars/3.5)
  cacheHits: number;
  avgDurationMs: number | null;
}

export async function aiUsageTotals(db: D1Database): Promise<AiUsageTotals> {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS attempts,
              SUM(CASE WHEN status = 'ok' THEN 1 ELSE 0 END) AS ok_attempts,
              SUM(COALESCE(tokens_in, 0)) AS tokens_in,
              SUM(COALESCE(tokens_out, 0)) AS tokens_out,
              SUM(CASE WHEN estimated = 1 THEN 1 ELSE 0 END) AS est_attempts,
              AVG(duration_ms) AS avg_duration
       FROM llm_usage
       WHERE created_at >= datetime('now', '-30 days') AND cache_hit = 0`
    )
    .first<{ attempts: number; ok_attempts: number | null; tokens_in: number | null; tokens_out: number | null; est_attempts: number | null; avg_duration: number | null }>();
  const attempts = row?.attempts ?? 0;
  const okAttempts = row?.ok_attempts ?? 0;
  return {
    attempts,
    okAttempts,
    okRate: attempts > 0 ? Math.round((okAttempts / attempts) * 100) : null,
    tokensIn: row?.tokens_in ?? 0,
    tokensOut: row?.tokens_out ?? 0,
    estimatedAttempts: row?.est_attempts ?? 0,
    cacheHits: (await db
      .prepare("SELECT COUNT(*) AS n FROM llm_usage WHERE created_at >= datetime('now', '-30 days') AND cache_hit = 1")
      .first<{ n: number }>())?.n ?? 0,
    avgDurationMs: row?.avg_duration != null ? Math.round(row.avg_duration) : null,
  };
}

export interface AiUsageDayPoint {
  d: string; // YYYY-MM-DD
  n: number; // attempts (no cache)
  ok: number;
}

/** Chuỗi N ngày về trước (UTC, khớp timestamp D1) — ngày rỗng = 0 để chart liền mạch. */
export async function aiUsageByDay(db: D1Database, nDays = 14): Promise<AiUsageDayPoint[]> {
  const { results } = await db
    .prepare(
      `SELECT substr(created_at, 1, 10) AS d, COUNT(*) AS n,
              SUM(CASE WHEN status = 'ok' THEN 1 ELSE 0 END) AS ok
       FROM llm_usage
       WHERE created_at >= datetime('now', '-${nDays - 1} days') AND cache_hit = 0
       GROUP BY d`
    )
    .all<{ d: string; n: number; ok: number | null }>();
  const byDay = new Map((results ?? []).map((r) => [r.d, r]));
  const DAY_MS = 86_400_000;
  return Array.from({ length: nDays }, (_, i) => {
    const d = new Date(Date.now() - (nDays - 1 - i) * DAY_MS).toISOString().slice(0, 10);
    const r = byDay.get(d);
    return { d, n: r?.n ?? 0, ok: r?.ok ?? 0 };
  });
}

export interface AiUsageTaskRow {
  task: string;
  n: number;
  ok: number;
  tokensIn: number;
  tokensOut: number;
}

export async function aiUsageByTask(db: D1Database): Promise<AiUsageTaskRow[]> {
  const { results } = await db
    .prepare(
      `SELECT task, COUNT(*) AS n, SUM(CASE WHEN status = 'ok' THEN 1 ELSE 0 END) AS ok,
              SUM(COALESCE(tokens_in, 0)) AS tokens_in, SUM(COALESCE(tokens_out, 0)) AS tokens_out
       FROM llm_usage
       WHERE created_at >= datetime('now', '-30 days') AND cache_hit = 0
       GROUP BY task ORDER BY n DESC`
    )
    .all<AiUsageTaskRow>();
  return results ?? [];
}

export interface AiUsageModelRow {
  model: string; // '(không rõ)' nếu NULL
  n: number;
  tokensIn: number;
  tokensOut: number;
  estimatedShare: number; // 0..100 attempt có token ước lượng
  costUsd: number; // ƯỚC TÍNH theo MODEL_PRICES — tháng hiện tại
}

/** Theo model, tháng hiện tại, cache_hit=0 và bỏ no_content — khớp công thức monthSpendUsd. */
export async function aiUsageByModel(db: D1Database): Promise<AiUsageModelRow[]> {
  const { results } = await db
    .prepare(
      `SELECT COALESCE(model, '(không rõ)') AS model, COUNT(*) AS n,
              SUM(COALESCE(tokens_in, 0)) AS tokens_in, SUM(COALESCE(tokens_out, 0)) AS tokens_out,
              SUM(CASE WHEN estimated = 1 THEN 1 ELSE 0 END) AS est_n
       FROM llm_usage
       WHERE created_at >= strftime('%Y-%m-01', 'now') AND cache_hit = 0 AND status != 'no_content'
       GROUP BY model ORDER BY tokens_in + tokens_out DESC`
    )
    .all<{ model: string; n: number; tokens_in: number; tokens_out: number; est_n: number | null }>();
  return (results ?? []).map((r) => {
    const price = modelPrice(r.model === '(không rõ)' ? null : r.model);
    return {
      model: r.model,
      n: r.n,
      tokensIn: r.tokens_in,
      tokensOut: r.tokens_out,
      estimatedShare: r.n > 0 ? Math.round(((r.est_n ?? 0) / r.n) * 100) : 0,
      costUsd:
        (r.tokens_in / 1_000_000) * price.in + (r.tokens_out / 1_000_000) * price.out,
    };
  });
}

export interface AiUsageStatusRow {
  status: string;
  n: number;
}

export async function aiUsageByStatus(db: D1Database): Promise<AiUsageStatusRow[]> {
  const { results } = await db
    .prepare(
      `SELECT status, COUNT(*) AS n FROM llm_usage
       WHERE created_at >= datetime('now', '-30 days') AND cache_hit = 0
       GROUP BY status ORDER BY n DESC`
    )
    .all<AiUsageStatusRow>();
  return results ?? [];
}

export interface AiUsageUserRow {
  userId: string;
  email: string;
  n: number;
  ok: number;
  tokensIn: number;
  tokensOut: number;
}

/** Top user theo số attempt 30d — chỉ metadata usage + email (định danh tài khoản). */
export async function aiUsageTopUsers(db: D1Database, limit = 8): Promise<AiUsageUserRow[]> {
  const { results } = await db
    .prepare(
      `SELECT l.user_id, u.email, COUNT(*) AS n, SUM(CASE WHEN l.status = 'ok' THEN 1 ELSE 0 END) AS ok,
              SUM(COALESCE(l.tokens_in, 0)) AS tokens_in, SUM(COALESCE(l.tokens_out, 0)) AS tokens_out
       FROM llm_usage l JOIN users u ON u.id = l.user_id
       WHERE l.created_at >= datetime('now', '-30 days') AND l.cache_hit = 0
       GROUP BY l.user_id ORDER BY n DESC LIMIT ?`
    )
    .bind(limit)
    .all<AiUsageUserRow>();
  return results ?? [];
}

export interface AiUsageErrorRow {
  task: string;
  provider: string;
  model: string | null;
  status: string;
  created_at: string;
  email: string | null;
}

/** Attempt lỗi gần đây (30d) — llm_usage không lưu error text, chỉ có enum status. */
export async function aiUsageRecentErrors(db: D1Database, limit = 10): Promise<AiUsageErrorRow[]> {
  const { results } = await db
    .prepare(
      `SELECT l.task, l.provider, l.model, l.status, l.created_at, u.email
       FROM llm_usage l LEFT JOIN users u ON u.id = l.user_id
       WHERE l.created_at >= datetime('now', '-30 days') AND l.cache_hit = 0 AND l.status != 'ok'
       ORDER BY l.created_at DESC LIMIT ?`
    )
    .bind(limit)
    .all<AiUsageErrorRow>();
  return results ?? [];
}
