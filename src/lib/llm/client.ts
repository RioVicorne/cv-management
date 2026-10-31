// Client LLM JSON-structured theo ADR-007: gọi chat/completions của provider
// OpenAI-compatible (Gateway qua BULK_LLM_*/PREMIUM_LLM_*), ép JSON, rotate
// provider khi 429/5xx/network/schema lỗi. Luôn log provider nào phục vụ request.
//
// Audit LLM (2026-10-31): mọi attempt trả về cho caller kèm usage tokens +
// model THỰC TẾ + phân loại lỗi — route ghi vào llm_usage (client.ts giữ
// side-effect-free, không đụng D1). Thiếu usage từ Gateway → ước lượng từ
// độ dài prompt, đánh dấu estimated=1.

import type { z } from 'zod';
import { resolveProviders, type LlmEnv, type LlmProvider, type LlmTier } from './providers';
import { estimateTokens, type UsageStatus } from './usage';

// 120s: pool proxy tự host (ADR-010 bulk-custom) có target free chậm (25–70s cho
// prompt lớn); 60s cũ cắt ngang các target vẫn đang trả kết quả hợp lệ.
const REQUEST_TIMEOUT_MS = 120_000;

// Cooldown ngắn sau lỗi hạ tầng (429/5xx/timeout) — provider không bị đập vào
// đầu tiên ở call kế tiếp (một run match có tới 25 call liên tiếp).
const PROVIDER_COOLDOWN_MS = 60_000;
// Lỗi CHẤT LƯỢNG (schema/fabrication) là lỗi của model, không phải hạ tầng —
// cooldown dài để call kế tiếp đổi model khác thay vì đốt call trên model rác.
const QUALITY_COOLDOWN_MS = 5 * 60_000;
const cooldownUntil = new Map<string, number>();

/** Xóa mọi cooldown — chỉ để test độc lập nhau. */
export function resetProviderCooldowns(): void {
  cooldownUntil.clear();
}

export class LlmError extends Error {
  constructor(
    message: string,
    public readonly attempts: AttemptInfo[]
  ) {
    super(message);
    this.name = 'LlmError';
  }
}

/** Kết quả 1 lần thử provider — nguyên liệu cho llm_usage (kể cả fail: tiền thật). */
export interface AttemptInfo {
  providerId: string;
  model: string | null; // model thực tế từ response (Gateway fallback đổi model)
  status: UsageStatus;
  tokensIn: number | null;
  tokensOut: number | null;
  estimated: 0 | 1;
  durationMs: number;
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
  /** Tác vụ nghiệp vụ — telemetry + override model theo task (env LLM_MODEL_<TASK>). */
  task?: string;
  /** User id gửi trong trường `user` chuẩn OpenAI — đối soát phía Gateway (chỉ ID, không dữ liệu CV). */
  userId?: string;
}

interface ChatResponse {
  choices?: { message?: { content?: string } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
  model?: string;
}

function extractJson(content: string): unknown {
  const trimmed = content.trim();
  // một số model bọc JSON trong ```json ... ``` dù đã bật json_object
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = fenced ? fenced[1] : trimmed;
  return JSON.parse(raw);
}

class HttpProviderError extends Error {}
class NoContentError extends Error {}

interface ProviderResult {
  json: unknown;
  usage: { prompt_tokens?: number; completion_tokens?: number } | null;
  model: string | null;
}

async function callProvider(
  provider: LlmProvider,
  model: string,
  apiKey: string,
  options: ChatJsonOptions<unknown>
): Promise<ProviderResult> {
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
        model,
        messages: [
          { role: 'system', content: options.system },
          { role: 'user', content: options.user },
        ],
        response_format: { type: 'json_object' },
        max_tokens: options.maxTokens ?? 4096,
        temperature: options.temperature ?? 0.2,
        ...(options.userId ? { user: options.userId } : {}),
      }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new HttpProviderError(`HTTP ${res.status}: ${detail.slice(0, 300)}`);
    }
    const data = (await res.json()) as ChatResponse;
    const content = data.choices?.[0]?.message?.content;
    if (!content) throw new NoContentError('response không có content');
    return { json: extractJson(content), usage: data.usage ?? null, model: data.model ?? null };
  } finally {
    clearTimeout(timeout);
  }
}

/** Model cho call này: env LLM_MODEL_<TASK> (định tuyến per-feature qua Gateway)
 *  override default của provider — business logic không biết tới tầng này. */
function resolveModel(provider: LlmProvider, env: LlmEnv, task?: string): string {
  if (task) {
    const override = env[`LLM_MODEL_${task.toUpperCase()}` as keyof LlmEnv] as string | undefined;
    if (typeof override === 'string' && override.trim() !== '') return override.trim();
  }
  return provider.defaultModel;
}

/** Gọi LLM và ép kết quả qua zod schema. Rotate provider cho tới khi có kết quả hợp lệ.
 *  Trả về attempts của MỌI provider đã thử (thành công lẫn fail) để route ghi telemetry. */
export async function chatJson<T>(
  env: LlmEnv,
  options: ChatJsonOptions<T>
): Promise<{ data: T; provider: string; attempts: AttemptInfo[] }> {
  const providers = resolveProviders(options.tier, env);
  if (providers.length === 0) {
    throw new LlmError(
      'Không có LLM provider nào được cấu hình — điền đủ BULK_LLM_BASE_URL/_API_KEY/_MODEL hoặc ít nhất GEMINI_API_KEY/GROQ_API_KEY (xem .dev.vars.example, ADR-007/010)',
      []
    );
  }

  const attempts: AttemptInfo[] = [];
  // 2 lỗi CHẤT LƯỢNG (schema/fabrication) liên tiếp trong cùng request = prompt
  // này model nào cũng trả rác — cắt ngắn cả request thay vì đốt nốt chuỗi
  // provider (mỗi call là tiền thật; audit LLM hiệu chỉnh #5).
  let qualityFails = 0;
  // Bỏ qua provider đang cooldown; tất cả đang cooldown thì thử lại theo thứ tự cũ
  // (thà tốn một call còn hơn fail cả request).
  const now = Date.now();
  const available = providers.filter((p) => (cooldownUntil.get(p.id) ?? 0) <= now);
  const candidates = available.length > 0 ? available : providers;

  for (const provider of candidates) {
    const model = resolveModel(provider, env, options.task);
    const apiKey = env[provider.apiKeyEnv] as string;
    const startedAt = Date.now();
    try {
      const result = await callProvider(provider, model, apiKey, options as ChatJsonOptions<unknown>);
      // Token: dùng usage thật nếu Gateway trả; thiếu → ước lượng (estimated=1)
      const hasUsage = typeof result.usage?.prompt_tokens === 'number';
      const tokensIn = hasUsage ? result.usage!.prompt_tokens! : estimateTokens(`${options.system}\n${options.user}`);
      const tokensOut = hasUsage ? (result.usage!.completion_tokens ?? 0) : 0;
      const estimated: 0 | 1 = hasUsage ? 0 : 1;
      const actualModel = result.model ?? model;

      const parsed = options.schema.safeParse(result.json);
      if (!parsed.success) {
        attempts.push({
          providerId: provider.id,
          model: actualModel,
          status: 'schema_error',
          tokensIn,
          tokensOut,
          estimated,
          durationMs: Date.now() - startedAt,
        });
        cooldownUntil.set(provider.id, Date.now() + QUALITY_COOLDOWN_MS);
        console.warn(`[llm] provider ${provider.id} thất bại (schema_error): schema mismatch: ${parsed.error.issues[0]?.message ?? 'unknown'}`);
        qualityFails += 1;
        if (qualityFails >= 2) break;
        continue;
      }

      const violations = options.validate?.(parsed.data) ?? [];
      if (violations.length > 0) {
        attempts.push({
          providerId: provider.id,
          model: actualModel,
          status: 'fabrication',
          tokensIn,
          tokensOut,
          estimated,
          durationMs: Date.now() - startedAt,
        });
        cooldownUntil.set(provider.id, Date.now() + QUALITY_COOLDOWN_MS);
        console.warn(`[llm] provider ${provider.id} thất bại (fabrication): ${violations[0]}`);
        qualityFails += 1;
        if (qualityFails >= 2) break;
        continue;
      }

      cooldownUntil.delete(provider.id);
      attempts.push({
        providerId: provider.id,
        model: actualModel,
        status: 'ok',
        tokensIn,
        tokensOut,
        estimated,
        durationMs: Date.now() - startedAt,
      });
      return { data: parsed.data, provider: `${provider.id}/${model}`, attempts };
    } catch (err) {
      // HTTP/timeout/no_content — call không sinh output token, usage thường thiếu
      const status: UsageStatus =
        err instanceof NoContentError ? 'no_content' : err instanceof Error && err.name === 'AbortError' ? 'timeout' : 'http_error';
      attempts.push({
        providerId: provider.id,
        model,
        status,
        tokensIn: null,
        tokensOut: null,
        estimated: 0,
        durationMs: Date.now() - startedAt,
      });
      cooldownUntil.set(provider.id, Date.now() + PROVIDER_COOLDOWN_MS);
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`[llm] provider ${provider.id} thất bại (${status}): ${message}`);
    }
  }
  throw new LlmError('Tất cả LLM provider đều thất bại', attempts);
}
