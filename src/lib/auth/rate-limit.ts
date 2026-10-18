const WINDOW_MINUTES = 15;

export async function allowAuthAttempt(db: D1Database, action: string, request: Request, limit: number): Promise<boolean> {
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
  const bucket = `${action}:${ip}`;
  const result = await db
    .prepare(
      `INSERT INTO auth_rate_limits (bucket, attempts, reset_at)
       VALUES (?, 1, datetime('now', '+${WINDOW_MINUTES} minutes'))
       ON CONFLICT(bucket) DO UPDATE SET
         attempts = CASE WHEN auth_rate_limits.reset_at <= datetime('now') THEN 1 ELSE auth_rate_limits.attempts + 1 END,
         reset_at = CASE WHEN auth_rate_limits.reset_at <= datetime('now')
           THEN datetime('now', '+${WINDOW_MINUTES} minutes') ELSE auth_rate_limits.reset_at END
       RETURNING attempts`
    )
    .bind(bucket)
    .first<{ attempts: number }>();
  await db.prepare("DELETE FROM auth_rate_limits WHERE reset_at < datetime('now', '-1 day')").run();
  return (result?.attempts ?? limit + 1) <= limit;
}
