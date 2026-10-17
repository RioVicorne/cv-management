// Ingest cron worker (FDD 2.6) — chạy độc lập với app chính,
// deploy bằng wrangler.ingest.jsonc. Logic sync dùng chung nằm ở src/ingest/ (Bước 4 — F2).

interface Env {
  DB: D1Database;
  ENVIRONMENT: string;
}

export default {
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      (async () => {
        console.log(`[ingest] cron fired — env=${env.ENVIRONMENT} (sync logic sẽ vào ở F2)`);
      })()
    );
  },
};
