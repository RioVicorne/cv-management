import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chatJson, LlmError, resetProviderCooldowns } from './client';

const ENV_WITH_PROVIDERS = {
  GEMINI_API_KEY: 'gemini-key',
  GROQ_API_KEY: 'groq-key',
} as CloudflareEnv;

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

beforeEach(() => {
  // cooldown là state module-level — reset để test không ảnh hưởng nhau
  resetProviderCooldowns();
});

describe('chatJson rotation (ADR-007)', () => {
  it('provider đầu thành công — không gọi provider sau', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({ choices: [{ message: { content: '{"ok":true}' } }] })
    );
    vi.stubGlobal('fetch', fetchMock);

    const { data, provider } = await chatJson(ENV_WITH_PROVIDERS, {
      tier: 'bulk',
      system: 's',
      user: 'u',
      schema: (await import('zod')).z.object({ ok: (await import('zod')).z.boolean() }),
    });
    expect(data).toEqual({ ok: true });
    expect(provider).toBe('gemini/gemini-2.5-flash');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('provider đầu 429 → chuyển sang provider kế tiếp', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ error: 'rate limited' }, 429))
      .mockResolvedValueOnce(jsonResponse({ choices: [{ message: { content: '{"ok":1}' } }] }));
    vi.stubGlobal('fetch', fetchMock);

    const z = (await import('zod')).z;
    const { data, provider } = await chatJson(ENV_WITH_PROVIDERS, {
      tier: 'bulk',
      system: 's',
      user: 'u',
      schema: z.object({ ok: z.number() }),
    });
    expect(data).toEqual({ ok: 1 });
    expect(provider).toBe('groq/llama-3.3-70b-versatile');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('JSON sai schema → rotate tiếp thay vì trả kết quả bẩn', async () => {
    const z = (await import('zod')).z;
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ choices: [{ message: { content: '{"wrong":"shape"}' } }] }))
      .mockResolvedValueOnce(jsonResponse({ choices: [{ message: { content: '{"ok":2}' } }] }));
    vi.stubGlobal('fetch', fetchMock);

    const { data, provider } = await chatJson(ENV_WITH_PROVIDERS, {
      tier: 'bulk',
      system: 's',
      user: 'u',
      schema: z.object({ ok: z.number() }),
    });
    expect(data).toEqual({ ok: 2 });
    expect(provider).toContain('groq');
  });

  it('2 lỗi chất lượng (schema) liên tiếp → cắt ngắn request, không đốt nốt chuỗi provider', async () => {
    const z = (await import('zod')).z;
    // 3 provider khả dụng (gemini/groq/mistral) — nếu không cắt ngắn sẽ gọi cả 3.
    // (gotcha: mock phải trả Response MỚI mỗi call — body stream đọc được 1 lần)
    const env3 = { ...ENV_WITH_PROVIDERS, MISTRAL_API_KEY: 'mistral-key' } as CloudflareEnv;
    const fetchMock = vi
      .fn()
      .mockImplementation(() =>
        Promise.resolve(jsonResponse({ choices: [{ message: { content: '{"wrong":"shape"}' } }] }))
      );
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      chatJson(env3, {
        tier: 'bulk',
        system: 's',
        user: 'u',
        schema: z.object({ ok: z.number() }),
      })
    ).rejects.toThrow(LlmError);
    // Cut-off: đúng 2 call (gemini + groq) — mistral không bị đốt (audit #5)
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('1 lỗi schema rồi provider sau thành công → KHÔNG cut-off (chỉ cắt khi 2 liên tiếp)', async () => {
    const z = (await import('zod')).z;
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ choices: [{ message: { content: '{"wrong":"shape"}' } }] }))
      .mockResolvedValueOnce(jsonResponse({ choices: [{ message: { content: '{"ok":9}' } }] }));
    vi.stubGlobal('fetch', fetchMock);

    const { data, attempts } = await chatJson(ENV_WITH_PROVIDERS, {
      tier: 'bulk',
      system: 's',
      user: 'u',
      schema: z.object({ ok: z.number() }),
    });
    expect(data).toEqual({ ok: 9 });
    expect(attempts.map((a) => a.status)).toEqual(['schema_error', 'ok']);
  });

  it('không có provider nào → LlmError với thông báo cấu hình', async () => {
    await expect(
      chatJson({} as CloudflareEnv, {
        tier: 'bulk',
        system: 's',
        user: 'u',
        schema: (await import('zod')).z.any(),
      })
    ).rejects.toThrow(LlmError);
  });

  it('JSON bọc trong code fence vẫn parse được', async () => {
    const z = (await import('zod')).z;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({ choices: [{ message: { content: '```json\n{"ok":3}\n```' } }] })
      )
    );
    const { data } = await chatJson(ENV_WITH_PROVIDERS, {
      tier: 'bulk',
      system: 's',
      user: 'u',
      schema: z.object({ ok: z.number() }),
    });
    expect(data).toEqual({ ok: 3 });
  });

  it('validate hook báo vi phạm → rotate provider kế tiếp (chống bịa — ADR-005)', async () => {
    const z = (await import('zod')).z;
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ choices: [{ message: { content: '{"ok":10}' } }] }))
      .mockResolvedValueOnce(jsonResponse({ choices: [{ message: { content: '{"ok":20}' } }] }));
    vi.stubGlobal('fetch', fetchMock);

    // ok=10 vi phạm, ok=20 đạt
    const validate = (data: { ok: number }): string[] => (data.ok < 20 ? ['số quá nhỏ'] : []);
    const { data, provider } = await chatJson(ENV_WITH_PROVIDERS, {
      tier: 'bulk',
      system: 's',
      user: 'u',
      schema: z.object({ ok: z.number() }),
      validate,
    });
    expect(data).toEqual({ ok: 20 });
    expect(provider).toContain('groq');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('mọi provider đều vi phạm validate → LlmError (không trả kết quả bẩn)', async () => {
    const z = (await import('zod')).z;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse({ choices: [{ message: { content: '{"ok":1}' } }] }))
    );
    await expect(
      chatJson(ENV_WITH_PROVIDERS, {
        tier: 'bulk',
        system: 's',
        user: 'u',
        schema: z.object({ ok: z.number() }),
        validate: () => ['luôn vi phạm'],
      })
    ).rejects.toThrow(LlmError);
  });
});

describe('provider cooldown (ADR-007: retry/backoff)', () => {
  const schema = (zInstance: typeof import('zod').z) => zInstance.object({ ok: zInstance.number() });

  beforeEach(() => {
    resetProviderCooldowns();
  });

  it('provider lỗi → call kế tiếp trong isolate bỏ qua provider đó', async () => {
    const z = (await import('zod')).z;
    // mockImplementation (không mockResolvedValue) để mỗi fetch nhận Response MỚI —
    // body của một Response chỉ đọc được một lần
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ error: 'rate limited' }, 429))
      .mockImplementation(() => Promise.resolve(jsonResponse({ choices: [{ message: { content: '{"ok":1}' } }] })));
    vi.stubGlobal('fetch', fetchMock);

    // Call 1: gemini 429 → rotate groq thành công
    await chatJson(ENV_WITH_PROVIDERS, { tier: 'bulk', system: 's', user: 'u', schema: schema(z) });
    // Call 2: gemini đang cooldown → thẳng groq, chỉ 1 fetch
    const { provider } = await chatJson(ENV_WITH_PROVIDERS, {
      tier: 'bulk',
      system: 's',
      user: 'u',
      schema: schema(z),
    });
    expect(provider).toContain('groq');
    expect(fetchMock).toHaveBeenCalledTimes(3); // 2 (call 1) + 1 (call 2)
  });

  it('hết cooldown → provider cũ được thử lại theo thứ tự ưu tiên', async () => {
    const z = (await import('zod')).z;
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ error: 'rate limited' }, 429))
      .mockImplementation(() => Promise.resolve(jsonResponse({ choices: [{ message: { content: '{"ok":1}' } }] })));
    vi.stubGlobal('fetch', fetchMock);

    await chatJson(ENV_WITH_PROVIDERS, { tier: 'bulk', system: 's', user: 'u', schema: schema(z) });
    // giả lập hơn 60s trôi qua
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 61_000);
    const { provider } = await chatJson(ENV_WITH_PROVIDERS, {
      tier: 'bulk',
      system: 's',
      user: 'u',
      schema: schema(z),
    });
    expect(provider).toContain('gemini'); // ưu tiên trở lại
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('tất cả provider đang cooldown → vẫn thử (thà tốn call còn hơn fail)', async () => {
    const z = (await import('zod')).z;
    const alwaysInvalid = vi
      .fn()
      .mockImplementation(() => Promise.resolve(jsonResponse({ choices: [{ message: { content: '{"ok":1}' } }] })));
    vi.stubGlobal('fetch', alwaysInvalid);
    // trải qua một vòng fail toàn bộ (validate luôn sai) → cả hai provider vào cooldown
    await chatJson(ENV_WITH_PROVIDERS, {
      tier: 'bulk',
      system: 's',
      user: 'u',
      schema: schema(z),
      validate: () => ['vi phạm'],
    }).catch(() => undefined);

    // call kế: available rỗng → vẫn thử lại cả hai theo thứ tự cũ; gemini đầu tiên thành công
    const fetchMock = vi
      .fn()
      .mockImplementation(() => Promise.resolve(jsonResponse({ choices: [{ message: { content: '{"ok":2}' } }] })));
    vi.stubGlobal('fetch', fetchMock);
    const { data, provider } = await chatJson(ENV_WITH_PROVIDERS, {
      tier: 'bulk',
      system: 's',
      user: 'u',
      schema: schema(z),
    });
    expect(data).toEqual({ ok: 2 });
    expect(provider).toContain('gemini');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
