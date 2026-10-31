// Hạn mức & ngân sách LLM cho route (audit LLM P0b/P1).
// Mặc định an toàn trong code; override qua env vars (không hardcode rải rác):
// LLM_MATCH_15M_LIMIT=3 · LLM_ROADMAP_15M_LIMIT=5 · LLM_TAILOR_MONTHLY_LIMIT=5
// · LLM_MONTHLY_BUDGET_USD=50 ('0' = tắt guard ngân sách).

import { budgetState, countMonthSuccess, type BudgetState } from './usage';

export interface LlmLimits {
  match15m: number;
  roadmap15m: number;
  tailorMonth: number;
  budgetUsd: number;
}

function intVar(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
}

function floatVar(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

export function llmLimits(env: CloudflareEnv): LlmLimits {
  return {
    match15m: intVar(env.LLM_MATCH_15M_LIMIT, 3),
    roadmap15m: intVar(env.LLM_ROADMAP_15M_LIMIT, 5),
    tailorMonth: intVar(env.LLM_TAILOR_MONTHLY_LIMIT, 5),
    budgetUsd: floatVar(env.LLM_MONTHLY_BUDGET_USD, 50), // USD cho phép thập phân; '0' = tắt
  };
}

/** Kết quả guard cho route: blocked → route trả 429 với mã riêng. */
export type LlmGuard =
  | { ok: true; budget: BudgetState }
  | { ok: false; code: 'llm_budget_exhausted'; message: string; budget: BudgetState };

/** Ngân sách tháng toàn hệ thống đạt 100% → chặn call MỚI (đọc dữ liệu cũ vẫn bình thường). */
export async function guardLlmBudget(db: D1Database, env: CloudflareEnv): Promise<LlmGuard> {
  const limits = llmLimits(env);
  const budget = await budgetState(db, limits.budgetUsd);
  if (budget.blocked) {
    return {
      ok: false,
      code: 'llm_budget_exhausted',
      message: `Chi phí LLM tháng này đã đạt ngưỡng ${limits.budgetUsd} USD — tạm dừng tạo mới. Vui lòng liên hệ vận hành hoặc chờ tháng sau.`,
      budget,
    };
  }
  if (budget.warnLevel !== 'none') {
    console.warn(`[llm-budget] đã tiêu ~$${budget.spentUsd}/${budget.limitUsd} (${budget.warnLevel}%)`);
  }
  return { ok: true, budget };
}

/** Quota tháng tailor: đếm lượt THÀNH CÔNG trong tháng (không tính cache-hit/fail). */
export async function checkTailorMonthlyQuota(
  db: D1Database,
  env: CloudflareEnv,
  userId: string
): Promise<{ ok: true; remaining: number } | { ok: false; message: string }> {
  const limits = llmLimits(env);
  const used = await countMonthSuccess(db, userId, 'tailor');
  if (used >= limits.tailorMonth) {
    return {
      ok: false,
      message: `Bạn đã dùng hết ${limits.tailorMonth} lượt tạo CV tối ưu trong tháng này — CSV đã tạo vẫn xem được bình thường.`,
    };
  }
  return { ok: true, remaining: limits.tailorMonth - used };
}
