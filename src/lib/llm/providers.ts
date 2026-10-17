// Registry provider LLM OpenAI-compatible (ADR-007).
// Tier "bulk": free tier rotation theo thứ tự ưu tiên — provider nào thiếu API key thì bỏ qua.
// Tier "premium": provider trả phí cho tác vụ viết CV, thiếu cấu hình thì fallback về bulk.

export type LlmTier = 'bulk' | 'premium';

export interface LlmProvider {
  id: string;
  baseUrl: string;
  apiKeyEnv: keyof CloudflareEnv;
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

/** Danh sách provider sẽ thử (đã lọc theo key có trong env), theo thứ tự ưu tiên. */
export function resolveProviders(tier: LlmTier, env: CloudflareEnv): LlmProvider[] {
  if (tier === 'premium' && env.PREMIUM_LLM_API_KEY && env.PREMIUM_LLM_BASE_URL) {
    const premium: LlmProvider = {
      id: 'premium',
      baseUrl: env.PREMIUM_LLM_BASE_URL.replace(/\/$/, ''),
      apiKeyEnv: 'PREMIUM_LLM_API_KEY',
      defaultModel: env.PREMIUM_LLM_MODEL ?? 'glm-4.6',
    };
    // premium trước, fallback về bulk nếu premium lỗi
    return [premium, ...resolveProviders('bulk', env)];
  }
  return BULK_PROVIDERS.filter((p) => !!env[p.apiKeyEnv]);
}
