// Test infrastructure cho auth (vitest) — KHÔNG import trong code app.
// D1 stub chạy SQL THẬT trên node:sqlite in-memory: constraint/CHECK/UNIQUE của
// migrations đều có hiệu lực, khác hẳn stub mô phỏng bằng object. Schema được
// nạp từ toàn bộ chain migrations nên luôn khớp với schema thật của D1.
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import type { AstroCookies } from 'astro';

// Secret dùng chung cho các test cần ký token (OTP F26) — trùng giá trị trong testEnv ở dưới
export const AUTH_SECRET = 'test-secret-0123456789abcdef0123456789abcdef';

export function createAuthDb(): D1Database {
  const sqlite = new DatabaseSync(':memory:');
  const migrationsDir = new URL('../../migrations/', import.meta.url);
  for (const file of readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()) {
    sqlite.exec(readFileSync(new URL(file, migrationsDir), 'utf8'));
  }
  return wrapD1(sqlite);
}

/** Bọc một DatabaseSync thành D1Database — dùng khi test cần truy vấn raw (seed/assert). */
export function wrapD1(sqlite: DatabaseSync): D1Database {
  const db = {
    prepare(sql: string): D1PreparedStatement {
      const prepared = sqlite.prepare(sql);
      const bound: unknown[] = [];
      const stmt = {
        bind(...params: unknown[]) {
          bound.push(...params);
          return stmt;
        },
        async first<T = unknown>(): Promise<T | null> {
          return (prepared.get(...(bound as never[])) ?? null) as T | null;
        },
        async run() {
          const info = prepared.run(...(bound as never[]));
          return {
            results: [],
            success: true,
            meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) },
          };
        },
        async all<T = unknown>(): Promise<{ results: T[] }> {
          return { results: prepared.all(...(bound as never[])) as T[] };
        },
      };
      return stmt as unknown as D1PreparedStatement;
    },
    async batch<T = unknown>(statements: D1PreparedStatement[]): Promise<T[]> {
      // D1 batch là transaction nguyên tố — giữ đúng ngữ nghĩa trong test.
      sqlite.exec('BEGIN');
      try {
        const results: T[] = [];
        for (const statement of statements) {
          results.push(await (statement as unknown as { run(): Promise<T> }).run());
        }
        sqlite.exec('COMMIT');
        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  };
  return db as unknown as D1Database;
}

const BASE_ENV = {
  ENVIRONMENT: 'local',
  AUTH_BASE_URL: 'https://app.example.com',
  AUTH_SECRET: AUTH_SECRET,
  RESEND_API_KEY: 're_test_key',
  AUTH_EMAIL_FROM: 'Việc Nhanh AI <no-reply@example.com>',
} as CloudflareEnv;

/** Env cho code đọc env.DB (email-flow, rate-limit…) — override qua object. */
export function testEnv(overrides: Partial<CloudflareEnv> = {}): CloudflareEnv {
  return { ...BASE_ENV, ...overrides };
}

/** Request giống những gì Astro route nhận được, gắn sẵn cf-connecting-ip cho rate limit. */
export function testRequest(url: string, ip = '203.0.113.9'): Request {
  return new Request(url, { headers: { 'cf-connecting-ip': ip } });
}

export interface TestCookies {
  cookies: AstroCookies;
  store: Map<string, string>;
}

export function createTestCookies(): TestCookies {
  const store = new Map<string, string>();
  const cookies = {
    get: (name: string) => (store.has(name) ? { value: store.get(name)! } : undefined),
    set: (name: string, value: string) => {
      store.set(name, value);
    },
    delete: (name: string) => {
      store.delete(name);
    },
  } as unknown as AstroCookies;
  return { cookies, store };
}
