// Passkey DÀNH RIÊNG cho console quản trị /admin (ADR-306) — mirror pattern
// passkey.ts của user nhưng thao tác trên bảng admin_passkeys (KHÔNG FK users):
// passkey user không bao giờ xác thực được admin và ngược lại (cách ly ADR-047/300).
// Challenge tái dùng passkey_challenges với purpose 'admin-register' / 'admin-auth'
// (user_id NULL) — cron purgeExpiredAuthData dọn sẵn.

import { toBase64Url, fromBase64Url } from './codec';
import { createPasskeyChallenge, consumePasskeyChallenge } from './passkey';

export type AdminPasskeyPurpose = 'admin-register' | 'admin-auth';

export function createAdminPasskeyChallenge(db: D1Database, purpose: AdminPasskeyPurpose): Promise<string> {
  return createPasskeyChallenge(db, purpose, null);
}

export function consumeAdminPasskeyChallenge(db: D1Database, challenge: string, purpose: AdminPasskeyPurpose): Promise<boolean> {
  // Trả true khi challenge tồn tại + đúng purpose admin + còn hạn (đã tiêu thụ 1 lần)
  return consumePasskeyChallenge(db, challenge, purpose).then((userId) => userId !== undefined);
}

/** Console có passkey nào chưa — quyết định có hiển thị nút passkey ở /admin/login. */
export async function adminHasPasskey(db: D1Database): Promise<boolean> {
  const row = await db.prepare('SELECT COUNT(*) AS n FROM admin_passkeys').first<{ n: number }>();
  return (row?.n ?? 0) > 0;
}

export interface AdminPasskeyListItem {
  id: string;
  name: string | null;
  createdAt: string;
  lastUsedAt: string | null;
}

export async function listAdminPasskeys(db: D1Database): Promise<AdminPasskeyListItem[]> {
  const { results } = await db
    .prepare(
      'SELECT id, name, created_at AS createdAt, last_used_at AS lastUsedAt FROM admin_passkeys ORDER BY created_at DESC'
    )
    .all<AdminPasskeyListItem>();
  return results;
}

/** Credential ID đã đăng ký — excludeCredentials khi thêm passkey mới (không trùng authenticator). */
export async function listAdminCredentialIds(db: D1Database): Promise<{ id: string; transports?: string[] }[]> {
  const { results } = await db
    .prepare('SELECT id, transports FROM admin_passkeys')
    .all<{ id: string; transports: string | null }>();
  return results.map((row) => ({
    id: row.id,
    ...(row.transports ? { transports: JSON.parse(row.transports) as string[] } : {}),
  }));
}

export interface StoredAdminCredential {
  publicKey: Uint8Array<ArrayBuffer>;
  counter: number;
  transports?: string[];
}

export async function getAdminCredential(db: D1Database, id: string): Promise<StoredAdminCredential | null> {
  const row = await db
    .prepare('SELECT public_key, counter, transports FROM admin_passkeys WHERE id = ?')
    .bind(id)
    .first<{ public_key: string; counter: number; transports: string | null }>();
  if (!row) return null;
  return {
    publicKey: fromBase64Url(row.public_key) as Uint8Array<ArrayBuffer>,
    counter: row.counter,
    ...(row.transports ? { transports: JSON.parse(row.transports) as string[] } : {}),
  };
}

export interface NewAdminCredential {
  credentialId: string;
  publicKey: Uint8Array;
  counter: number;
  transports?: string[];
  deviceType: string;
  backedUp: boolean;
  name: string | null;
}

export async function saveAdminCredential(db: D1Database, credential: NewAdminCredential): Promise<void> {
  await db
    .prepare(
      `INSERT INTO admin_passkeys (id, public_key, counter, transports, device_type, backed_up, name)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      credential.credentialId,
      toBase64Url(credential.publicKey),
      credential.counter,
      credential.transports ? JSON.stringify(credential.transports) : null,
      credential.deviceType,
      credential.backedUp ? 1 : 0,
      credential.name
    )
    .run();
}

/** Cập nhật counter + lần dùng cuối sau khi xác thực thành công (chống replay). */
export async function touchAdminPasskey(db: D1Database, credentialId: string, counter: number): Promise<void> {
  await db
    .prepare("UPDATE admin_passkeys SET counter = ?, last_used_at = datetime('now') WHERE id = ?")
    .bind(counter, credentialId)
    .run();
}

/** Xóa passkey admin — cho phép xóa passkey cuối (còn OTP email làm fallback ADR-300). */
export async function deleteAdminPasskey(db: D1Database, credentialId: string): Promise<boolean> {
  const result = await db.prepare('DELETE FROM admin_passkeys WHERE id = ?').bind(credentialId).run();
  return (result.meta.changes ?? 0) > 0;
}
