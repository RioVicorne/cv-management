// Passkey (WebAuthn) service — ADR-059. Chia 2 phần:
// - Challenge một lần (passkey_challenges, TTL 5 phút): 'register' gắn user đang đăng nhập,
//   'auth' usernameless (user_id NULL) vì đăng nhập không cần gõ email; 'stepup' gắn user
//   session — xác thực presence khi sinh token MCP (ADR-097).
// - Credential CRUD (passkey_credentials): public key COSE base64url + counter chống replay.
// RP (rpID/origin) suy từ request URL — localhost:4321, staging, production tự đúng,
// không cần cấu hình thêm (origin có port, rpID chỉ hostname — chuẩn WebAuthn).
// Thư viện @simplewebauthn/server v14 chỉ dùng WebCrypto → chạy được trên Workers.

import { toBase64Url, fromBase64Url } from './codec';
import { effectiveOrigin } from '@/lib/api';

const CHALLENGE_TTL_MODIFIER = '+5 minutes';

// 'admin-register' | 'admin-auth' (ADR-306): purpose của console /admin — challenge
// user_id NULL, chỉ được tiêu thụ bởi đúng flow admin (admin-passkey.ts), không đụng user.
export type PasskeyChallengePurpose = 'register' | 'auth' | 'stepup' | 'admin-register' | 'admin-auth';

export function passkeyRp(request: Request, url: URL): { rpID: string; origin: string } {
  // origin qua effectiveOrigin (ADR-123): sau reverse proxy tunnel (cloudflared)
  // app thấy http:// trong khi browser thực hiện ceremony ở https:// — expectedOrigin
  // phải khớp phía browser. rpID là hostname nên không phụ thuộc scheme.
  return { rpID: url.hostname, origin: effectiveOrigin(request, url) };
}

/** Bytes challenge cho generate{Registration,Authentication}Options: @simplewebauthn
 *  v14 nhận challenge KIỂU STRING sẽ coi đó là văn bản UTF-8 rồi base64url THÊM một
 *  lần (encode kép) — browser echo bản kép, không tra ra trong passkey_challenges
 *  → "Custom challenge verifier returned false" mọi lượt. Truyền Uint8Array thì lib
 *  encode đúng một lần, trùng đúng chuỗi đã lưu DB. */
export function passkeyChallengeInput(challenge: string): Uint8Array<ArrayBuffer> {
  return fromBase64Url(challenge) as Uint8Array<ArrayBuffer>;
}

export async function createPasskeyChallenge(
  db: D1Database,
  purpose: PasskeyChallengePurpose,
  userId: string | null
): Promise<string> {
  const challenge = toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
  // modifier truyền qua BIND param — cùng convention rate-limit.ts (SQLite chấp nhận ?)
  await db
    .prepare(
      `INSERT INTO passkey_challenges (challenge, purpose, user_id, expires_at)
       VALUES (?, ?, ?, datetime('now', ?))`
    )
    .bind(challenge, purpose, userId, CHALLENGE_TTL_MODIFIER)
    .run();
  return challenge;
}

/**
 * Đổi challenge lấy user_id — challenge phải đúng purpose, còn hạn và CHỦ dùng được
 * một lần (DELETE ... RETURNING). Trả về null nếu challenge không tồn tại/hết hạn/
 * đã dùng. user_id NULL với 'auth' (usernameless) — route tự tra credential.
 */
export async function consumePasskeyChallenge(
  db: D1Database,
  challenge: string,
  purpose: PasskeyChallengePurpose
): Promise<string | null | undefined> {
  const row = await db
    .prepare(
      `DELETE FROM passkey_challenges
       WHERE challenge = ? AND purpose = ? AND expires_at > datetime('now')
       RETURNING user_id`
    )
    .bind(challenge, purpose)
    .first<{ user_id: string | null }>();
  return row?.user_id;
}

/** User có passkey nào đang hoạt động không — quyết định bước step-up có bắt buộc (ADR-097). */
export async function userHasPasskey(db: D1Database, userId: string): Promise<boolean> {
  const row = await db
    .prepare('SELECT COUNT(*) AS n FROM passkey_credentials WHERE user_id = ?')
    .bind(userId)
    .first<{ n: number }>();
  return (row?.n ?? 0) > 0;
}

export interface PasskeyListItem {
  id: string;
  name: string | null;
  createdAt: string;
  lastUsedAt: string | null;
}

export async function listPasskeys(db: D1Database, userId: string): Promise<PasskeyListItem[]> {
  const { results } = await db
    .prepare(
      'SELECT id, name, created_at AS createdAt, last_used_at AS lastUsedAt FROM passkey_credentials WHERE user_id = ? ORDER BY created_at DESC'
    )
    .bind(userId)
    .all<PasskeyListItem>();
  return results;
}

/** Danh sách credential ID đã đăng ký — làm excludeCredentials để không đăng ký trùng 1 authenticator. */
export async function listPasskeyCredentialIds(
  db: D1Database,
  userId: string
): Promise<{ id: string; transports?: string[] }[]> {
  const { results } = await db
    .prepare('SELECT id, transports FROM passkey_credentials WHERE user_id = ?')
    .bind(userId)
    .all<{ id: string; transports: string | null }>();
  return results.map((row) => ({
    id: row.id,
    ...(row.transports ? { transports: JSON.parse(row.transports) as string[] } : {}),
  }));
}

export interface StoredPasskeyCredential {
  userId: string;
  // Uint8Array<ArrayBuffer> — workers-types đòi buffer thật cho WebCrypto (password.ts cùng pattern)
  publicKey: Uint8Array<ArrayBuffer>;
  counter: number;
  transports?: string[];
}

export async function getPasskeyCredential(db: D1Database, id: string): Promise<StoredPasskeyCredential | null> {
  const row = await db
    .prepare('SELECT user_id, public_key, counter, transports FROM passkey_credentials WHERE id = ?')
    .bind(id)
    .first<{ user_id: string; public_key: string; counter: number; transports: string | null }>();
  if (!row) return null;
  return {
    userId: row.user_id,
    publicKey: fromBase64Url(row.public_key) as Uint8Array<ArrayBuffer>,
    counter: row.counter,
    ...(row.transports ? { transports: JSON.parse(row.transports) as string[] } : {}),
  };
}

export interface NewPasskeyCredential {
  userId: string;
  credentialId: string;
  publicKey: Uint8Array;
  counter: number;
  transports?: string[];
  deviceType: string;
  backedUp: boolean;
  name: string | null;
}

export async function savePasskeyCredential(db: D1Database, credential: NewPasskeyCredential): Promise<void> {
  await db
    .prepare(
      `INSERT INTO passkey_credentials (id, user_id, public_key, counter, transports, device_type, backed_up, name)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      credential.credentialId,
      credential.userId,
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
export async function touchPasskey(db: D1Database, credentialId: string, counter: number): Promise<void> {
  await db
    .prepare("UPDATE passkey_credentials SET counter = ?, last_used_at = datetime('now') WHERE id = ?")
    .bind(counter, credentialId)
    .run();
}

/** Xóa passkey — WHERE user_id bảo đảm chỉ chủ sở hữu xóa được của mình. */
export async function deletePasskey(db: D1Database, userId: string, credentialId: string): Promise<boolean> {
  const result = await db
    .prepare('DELETE FROM passkey_credentials WHERE id = ? AND user_id = ?')
    .bind(credentialId, userId)
    .run();
  return (result.meta.changes ?? 0) > 0;
}
