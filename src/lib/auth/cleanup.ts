// Dọn dữ liệu auth hết hạn — chạy trong cron ingest worker mỗi 6h.
// Trước đây không có chỗ nào purge: session/token hết hạn chỉ bị IGNORED khi
// lookup (expires_at trong WHERE) chứ không bao giờ bị xóa khỏi D1.

// Định dạng thời gian thực tế của từng cột (đối chiếu với lúc INSERT):
// - sessions.expires_at: 'YYYY-MM-DD HH:MM:SSZ' — ghi từ JS (toIso trong
//   session.ts), CÓ hậu tố Z. Điều kiện còn hạn trong getSessionUser là
//   `expires_at > datetime('now')` (so sánh chuỗi với 'YYYY-MM-DD HH:MM:SS'
//   không có Z), nên mốc cắt dưới đây cũng KHÔNG có Z để `expires_at <= mốc`
//   là phủ định chính xác của "còn hạn" — không xóa sớm hơn 1 giây nào.
// - auth_tokens.expires_at, auth_rate_limits.reset_at: ghi bằng
//   datetime('now', '+N minutes') trong SQL → 'YYYY-MM-DD HH:MM:SS' thuần.
// Mọi mốc được truyền qua tham số ? thay vì nhúng datetime('now') vào SQL
// để inject được thời gian trong test và format được cố tường minh tại một chỗ.

function sqliteNow(date = new Date()): string {
  return date.toISOString().replace('T', ' ').replace(/\.\d+Z$/, '');
}

export interface PurgedAuthData {
  sessions: number;
  tokens: number;
  rateLimits: number;
  passkeyChallenges: number;
  adminOtpTokens: number;
}

export async function purgeExpiredAuthData(
  db: D1Database,
  now: Date = new Date()
): Promise<PurgedAuthData> {
  const cutoff = sqliteNow(now);
  const [sessions, tokens, rateLimits, passkeyChallenges, adminOtpTokens] = await Promise.all([
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(cutoff).run(),
    db
      .prepare('DELETE FROM auth_tokens WHERE used_at IS NOT NULL OR expires_at <= ?')
      .bind(cutoff)
      .run(),
    db.prepare('DELETE FROM auth_rate_limits WHERE reset_at <= ?').bind(cutoff).run(),
    // Passkey challenge còn lại là challenge đã sinh nhưng user không hoàn tất ceremony
    // (ADR-059) — challenge dùng rồi bị DELETE ngay tại consume nên ở đây chỉ dọn rác TTL 5 phút.
    db.prepare('DELETE FROM passkey_challenges WHERE expires_at <= ?').bind(cutoff).run(),
    // ADR-300: mã OTP quản trị (bảng riêng, không FK users) — dọn như auth_tokens
    db
      .prepare('DELETE FROM admin_otp_tokens WHERE used_at IS NOT NULL OR expires_at <= ?')
      .bind(cutoff)
      .run(),
  ]);
  return {
    sessions: sessions.meta.changes ?? 0,
    tokens: tokens.meta.changes ?? 0,
    rateLimits: rateLimits.meta.changes ?? 0,
    passkeyChallenges: passkeyChallenges.meta.changes ?? 0,
    adminOtpTokens: adminOtpTokens.meta.changes ?? 0,
  };
}

// ---------------------------------------------------------------------------
// ADR-215 (audit run-2 F10/F16): retention sổ ngân hàng + tài khoản never-verified

export interface PurgedSepayLedger {
  unmatchedTxns: number;
}

/**
 * F10: sổ sepay_transactions lưu MỌI biến động số dư của tài khoản nhận (ADR-199)
 * kể cả giao dịch không liên quan app — dữ liệu cá nhân của người chuyển chưa
 * từng dùng dịch vụ. /privacy v1.3 hứa: khớp đơn giữ cho kế toán; KHÔNG khớp
 * đơn nào (matched_order_id NULL) quá 90 ngày → xóa.
 */
export async function purgeSepayLedger(db: D1Database, now: Date = new Date(), retentionDays = 90): Promise<PurgedSepayLedger> {
  const cutoff = new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000).toISOString().replace('T', ' ').replace(/\.\d+Z$/, '');
  const res = await db
    .prepare("DELETE FROM sepay_transactions WHERE matched_order_id IS NULL AND received_at <= ?")
    .bind(cutoff)
    .run();
  return { unmatchedTxns: res.meta.changes ?? 0 };
}

export interface PurgedUnverifiedUsers {
  users: number;
}

/**
 * F16: /register công khai tạo users + user_emails + auth_identities (unverified)
 * cho địa chỉ bất kỳ; trước đây không bao giờ bị dọn → D1 tích rác + PII của
 * người chưa từng đồng ý. Tài khoản onboarded=0, chưa verify email, quá 7 ngày
 * → xóa (FK cascade dọn user_emails/auth_identities/sessions theo migrations).
 */
export async function purgeUnverifiedUsers(db: D1Database, now: Date = new Date(), retentionDays = 7): Promise<PurgedUnverifiedUsers> {
  const cutoff = new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000).toISOString().replace('T', ' ').replace(/\.\d+Z$/, '');
  const res = await db
    .prepare(
      `DELETE FROM users
       WHERE onboarded = 0
         AND created_at <= ?
         AND NOT EXISTS (SELECT 1 FROM user_emails WHERE user_id = users.id AND verified_at IS NOT NULL)`
    )
    .bind(cutoff)
    .run();
  return { users: res.meta.changes ?? 0 };
}
