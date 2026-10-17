// Điều phối sync nguồn job (FDD 2.6, US-05): chạy adapter → upsert → ghi sync_runs.
// Dùng chung bởi POST /api/jobs/sync (app chính) và cron worker workers/ingest.ts —
// vì worker bundle bằng wrangler/esbuild (không resolve alias @/) nên file này và
// các module src/ingest/ dùng relative import (pattern freelancer.ts).

import type { JobSource, NormalizedJob } from './types';
import { upsertJobs } from './normalize';
import { fetchFreelancerJobs } from './adapters/freelancer';
import { fetchVlanceJobs } from './adapters/vlance';
import { fetchRemoteOkJobs } from './adapters/remoteok';
import { fetchRemotiveJobs } from './adapters/remotive';

/**
 * Env tối thiểu mà sync cần — đặt kiểu cấu trúc thay vì CloudflareEnv để cả
 * app chính (CloudflareEnv) lẫn cron worker (Env riêng, chỉ có DB) đều truyền được.
 */
export interface SyncEnv {
  DB: D1Database;
  FREELANCER_CLIENT_ID?: string;
  FREELANCER_CLIENT_SECRET?: string;
}

export interface SyncResult {
  source: JobSource;
  status: 'ok' | 'error';
  fetched: number;
  inserted: number;
  error?: string;
}

/** Các nguồn sync tự động; 'manual' đi qua POST /api/jobs/import nên không nằm ở đây. */
const SYNC_SOURCES = ['freelancer', 'vlance', 'remoteok', 'remotive'] as const;

async function fetchJobs(env: SyncEnv, source: JobSource): Promise<NormalizedJob[]> {
  switch (source) {
    case 'freelancer':
      // cast an toàn: freelancer.ts chỉ đọc FREELANCER_CLIENT_ID/SECRET —
      // SyncEnv đúng tập binding mà nó dùng (kiểm tra thiếu key đã có trong adapter)
      return fetchFreelancerJobs(env as CloudflareEnv);
    case 'vlance':
      return fetchVlanceJobs(env as CloudflareEnv);
    case 'remoteok':
      return fetchRemoteOkJobs(env as CloudflareEnv);
    case 'remotive':
      return fetchRemotiveJobs(env as CloudflareEnv);
    default:
      throw new Error(`Nguồn "${source}" không sync tự động — dùng POST /api/jobs/import`);
  }
}

/** Ghi 1 row sync_runs cho mỗi lần chạy nguồn (cả ok lẫn error) — phục vụ ops/US-05. */
async function recordSyncRun(
  db: D1Database,
  row: { source: JobSource; status: 'ok' | 'error'; fetched: number; inserted: number; error?: string },
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO sync_runs (id, source, status, jobs_fetched, jobs_new, error, finished_at)
       VALUES (?, ?, ?, ?, ?, ?, datetime('now'))`,
    )
    .bind(
      crypto.randomUUID(),
      row.source,
      row.status,
      row.fetched,
      row.inserted,
      row.error ?? null,
    )
    .run();
}

/**
 * Sync đúng 1 nguồn. Adapter lỗi (timeout/bị chặn/thiếu secret) KHÔNG ném ra ngoài —
 * ghi sync_runs status=error rồi trả SyncResult, để nguồn khác không bị ảnh hưởng (US-04).
 */
export async function syncSource(env: SyncEnv, source: JobSource): Promise<SyncResult> {
  try {
    const jobs = await fetchJobs(env, source);
    const { inserted } = await upsertJobs(env.DB, jobs);
    await recordSyncRun(env.DB, { source, status: 'ok', fetched: jobs.length, inserted });
    return { source, status: 'ok', fetched: jobs.length, inserted };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    // log đầy đủ cho debug, message rút gọn khi lưu DB (cột error không cần 8KB)
    console.error(`[ingest] sync ${source} lỗi: ${message}`);
    try {
      await recordSyncRun(env.DB, { source, status: 'error', fetched: 0, inserted: 0, error: message.slice(0, 500) });
    } catch (dbErr) {
      console.error(`[ingest] không ghi được sync_runs cho ${source}: ${String(dbErr)}`);
    }
    return { source, status: 'error', fetched: 0, inserted: 0, error: message };
  }
}

/**
 * Đánh dấu hết hạn job không được làm mới sau `days` ngày (US-05: "job cũ tự ẩn").
 * Mọi query đọc job đã lọc expired_at IS NULL nên job hết hạn tự biến mất khỏi UI/matching.
 */
export async function expireOldJobs(db: D1Database, days = 30): Promise<number> {
  const result = await db
    .prepare(
      `UPDATE jobs SET expired_at = datetime('now')
       WHERE expired_at IS NULL AND fetched_at < datetime('now', ?)`,
    )
    .bind(`-${days} days`)
    .run();
  return result.meta?.changes ?? 0;
}

/**
 * Sync toàn bộ nguồn song song. Promise.allSettled là lớp bảo vệ thứ hai:
 * syncSource đã tự bắt lỗi, nhưng nếu chính nó ném (bug/lỗi type) các nguồn
 * khác vẫn phải có kết quả.
 */
export async function syncAll(env: SyncEnv): Promise<SyncResult[]> {
  const settled = await Promise.allSettled(SYNC_SOURCES.map((source) => syncSource(env, source)));
  const results = settled.map((outcome, i) => {
    const source: JobSource = SYNC_SOURCES[i];
    if (outcome.status === 'fulfilled') return outcome.value;
    return {
      source,
      status: 'error' as const,
      fetched: 0,
      inserted: 0,
      error: outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason),
    };
  });
  const expired = await expireOldJobs(env.DB);
  if (expired > 0) console.log(`[ingest] đánh dấu hết hạn ${expired} job cũ quá 30 ngày`);
  return results;
}
