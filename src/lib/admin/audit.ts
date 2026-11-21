// Audit log thao tác quản trị (ADR-153, migration 0018): mọi dòng ghi từ BACKEND
// trong API admin — UI chỉ đọc. Actor là username quản trị (ADR-046: admin không
// phải user row). KHÔNG ghi secret/token/nội dung ví — chỉ action + result +
// reason (cắt 280 ký tự) + meta JSON đã làm sạch.

export type AdminAuditAction = 'user_lock' | 'user_unlock' | 'user_revoke_sessions' | 'admin_login' | 'order_confirm' | 'order_refund' | 'job_repair' | 'admin_passkey_enroll' | 'admin_passkey_remove';
export type AdminAuditResult = 'ok' | 'error';

export const ADMIN_AUDIT_ACTIONS: readonly AdminAuditAction[] = [
  'user_lock',
  'user_unlock',
  'user_revoke_sessions',
  'admin_login',
  'order_confirm',
  'order_refund',
  'job_repair',
  'admin_passkey_enroll',
  'admin_passkey_remove',
] as const;

export const ADMIN_AUDIT_ACTION_LABELS: Record<AdminAuditAction, string> = {
  user_lock: 'Khóa tài khoản',
  user_unlock: 'Mở khóa tài khoản',
  user_revoke_sessions: 'Thu hồi phiên đăng nhập',
  admin_login: 'Đăng nhập quản trị',
  order_confirm: 'Duyệt đơn thanh toán',
  order_refund: 'Hoàn tiền đơn thanh toán',
  job_repair: 'Sửa text job RemoteOK',
  admin_passkey_enroll: 'Thêm passkey quản trị',
  admin_passkey_remove: 'Xóa passkey quản trị',
};

export const REASON_MAX_LENGTH = 280;

export interface AdminAuditEntry {
  actor: string;
  action: AdminAuditAction;
  targetUserId?: string | null;
  result: AdminAuditResult;
  reason?: string | null;
  meta?: Record<string, unknown> | null;
}

export interface AdminAuditRow {
  id: string;
  actor: string;
  action: AdminAuditAction;
  target_user_id: string | null;
  result: AdminAuditResult;
  reason: string | null;
  meta_json: string | null;
  created_at: string;
}

/** Ghi 1 dòng audit — best-effort: lỗi ghi audit KHÔNG làm hỏng thao tác chính. */
export async function writeAdminAudit(db: D1Database, entry: AdminAuditEntry): Promise<void> {
  const reason = entry.reason?.toString().trim().slice(0, REASON_MAX_LENGTH) || null;
  const metaJson = entry.meta && Object.keys(entry.meta).length > 0 ? JSON.stringify(entry.meta) : null;
  await db
    .prepare(
      `INSERT INTO admin_audit_logs (id, actor, action, target_user_id, result, reason, meta_json)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      crypto.randomUUID(),
      entry.actor.slice(0, 120),
      entry.action,
      entry.targetUserId ?? null,
      entry.result,
      reason,
      metaJson
    )
    .run();
}

export interface AdminAuditFilter {
  action?: AdminAuditAction;
  actor?: string;
  result?: AdminAuditResult;
  targetUserId?: string;
}

export interface AdminAuditPage {
  rows: AdminAuditRow[];
  total: number;
}

/** Đọc audit log có filter + phân trang (trang bắt đầu từ 1). */
export async function listAdminAudit(
  db: D1Database,
  filter: AdminAuditFilter,
  page: number,
  pageSize = 25
): Promise<AdminAuditPage> {
  const where: string[] = [];
  const binds: (string | number)[] = [];
  if (filter.action) {
    where.push('action = ?');
    binds.push(filter.action);
  }
  if (filter.actor) {
    where.push('actor = ?');
    binds.push(filter.actor);
  }
  if (filter.result) {
    where.push('result = ?');
    binds.push(filter.result);
  }
  if (filter.targetUserId) {
    where.push('target_user_id = ?');
    binds.push(filter.targetUserId);
  }
  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const safePage = Math.max(1, Math.floor(page));

  const totalRow = await db
    .prepare(`SELECT COUNT(*) AS n FROM admin_audit_logs ${whereSql}`)
    .bind(...binds)
    .first<{ n: number }>();
  const { results } = await db
    .prepare(`SELECT id, actor, action, target_user_id, result, reason, meta_json, created_at
              FROM admin_audit_logs ${whereSql}
              ORDER BY created_at DESC, id DESC
              LIMIT ? OFFSET ?`)
    .bind(...binds, pageSize, (safePage - 1) * pageSize)
    .all<AdminAuditRow>();
  return { rows: results ?? [], total: totalRow?.n ?? 0 };
}
