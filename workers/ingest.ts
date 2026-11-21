// Ingest cron worker (FDD 2.6) — chạy độc lập với app chính,
// deploy bằng wrangler.ingest.jsonc. Logic sync dùng chung nằm ở src/ingest/
// (F2). Import relative là thói quen từ wrangler 3; wrangler 4 (esbuild) đã
// resolve alias @/ qua tsconfig paths (verify dry-run, ADR-064) — worker mcp.ts
// dùng alias bình thường.

import { syncAll } from '../src/ingest/sync';
import type { SyncResult } from '../src/ingest/sync';
import { purgeExpiredAuthData, purgeSepayLedger, purgeUnverifiedUsers } from '../src/lib/auth/cleanup';
import { abandonDeadJobs } from '../src/lib/llm-jobs';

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
          // ADR-215 (audit run-2 F10/F16): retention sổ giao dịch ngân hàng (90 ngày,
          // chỉ bản ghi không khớp đơn) + dọn tài khoản đăng ký mà không bao giờ verify
          const purgedLedger = await purgeSepayLedger(env.DB);
          const purgedUnverified = await purgeUnverifiedUsers(env.DB);
          console.log('[cron] purged sepay ledger:', JSON.stringify(purgedLedger), 'unverified users:', JSON.stringify(purgedUnverified));
          console.log(
            `[ingest] auth cleanup: sessions=${purged.sessions} tokens=${purged.tokens} rate_limits=${purged.rateLimits}`,
          );
        } catch (error) {
          console.error('[ingest] auth cleanup failed:', error);
        }
        // ADR-308: chốt + hoàn credit cho job sinh AI đã chết (client tải lại
        // trang giữa chừng rồi không quay lại) — an toàn vì idempotent, ai đã
        // được hoàn rồi sẽ không hoàn lần nữa (refunded_at).
        try {
          const reclaimed = await abandonDeadJobs(env.DB);
          if (reclaimed > 0) console.log(`[cron] llm_jobs chết đã chốt + hoàn credit: ${reclaimed}`);
        } catch (error) {
          console.error('[ingest] llm_jobs cleanup failed:', error);
        }
      })()
    );
  },
};
