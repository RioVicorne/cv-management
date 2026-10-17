import { describe, expect, it } from 'vitest';
import { resolveProviders } from './providers';

const FREE_ENV = {
  GEMINI_API_KEY: 'gemini-key',
  GROQ_API_KEY: 'groq-key',
} as CloudflareEnv;

describe('resolveProviders — custom bulk provider (ADR-010)', () => {
  it('đủ 3 biến BULK_LLM_* → đứng đầu rotation bulk, bỏ trailing slash', () => {
    const env = {
      ...FREE_ENV,
      BULK_LLM_BASE_URL: 'https://x.example/v1/',
      BULK_LLM_API_KEY: 'custom-key',
      BULK_LLM_MODEL: 'my-model',
    } as CloudflareEnv;
    const providers = resolveProviders('bulk', env);
    expect(providers[0]).toMatchObject({
      id: 'bulk-custom',
      baseUrl: 'https://x.example/v1',
      defaultModel: 'my-model',
    });
    expect(providers.map((p) => p.id)).toEqual(['bulk-custom', 'gemini', 'groq']);
  });

  it('thiếu 1 trong 3 biến → bỏ qua custom provider', () => {
    const env = {
      ...FREE_ENV,
      BULK_LLM_BASE_URL: 'https://x.example/v1',
      BULK_LLM_API_KEY: 'custom-key',
    } as CloudflareEnv;
    expect(resolveProviders('bulk', env).map((p) => p.id)).toEqual(['gemini', 'groq']);
  });

  it('không cấu hình gì → rỗng (chatJson sẽ báo lỗi hướng dẫn)', () => {
    expect(resolveProviders('bulk', {} as CloudflareEnv)).toEqual([]);
  });

  it('tier premium: premium → bulk-custom → free tier', () => {
    const env = {
      ...FREE_ENV,
      BULK_LLM_BASE_URL: 'https://x.example/v1',
      BULK_LLM_API_KEY: 'custom-key',
      BULK_LLM_MODEL: 'my-model',
      PREMIUM_LLM_BASE_URL: 'https://p.example/v1',
      PREMIUM_LLM_API_KEY: 'premium-key',
    } as CloudflareEnv;
    expect(resolveProviders('premium', env).map((p) => p.id)).toEqual([
      'premium',
      'bulk-custom',
      'gemini',
      'groq',
    ]);
  });

  it('tier premium thiếu PREMIUM_LLM_* → chỉ bulk', () => {
    expect(resolveProviders('premium', FREE_ENV).map((p) => p.id)).toEqual(['gemini', 'groq']);
  });
});
