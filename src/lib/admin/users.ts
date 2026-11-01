// Thao tác quản trị lên tài khoản user (ADR-153): khóa/mở khóa + thu hồi phiên.
// Service chỉ làm DB ops thuần — audit log ghi ở tầng API route (cùng chỗ xử lý
// ok/error) để mọi ngả vào đều được ghi. Enforcement khóa nằm ở auth:
// getSessionUser chỉ trả user active, createSession từ chối user locked (ADR-153).

export type UserStatus = 'active' | 'locked';

export async function getUserStatus(db: D1Database, userId: string): Promise<UserStatus | null> {
  const row = await db
    .prepare('SELECT status FROM users WHERE id = ?')
    .bind(userId)
    .first<{ status: UserStatus }>();
  return row?.status ?? null;
}

/** Khóa tài khoản — trả false nếu user không tồn tại hoặc đã locked từ trước. */
export async function lockUser(db: D1Database, userId: string): Promise<boolean> {
  const res = await db
    .prepare("UPDATE users SET status = 'locked', locked_at = datetime('now') WHERE id = ? AND status = 'active'")
    .bind(userId)
    .run();
  return (res.meta.changes ?? 0) > 0;
}

/** Mở khóa — trả false nếu user không tồn tại hoặc đang active. */
export async function unlockUser(db: D1Database, userId: string): Promise<boolean> {
  const res = await db
    .prepare("UPDATE users SET status = 'active', locked_at = NULL WHERE id = ? AND status = 'locked'")
    .bind(userId)
    .run();
  return (res.meta.changes ?? 0) > 0;
}

/** Xóa toàn bộ session của user — trả số phiên đã thu hồi. */
export async function revokeUserSessions(db: D1Database, userId: string): Promise<number> {
  const res = await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId).run();
  return res.meta.changes ?? 0;
}
