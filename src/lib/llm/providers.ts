// Registry provider LLM OpenAI-compatible (ADR-007).
// Tier "bulk": free tier rotation theo thứ tự ưu tiên — provider nào thiếu API key thì bỏ qua.
// Tier "premium": provider trả phí cho tác vụ viết CV, thiếu cấu hình thì fallback về bulk.

export type LlmTier = 'bulk' | 'premium';

/**
 * Tập con env mà tầng LLM đọc — CloudflareEnv (app chính) thỏa mãn về mặt cấu trúc;
 * worker MCP (env riêng, ít binding) truyền được mà không phải khai báo bindings thừa
 * (pattern SyncEnv của ingest worker).
 */
export interface LlmEnv {
  GEMINI_API_KEY?: string;
  GROQ_API_KEY?: string;
  MISTRAL_API_KEY?: string;
  CEREBRAS_API_KEY?: string;
  BULK_LLM_BASE_URL?: string;
  BULK_LLM_API_KEY?: string;
  BULK_LLM_MODEL?: string;
  PREMIUM_LLM_BASE_URL?: string;
  PREMIUM_LLM_API_KEY?: string;
  PREMIUM_LLM_MODEL?: string;
  // Audit LLM: định tuyến model theo feature qua Gateway (LLM_MODEL_<TASK>) —
  // thiếu thì dùng defaultModel của provider.
  LLM_MODEL_MATCH?: string;
  LLM_MODEL_EXTRACT?: string;
  LLM_MODEL_ROADMAP?: string;
  LLM_MODEL_PLAN?: string;
  LLM_MODEL_TAILOR?: string;
  LLM_MODEL_COACH?: string;
}

export interface LlmProvider {
  id: string;
  baseUrl: string;
  apiKeyEnv: keyof LlmEnv;
  defaultModel: string;
}

export const BULK_PROVIDERS: LlmProvider[] = [
  {
    id: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    apiKeyEnv: 'GEMINI_API_KEY',
    defaultModel: 'gemini-2.5-flash',
  },
  {
    id: 'groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    apiKeyEnv: 'GROQ_API_KEY',
    defaultModel: 'llama-3.3-70b-versatile',
  },
  {
    id: 'mistral',
    baseUrl: 'https://api.mistral.ai/v1',
    apiKeyEnv: 'MISTRAL_API_KEY',
    defaultModel: 'mistral-small-latest',
  },
  {
    id: 'cerebras',
    baseUrl: 'https://api.cerebras.ai/v1',
    apiKeyEnv: 'CEREBRAS_API_KEY',
    defaultModel: 'llama-3.3-70b',
  },
];

/** Provider OpenAI-compatible tuỳ chỉnh cho tier bulk (ADR-010): bật khi đủ 3 biến BULK_LLM_*. */
function customBulkProvider(env: LlmEnv): LlmProvider | null {
  if (env.BULK_LLM_BASE_URL && env.BULK_LLM_API_KEY && env.BULK_LLM_MODEL) {
    return {
      id: 'bulk-custom',
      baseUrl: env.BULK_LLM_BASE_URL.replace(/\/$/, ''),
      apiKeyEnv: 'BULK_LLM_API_KEY',
      defaultModel: env.BULK_LLM_MODEL,
    };
  }
  return null;
}

/** Danh sách provider sẽ thử (đã lọc theo key có trong env), theo thứ tự ưu tiên. */
export function resolveProviders(tier: LlmTier, env: LlmEnv): LlmProvider[] {
  const bulk = BULK_PROVIDERS.filter((p) => !!env[p.apiKeyEnv]);
  const custom = customBulkProvider(env);
  if (tier === 'premium' && env.PREMIUM_LLM_API_KEY && env.PREMIUM_LLM_BASE_URL) {
    const premium: LlmProvider = {
      id: 'premium',
      baseUrl: env.PREMIUM_LLM_BASE_URL.replace(/\/$/, ''),
      apiKeyEnv: 'PREMIUM_LLM_API_KEY',
      defaultModel: env.PREMIUM_LLM_MODEL ?? 'glm-4.6',
    };
    // premium trước, fallback về bulk (custom → free tier) nếu premium lỗi
    return [premium, ...(custom ? [custom] : []), ...bulk];
  }
  return custom ? [custom, ...bulk] : bulk;
}
