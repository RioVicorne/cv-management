import { describe, expect, it } from 'vitest';
import { purgeExpiredAuthData } from '@/lib/auth/cleanup';
import { createAuthDb } from '@/testing/d1';
import { purgeSepayLedger, purgeUnverifiedUsers } from './cleanup';

const NOW = new Date('2026-01-01T12:00:00Z');
// cutoff mà purgeExpiredAuthData sẽ dùng: '2026-01-01 12:00:00' (không Z)

describe('purgeExpiredAuthData (cron dọn dữ liệu auth hết hạn)', () => {
  it('xóa đúng các dòng hết hạn, giữ lại dòng còn hạn', async () => {
    const db = createAuthDb();
    // seed user trước — sessions/auth_tokens đều FK tới users
    await db.prepare("INSERT INTO users (id, primary_auth_key, email, onboarded) VALUES ('u1', 'google:s1', 'u1@example.com', 1)").run();
    await db.batch([
      // sessions: expires_at lưu 'YYYY-MM-DD HH:MM:SSZ' (có Z, từ toIso trong session.ts)
      db.prepare("INSERT INTO sessions (id, user_id, expires_at) VALUES ('s-old', 'u1', '2000-01-01 00:00:00Z')").bind(),
      db.prepare("INSERT INTO sessions (id, user_id, expires_at) VALUES ('s-past', 'u1', '2026-01-01 11:59:59Z')").bind(),
      // đúng giây hết hạn: '…Z' > '…' (không Z) → vẫn còn hạn, KHÔNG được xóa sớm
      db.prepare("INSERT INTO sessions (id, user_id, expires_at) VALUES ('s-exact', 'u1', '2026-01-01 12:00:00Z')").bind(),
      db.prepare("INSERT INTO sessions (id, user_id, expires_at) VALUES ('s-live', 'u1', '2999-01-01 00:00:00Z')").bind(),
      // auth_tokens: expires_at lưu bằng datetime('now', …) → format SQL không Z
      db.prepare("INSERT INTO auth_tokens (token_hash, user_id, purpose, expires_at, used_at) VALUES ('t-used', 'u1', 'verify_email', '2999-01-01', '2025-12-01 00:00:00Z')").bind(),
      db.prepare("INSERT INTO auth_tokens (token_hash, user_id, purpose, expires_at) VALUES ('t-expired', 'u1', 'reset_password', '2026-01-01 11:00:00')").bind(),
      db.prepare("INSERT INTO auth_tokens (token_hash, user_id, purpose, expires_at) VALUES ('t-live', 'u1', 'verify_email', '2999-01-01')").bind(),
      // auth_rate_limits
      db.prepare("INSERT INTO auth_rate_limits (bucket, attempts, reset_at) VALUES ('login:1.1.1.1', 5, '2026-01-01 11:00:00')").bind(),
      db.prepare("INSERT INTO auth_rate_limits (bucket, attempts, reset_at) VALUES ('login:2.2.2.2', 1, '2026-01-01 12:01:00')").bind(),
      // passkey_challenges: challenge hết hạn bị dọn, challenge còn hạn giữ lại (ADR-059)
      db.prepare("INSERT INTO passkey_challenges (challenge, purpose, user_id, expires_at) VALUES ('pk-old', 'auth', NULL, '2026-01-01 11:00:00')").bind(),
      db.prepare("INSERT INTO passkey_challenges (challenge, purpose, user_id, expires_at) VALUES ('pk-live', 'register', 'u1', '2999-01-01')").bind(),
      // admin_otp_tokens (ADR-300): mã đã dùng/hết hạn bị dọn, mã còn hạn giữ lại
      db.prepare("INSERT INTO admin_otp_tokens (token_hash, expires_at, used_at) VALUES ('a-used', '2999-01-01', '2025-12-01 00:00:00Z')").bind(),
      db.prepare("INSERT INTO admin_otp_tokens (token_hash, expires_at) VALUES ('a-expired', '2026-01-01 11:00:00')").bind(),
      db.prepare("INSERT INTO admin_otp_tokens (token_hash, expires_at) VALUES ('a-live', '2999-01-01')").bind(),
    ]);

    const purged = await purgeExpiredAuthData(db, NOW);
    expect(purged).toEqual({ sessions: 2, tokens: 2, rateLimits: 1, passkeyChallenges: 1, adminOtpTokens: 2 });

    const sessionIds = (await db.prepare('SELECT id FROM sessions ORDER BY id').all<{ id: string }>()).results.map((r) => r.id);
    expect(sessionIds).toEqual(['s-exact', 's-live']);
    const tokenHashes = (await db.prepare('SELECT token_hash FROM auth_tokens').all<{ token_hash: string }>()).results.map((r) => r.token_hash);
    expect(tokenHashes).toEqual(['t-live']);
    const buckets = (await db.prepare('SELECT bucket FROM auth_rate_limits').all<{ bucket: string }>()).results.map((r) => r.bucket);
    expect(buckets).toEqual(['login:2.2.2.2']);
    const challenges = (await db.prepare('SELECT challenge FROM passkey_challenges').all<{ challenge: string }>()).results.map((r) => r.challenge);
    expect(challenges).toEqual(['pk-live']);
    const adminOtp = (await db.prepare('SELECT token_hash FROM admin_otp_tokens').all<{ token_hash: string }>()).results.map((r) => r.token_hash);
    expect(adminOtp).toEqual(['a-live']);
  });

  it('DB rỗng → trả về 0, không ném lỗi', async () => {
    const db = createAuthDb();
    expect(await purgeExpiredAuthData(db, NOW)).toEqual({ sessions: 0, tokens: 0, rateLimits: 0, passkeyChallenges: 0, adminOtpTokens: 0 });
  });
});

// ADR-215 (audit run-2 F10/F16) — retention sổ ngân hàng + tài khoản never-verified
describe('purgeSepayLedger (F10)', () => {
  it('xóa giao dịch KHÔNG khớp đơn quá 90 ngày; giữ giao dịch khớp đơn + giao dịch mới', async () => {
    const db = createAuthDb();
    await db.prepare("INSERT INTO users (id, primary_auth_key, email, onboarded) VALUES ('u1', 'google:s1', 'u1@example.com', 1)").run();
    await db.prepare("INSERT INTO sepay_transactions (txn_id, account_number, transfer_type, amount_vnd, payload_json, received_at) VALUES ('old-unmatched', '8886', 'in', 1000, '{}', datetime('now', '-100 days'))").run();
    await db.prepare("INSERT INTO sepay_transactions (txn_id, account_number, transfer_type, amount_vnd, payload_json, received_at, matched_order_id) VALUES ('old-matched', '8886', 'in', 2000, '{}', datetime('now', '-100 days'), 'ord-1')").run();
    await db.prepare("INSERT INTO sepay_transactions (txn_id, account_number, transfer_type, amount_vnd, payload_json, received_at) VALUES ('new-unmatched', '8886', 'in', 3000, '{}', datetime('now', '-10 days'))").run();

    const purged = await purgeSepayLedger(db);
    expect(purged.unmatchedTxns).toBe(1);
    const left = (await db.prepare('SELECT txn_id FROM sepay_transactions ORDER BY txn_id').all<{ txn_id: string }>()).results.map((r) => r.txn_id);
    expect(left).toEqual(['new-unmatched', 'old-matched']);
  });
});

describe('purgeUnverifiedUsers (F16)', () => {
  it('xóa tài khoản >7 ngày chưa verify & chưa onboard; giữ tài khoản đã verify / mới / đã onboard', async () => {
    const db = createAuthDb();
    // old-unverified: đúng điều kiện xóa
    await db.prepare("INSERT INTO users (id, primary_auth_key, email, onboarded) VALUES ('old-uv', 'email:a@x', 'a@x', 0)").run();
    await db.prepare("INSERT INTO user_emails (email, user_id) VALUES ('a@x', 'old-uv')").run();
    await db.prepare("UPDATE users SET created_at = datetime('now', '-10 days') WHERE id = 'old-uv'").run();
    // old-verified: đã verify → giữ
    await db.prepare("INSERT INTO users (id, primary_auth_key, email, onboarded) VALUES ('old-v', 'email:b@x', 'b@x', 0)").run();
    await db.prepare("INSERT INTO user_emails (email, user_id, verified_at) VALUES ('b@x', 'old-v', datetime('now'))").run();
    await db.prepare("UPDATE users SET created_at = datetime('now', '-10 days') WHERE id = 'old-v'").run();
    // new-unverified: mới → giữ
    await db.prepare("INSERT INTO users (id, primary_auth_key, email, onboarded) VALUES ('new-uv', 'email:c@x', 'c@x', 0)").run();
    await db.prepare("INSERT INTO user_emails (email, user_id) VALUES ('c@x', 'new-uv')").run();

    const purged = await purgeUnverifiedUsers(db);
    expect(purged.users).toBe(1);
    const left = (await db.prepare('SELECT id FROM users ORDER BY id').all<{ id: string }>()).results.map((r) => r.id);
    expect(left).toEqual(['new-uv', 'old-v']);
    // FK cascade dọn user_emails của tài khoản bị xóa
    const emails = (await db.prepare('SELECT email FROM user_emails').all<{ email: string }>()).results.map((r) => r.email);
    expect(emails).toEqual(['b@x', 'c@x']);
  });
});
