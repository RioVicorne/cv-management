import { describe, expect, it } from 'vitest';
import { createAuthDb } from '@/testing/d1';
import {
  budgetState,
  countMonthSuccess,
  estimateTokens,
  modelPrice,
  recordUsage,
  resetBudgetCache,
  toUsageAttempts,
  type UsageAttempt,
} from './usage';
import { checkTailorMonthlyQuota, guardLlmBudget, llmLimits } from './quota';
import { findReusableTailoredCv, saveTailoredCv } from '@/lib/tailored';

const USER = 'u-llm-1';

function seedUser(db: D1Database, id = USER): void {
  db.prepare("INSERT INTO users (id, primary_auth_key, email, name, onboarded) VALUES (?, ?, ?, 'An', 1)")
    .bind(id, `google:${id}`, `${id}@example.com`)
    .run();
}

function attempt(overrides: Partial<UsageAttempt> = {}): UsageAttempt {
  return {
    task: 'match',
    provider: 'bulk-custom',
    model: 'gpt-4o-mini',
    status: 'ok',
    tokensIn: 1500,
    tokensOut: 300,
    estimated: 0,
    durationMs: 900,
    ...overrides,
  };
}

describe('modelPrice + estimateTokens', () => {
  it('giá theo model thực tế; model lạ → giá bảo thủ (thừa còn hơn thiếu)', () => {
    expect(modelPrice('gemini-2.5-flash')).toEqual({ in: 0.15, out: 0.6 });
    expect(modelPrice('gpt-4o-mini-2024-07-18')).toEqual({ in: 0.15, out: 0.6 });
    expect(modelPrice('llama-3.3-70b-versatile')).toEqual({ in: 0.59, out: 0.79 });
    expect(modelPrice('model-la-gi-do')).toEqual({ in: 0.5, out: 1.5 });
    expect(modelPrice(null)).toEqual({ in: 0.5, out: 1.5 });
  });

  it('ước lượng token từ độ dài text khi Gateway thiếu usage', () => {
    expect(estimateTokens('a'.repeat(350))).toBe(100);
  });
});

describe('recordUsage + countMonthSuccess + budgetState', () => {
  it('ghi mọi attempt + cache-hit; quota tháng chỉ đếm thành công', async () => {
    const db = createAuthDb();
    seedUser(db);
    await recordUsage(db, USER, [
      attempt(), // ok
      attempt({ status: 'fabrication', tokensIn: 1000, tokensOut: 0 }), // fail — tiền thật
    ]);
    await recordUsage(db, USER, [], { task: 'tailor' }); // cache hit
    const n = await countMonthSuccess(db, USER, 'match');
    expect(n).toBe(1); // chỉ status ok
  });

  it('ngân sách: tokens × giá theo model; ngưỡng 70/90/100 đúng', async () => {
    const db = createAuthDb();
    seedUser(db);
    resetBudgetCache();
    // 200k in + 40k out của gpt-4o-mini = 200×0.15 + 40×0.6 = 30+24 = $54/1M-scale
    await recordUsage(db, USER, [
      attempt({ tokensIn: 200_000, tokensOut: 40_000 }),
    ]);
    // budget 100 USD → ratio 0.54 → none
    let state = await budgetState(db, 100);
    expect(state.spentUsd).toBeCloseTo(0.054, 3);
    expect(state.warnLevel).toBe('none');
    expect(state.blocked).toBe(false);

    // budget 0.05 USD → ratio > 1 → blocked
    state = await budgetState(db, 0.05);
    expect(state.blocked).toBe(true);
    expect(state.warnLevel).toBe('100');

    // disabled khi limit 0
    state = await budgetState(db, 0);
    expect(state.enabled).toBe(false);
    expect(state.blocked).toBe(false);
    resetBudgetCache();
  });

  it('toUsageAttempts giữ đủ trường từ client attempts', () => {
    const out = toUsageAttempts('roadmap', [
      { providerId: 'gemini', model: 'gemini-2.5-flash', status: 'http_error', tokensIn: null, tokensOut: null, estimated: 0, durationMs: 50 },
    ]);
    expect(out[0]).toMatchObject({ task: 'roadmap', provider: 'gemini', status: 'http_error' });
  });
});

describe('llmLimits + guards', () => {
  it('mặc định 3/5/5/50; env override; "0" tắt budget', () => {
    expect(llmLimits({} as CloudflareEnv)).toEqual({ match15m: 3, roadmap15m: 5, tailorMonth: 5, budgetUsd: 50 });
    expect(
      llmLimits({ LLM_MATCH_15M_LIMIT: '10', LLM_TAILOR_MONTHLY_LIMIT: '8', LLM_MONTHLY_BUDGET_USD: '0' } as CloudflareEnv)
    ).toMatchObject({ match15m: 10, tailorMonth: 8, budgetUsd: 0 });
  });

  it('quota tháng tailor chặn đúng lúc đạt limit; trả remaining', async () => {
    const db = createAuthDb();
    seedUser(db);
    const env = { LLM_TAILOR_MONTHLY_LIMIT: '2' } as CloudflareEnv;
    let q = await checkTailorMonthlyQuota(db, env, USER);
    expect(q).toEqual({ ok: true, remaining: 2 });
    await recordUsage(db, USER, [attempt({ task: 'tailor', model: 'glm-4.6' })]);
    q = await checkTailorMonthlyQuota(db, env, USER);
    expect(q).toEqual({ ok: true, remaining: 1 });
    await recordUsage(db, USER, [attempt({ task: 'tailor' }), attempt({ task: 'tailor', status: 'fabrication' })]);
    q = await checkTailorMonthlyQuota(db, env, USER);
    expect(q.ok).toBe(false); // 2 thành công (fabrication không tính)
  });

  it('guardLlmBudget chặn ở 100% với mã llm_budget_exhausted', async () => {
    const db = createAuthDb();
    seedUser(db);
    resetBudgetCache();
    await recordUsage(db, USER, [attempt({ tokensIn: 1_000_000, tokensOut: 0 })]); // $0.15
    const guard = await guardLlmBudget(db, { LLM_MONTHLY_BUDGET_USD: '0.1' } as CloudflareEnv);
    expect(guard.ok).toBe(false);
    if (!guard.ok) expect(guard.code).toBe('llm_budget_exhausted');
    resetBudgetCache();
  });
});

describe('tailor reuse 24h theo input_hash', () => {
  it('cùng hash trong 24h → tái dùng; hash khác → null', async () => {
    const db = createAuthDb();
    seedUser(db);
    db.prepare("INSERT INTO profiles (id, user_id, raw_text, structured_json) VALUES ('p1', ?, 'raw', '{}')").bind(USER).run();
    db.prepare("INSERT INTO jobs (id, source, external_id, title, url, description) VALUES ('j1', 'manual', 'x', 'T', 'https://x.test', 'd')").run();

    await saveTailoredCv(db, 'p1', 'j1', { summary: 's' } as never, 'premium/x', 'hash-a');
    expect(await findReusableTailoredCv(db, 'p1', 'hash-a')).not.toBeNull();
    expect(await findReusableTailoredCv(db, 'p1', 'hash-b')).toBeNull();
  });
});
