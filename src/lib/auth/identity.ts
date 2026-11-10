export type OAuthProvider = 'google' | 'github';

export interface OAuthIdentity {
  provider: OAuthProvider;
  subject: string;
  email: string;
  name: string | null;
  avatarUrl: string | null;
  /** JSON metadata công khai của provider để prefill onboarding (ADR-040); Google không có. */
  profileJson?: string | null;
}

export async function resolveOAuthUser(
  db: D1Database,
  identity: OAuthIdentity
): Promise<{ id: string; onboarded: number } | null> {
  const email = identity.email.trim().toLowerCase();
  const existing = await db
    .prepare(
      `SELECT u.id, u.onboarded, u.email
       FROM auth_identities i JOIN users u ON u.id = i.user_id
       WHERE i.provider = ? AND i.subject = ?`
    )
    .bind(identity.provider, identity.subject)
    .first<{ id: string; onboarded: number; email: string }>();

  if (existing) {
    await db.batch([
      db.prepare('UPDATE users SET name = COALESCE(?, name), avatar_url = COALESCE(?, avatar_url) WHERE id = ?')
        .bind(identity.name, identity.avatarUrl, existing.id),
      db.prepare(`UPDATE user_emails SET verified_at = datetime('now') WHERE email = ? AND user_id = ?`)
        .bind(email, existing.id),
      db.prepare('UPDATE auth_identities SET profile_json = COALESCE(?, profile_json) WHERE provider = ? AND subject = ?')
        .bind(identity.profileJson ?? null, identity.provider, identity.subject),
    ]);
    return existing;
  }

  // A verified provider email safely links to a password account or another OAuth account.
  // F02 (audit run-2): email CHƯA verified thuộc tài khoản do ai đó đăng ký trước qua
  // /register (chưa chứng minh sở hữu hộp thư) — kẻ đó có thể là người khác (pre-hijack).
  // Provider đã xác minh email nên link vẫn đúng chủ; nhưng password của tài khoản đó
  // không thể tin (đặt khi email chưa verify) → vô hiệu hóa, chủ thật muốn dùng mật khẩu
  // thì đặt lại qua OTP. Email ĐÃ verify (chủ thật từng qua OTP) → giữ nguyên password.
  const emailOwner = await db
    .prepare('SELECT user_id, verified_at FROM user_emails WHERE email = ? COLLATE NOCASE')
    .bind(email)
    .first<{ user_id: string; verified_at: string | null }>();
  if (emailOwner) {
    await db.batch([
      db.prepare('INSERT INTO auth_identities (provider, subject, user_id, profile_json) VALUES (?, ?, ?, ?)')
        .bind(identity.provider, identity.subject, emailOwner.user_id, identity.profileJson ?? null),
      db.prepare('UPDATE user_emails SET verified_at = datetime(\'now\') WHERE user_id = ?')
        .bind(emailOwner.user_id),
      db.prepare('UPDATE users SET name = COALESCE(name, ?), avatar_url = COALESCE(avatar_url, ?) WHERE id = ?')
        .bind(identity.name, identity.avatarUrl, emailOwner.user_id),
      ...(emailOwner.verified_at
        ? []
        : [
            db.prepare(
              'UPDATE users SET password_hash = NULL WHERE id = ?'
            ).bind(emailOwner.user_id),
          ]),
    ]);
    const linked = await db.prepare('SELECT id, onboarded FROM users WHERE id = ?').bind(emailOwner.user_id)
      .first<{ id: string; onboarded: number }>();
    return linked;
  }

  // Do not claim a legacy account just because its unverified email matches.
  const legacy = await db.prepare('SELECT id FROM users WHERE lower(email) = ? LIMIT 1').bind(email).first();
  if (legacy) return null;

  const id = crypto.randomUUID();
  await db.batch([
    db.prepare(
      `INSERT INTO users (id, primary_auth_key, email, name, avatar_url, onboarded)
       VALUES (?, ?, ?, ?, ?, 0)`
    ).bind(id, `${identity.provider}:${identity.subject}`, email, identity.name, identity.avatarUrl),
    db.prepare('INSERT INTO auth_identities (provider, subject, user_id, profile_json) VALUES (?, ?, ?, ?)')
      .bind(identity.provider, identity.subject, id, identity.profileJson ?? null),
    db.prepare("INSERT INTO user_emails (email, user_id, verified_at) VALUES (?, ?, datetime('now'))")
      .bind(email, id),
  ]);
  return { id, onboarded: 0 };
}
