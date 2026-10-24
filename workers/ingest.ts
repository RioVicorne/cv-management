// Ingest cron worker (FDD 2.6) — chạy độc lập với app chính,
// deploy bằng wrangler.ingest.jsonc. Logic sync dùng chung nằm ở src/ingest/
// (F2). Import relative là thói quen từ wrangler 3; wrangler 4 (esbuild) đã
// resolve alias @/ qua tsconfig paths (verify dry-run, ADR-064) — worker mcp.ts
// dùng alias bình thường.

import { syncAll } from '../src/ingest/sync';
import type { SyncResult } from '../src/ingest/sync';
import { purgeExpiredAuthData } from '../src/lib/auth/cleanup';

interface Env {
  DB: D1Database;
  ENVIRONMENT: string;
  // Adapter Freelancer OAuth — secret riêng của worker này (per-worker, không
  // kế thừa từ app chính); thiếu thì nguồn freelancer lỗi nhưng các nguồn khác
  // vẫn chạy (syncSource isolate từng nguồn).
  FREELANCER_CLIENT_ID?: string;
  FREELANCER_CLIENT_SECRET?: string;
}

export default {
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      (async () => {
        console.log(`[ingest] cron fired — env=${env.ENVIRONMENT}`);
        try {
          const results: SyncResult[] = await syncAll(env);
          for (const r of results) {
            console.log(
              `[ingest] ${r.source}: ${r.status} fetched=${r.fetched} inserted=${r.inserted}${r.error ? ` error="${r.error}"` : ''}`,
            );
          }
        } catch (error) {
          console.error('[ingest] syncAll failed:', error);
        }
        // Dọn dữ liệu auth hết hạn (ADR không cần — bảo trì schema) — khối try/catch
        // ĐỘC LẬP để sync lỗi thì dọn dẹp vẫn chạy, và ngược lại.
        try {
          const purged = await purgeExpiredAuthData(env.DB);
          console.log(
            `[ingest] auth cleanup: sessions=${purged.sessions} tokens=${purged.tokens} rate_limits=${purged.rateLimits}`,
          );
        } catch (error) {
          console.error('[ingest] auth cleanup failed:', error);
        }
      })()
    );
  },
};
