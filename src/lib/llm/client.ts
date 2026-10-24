// Client LLM JSON-structured theo ADR-007: gọi chat/completions của provider
// OpenAI-compatible, ép JSON, rotate provider khi 429/5xx/network/schema lỗi.
// Luôn log provider nào phục vụ request để debug chất lượng giữa các free tier.

import type { z } from 'zod';
import { resolveProviders, type LlmEnv, type LlmProvider, type LlmTier } from './providers';

// 120s: pool proxy tự host (ADR-010 bulk-custom) có target free chậm (25–70s cho
// prompt lớn); 60s cũ cắt ngang các target vẫn đang trả kết quả hợp lệ.
const REQUEST_TIMEOUT_MS = 120_000;

// Cooldown ngắn sau lỗi (ADR-007 hứa retry/backoff): provider vừa 429/5xx/sai schema
// không bị đập vào đầu tiên ở call kế tiếp — một run match có tới 25 call LLM liên tiếp.
// Map sống trong isolate (best-effort): Cloudflare thu hồi isolate bất cứ lúc nào thì
// chỉ mất tối ưu, không mất đúng đắn.
const PROVIDER_COOLDOWN_MS = 60_000;
const cooldownUntil = new Map<string, number>();

/** Xóa mọi cooldown — chỉ để test độc lập nhau. */
export function resetProviderCooldowns(): void {
  cooldownUntil.clear();
}

export class LlmError extends Error {
  constructor(
    message: string,
    public readonly attempts: { provider: string; error: string }[]
  ) {
    super(message);
    this.name = 'LlmError';
  }
}

export interface ChatJsonOptions<T> {
  tier: LlmTier;
  system: string;
  user: string;
  schema: z.ZodType<T>;
  /** Kiểm chứng ngữ nghĩa sau zod (chống bịa CV — ADR-005, fabrication.ts). Trả về
   *  danh sách vi phạm; khác rỗng → coi như dữ liệu hỏng, rotate provider kế tiếp. */
  validate?: (data: T) => string[];
  maxTokens?: number;
  temperature?: number;
}

interface ChatResponse {
  choices?: { message?: { content?: string } }[];
}

function extractJson(content: string): unknown {
  const trimmed = content.trim();
  // một số model bọc JSON trong ```json ... ``` dù đã bật json_object
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = fenced ? fenced[1] : trimmed;
  return JSON.parse(raw);
}

async function callProvider<T>(
  provider: LlmProvider,
  apiKey: string,
  options: ChatJsonOptions<T>
): Promise<unknown> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(`${provider.baseUrl}/chat/completions`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: provider.defaultModel,
        messages: [
          { role: 'system', content: options.system },
          { role: 'user', content: options.user },
        ],
        response_format: { type: 'json_object' },
        max_tokens: options.maxTokens ?? 4096,
        temperature: options.temperature ?? 0.2,
      }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status}: ${detail.slice(0, 300)}`);
    }
    const data = (await res.json()) as ChatResponse;
    const content = data.choices?.[0]?.message?.content;
    if (!content) throw new Error('response không có content');
    return extractJson(content);
  } finally {
    clearTimeout(timeout);
  }
}

/** Gọi LLM và ép kết quả qua zod schema. Rotate provider cho tới khi có kết quả hợp lệ. */
export async function chatJson<T>(
  env: LlmEnv,
  options: ChatJsonOptions<T>
): Promise<{ data: T; provider: string }> {
  const providers = resolveProviders(options.tier, env);
  if (providers.length === 0) {
    throw new LlmError(
      'Không có LLM provider nào được cấu hình — điền đủ BULK_LLM_BASE_URL/_API_KEY/_MODEL hoặc ít nhất GEMINI_API_KEY/GROQ_API_KEY (xem .dev.vars.example, ADR-007/010)',
      []
    );
  }

  const attempts: { provider: string; error: string }[] = [];
  // Bỏ qua provider đang cooldown; tất cả đang cooldown thì thử lại theo thứ tự cũ
  // (thà tốn một call còn hơn fail cả request).
  const now = Date.now();
  const available = providers.filter((p) => (cooldownUntil.get(p.id) ?? 0) <= now);
  const candidates = available.length > 0 ? available : providers;
  for (const provider of candidates) {
    const apiKey = env[provider.apiKeyEnv] as string;
    try {
      const json = await callProvider(provider, apiKey, options);
      const parsed = options.schema.safeParse(json);
      if (!parsed.success) {
        throw new Error(`schema mismatch: ${parsed.error.issues[0]?.message ?? 'unknown'}`);
      }
      const violations = options.validate?.(parsed.data) ?? [];
      if (violations.length > 0) {
        throw new Error(`vi phạm ràng buộc nghiệp vụ: ${violations[0]}`);
      }
      cooldownUntil.delete(provider.id);
      return { data: parsed.data, provider: `${provider.id}/${provider.defaultModel}` };
    } catch (err) {
      cooldownUntil.set(provider.id, Date.now() + PROVIDER_COOLDOWN_MS);
      const message = err instanceof Error ? err.message : String(err);
      attempts.push({ provider: provider.id, error: message });
      console.warn(`[llm] provider ${provider.id} thất bại: ${message}`);
    }
  }
  throw new LlmError('Tất cả LLM provider đều thất bại', attempts);
}
