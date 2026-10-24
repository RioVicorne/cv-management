const WINDOW_MINUTES = 15;
// modifier datetime() truyền qua BIND param (không interpolate chuỗi SQL — convention
// của cleanup.ts; SQLite chấp nhận modifier dạng ?)
const WINDOW_MODIFIER = `+${WINDOW_MINUTES} minutes`;

/** Upsert bucket (+1 attempt, reset nếu hết cửa sổ) — trả về attempts hiện tại sau lần chạm này. */
async function upsertBucket(db: D1Database, bucket: string): Promise<number> {
  const result = await db
    .prepare(
      `INSERT INTO auth_rate_limits (bucket, attempts, reset_at)
       VALUES (?, 1, datetime('now', ?))
       ON CONFLICT(bucket) DO UPDATE SET
         attempts = CASE WHEN auth_rate_limits.reset_at <= datetime('now') THEN 1 ELSE auth_rate_limits.attempts + 1 END,
         reset_at = CASE WHEN auth_rate_limits.reset_at <= datetime('now')
           THEN datetime('now', ?) ELSE auth_rate_limits.reset_at END
       RETURNING attempts`
    )
    .bind(bucket, WINDOW_MODIFIER, WINDOW_MODIFIER)
    .first<{ attempts: number }>();
  return result?.attempts ?? 0;
}

async function allowBucket(db: D1Database, bucket: string, limit: number): Promise<boolean> {
  // Dọn rác rate-limit hết hạn là việc của cron purgeExpiredAuthData (FDD 2.6) —
  // trước đây hàm này còn chạy DELETE mỗi auth request, thừa một write/request.
  return (await upsertBucket(db, bucket)) <= limit;
}

export async function allowAuthAttempt(db: D1Database, action: string, request: Request, limit: number): Promise<boolean> {
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
  return allowBucket(db, `${action}:${ip}`, limit);
}

/**
 * Rate limit theo user id cho endpoint tốn LLM (ADR-054): mỗi lần gọi là một call
 * provider (tailor premium / extract bulk) — giới hạn theo user, không theo IP,
 * để một tài khoản không đốt quota của cả hệ thống bằng click lặp.
 */
export async function allowUserAction(db: D1Database, action: string, userId: string, limit: number): Promise<boolean> {
  return allowBucket(db, `${action}:u:${userId}`, limit);
}

/**
 * Khóa theo email sau N lần sai liên tiếp (ADR-058) — chặn brute-force 1 tài khoản
 * từ nhiều IP (bucket IP chỉ chặn 1 IP). Chỉ đếm THẤT BẠI; đăng nhập đúng sẽ clear
 * (clearAuthBucket) để người thật gõ nhầm không tự khóa mình vĩnh viễn.
 * Tradeoff chấp nhận: kẻ tấn công cố ý sai 5 lần có thể khóa email nạn nhân 15 phút.
 */
export async function isAuthBlocked(db: D1Database, bucket: string, limit: number): Promise<boolean> {
  const row = await db
    .prepare("SELECT attempts FROM auth_rate_limits WHERE bucket = ? AND reset_at > datetime('now')")
    .bind(bucket)
    .first<{ attempts: number }>();
  return (row?.attempts ?? 0) >= limit;
}

export async function recordAuthFailure(db: D1Database, bucket: string): Promise<void> {
  await upsertBucket(db, bucket);
}

export async function clearAuthBucket(db: D1Database, bucket: string): Promise<void> {
  await db.prepare('DELETE FROM auth_rate_limits WHERE bucket = ?').bind(bucket).run();
}
