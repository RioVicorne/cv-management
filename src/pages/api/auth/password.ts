import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin } from '@/lib/api';
import { deleteOtherSessionsStmt, requireUser, revokeProgrammaticTokensStmts, SESSION_COOKIE } from '@/lib/auth/session';
import { hashPassword, verifyPassword } from '@/lib/auth/password';
import { allowAuthAttempt } from '@/lib/auth/rate-limit';

// Đổi mật khẩu cho tài khoản email đã đăng nhập (ADR-034). Tài khoản OAuth-only
// không có password_hash → 400, không hỗ trợ "đặt mật khẩu" cho OAuth.
export const POST: APIRoute = async ({ cookies, locals, request, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) {
    return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  }
  if (!request.headers.get('content-type')?.includes('application/json')) {
    return apiError(415, 'unsupported_media_type', 'Yêu cầu không hợp lệ.');
  }
  let payload: { currentPassword?: unknown; newPassword?: unknown };
  try {
    const raw = await request.text();
    if (raw.length > 10_000) return apiError(413, 'payload_too_large', 'Yêu cầu quá lớn.');
    payload = JSON.parse(raw) as { currentPassword?: unknown; newPassword?: unknown };
  } catch {
    return apiError(400, 'invalid_json', 'Dữ liệu không hợp lệ.');
  }

  const current = typeof payload.currentPassword === 'string' && payload.currentPassword.length <= 128
    ? payload.currentPassword : '';
  const next = typeof payload.newPassword === 'string' && payload.newPassword.length >= 8 && payload.newPassword.length <= 128
    ? payload.newPassword : '';
  if (!current || !next) {
    return apiError(400, 'invalid_password', 'Nhập mật khẩu hiện tại và mật khẩu mới từ 8 đến 128 ký tự.');
  }
  // So sánh sớm trước khi chạm PBKDF2 (600k vòng) — trùng nhau thì trả 400 ngay.
  if (current === next) {
    return apiError(400, 'same_password', 'Mật khẩu mới phải khác mật khẩu hiện tại.');
  }

  const env = getEnv(locals);
  if (!(await allowAuthAttempt(env.DB, 'password', request, 10))) {
    return apiError(429, 'rate_limited', 'Bạn thử quá nhiều lần. Vui lòng đợi 15 phút rồi thử lại.');
  }

  try {
    const row = await env.DB.prepare('SELECT password_hash FROM users WHERE id = ?').bind(user.id)
      .first<{ password_hash: string | null }>();
    // Kiểm tra trước verifyPassword để không đốt CPU derive cho tài khoản không có mật khẩu.
    if (!row?.password_hash) {
      return apiError(400, 'oauth_account', 'Tài khoản này đăng nhập bằng Google/GitHub, không dùng mật khẩu.');
    }
    if (!(await verifyPassword(current, row.password_hash))) {
      return apiError(401, 'wrong_password', 'Mật khẩu hiện tại chưa đúng.');
    }

    const passwordHash = await hashPassword(next);
    // Giữ session hiện tại (raw id từ cookie, helper tự hash — ADR-036; locals.user
    // không chứa sessionId), thu hồi mọi session khác: thiết bị khác phải đăng nhập lại.
    // F04 (ADR-209): thu hồi cả MCP PAT + OAuth refresh chain — mật khẩu mới phải
    // giết mọi credential đã lộ, không chỉ session trình duyệt.
    await env.DB.batch([
      env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(passwordHash, user.id),
      await deleteOtherSessionsStmt(env.DB, user.id, cookies.get(SESSION_COOKIE)?.value),
      ...revokeProgrammaticTokensStmts(env.DB, user.id),
    ]);
    return Response.json({ message: 'Đã đổi mật khẩu. Các phiên đăng nhập khác đã bị đăng xuất.' });
  } catch (error) {
    console.error('[auth] password change failed:', error);
    return apiError(503, 'internal', 'Không thể hoàn tất yêu cầu lúc này. Vui lòng thử lại sau.');
  }
};
