import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { requireUser, SESSION_COOKIE } from '@/lib/auth/session';
import { hashPassword, verifyPassword } from '@/lib/auth/password';
import { allowAuthAttempt } from '@/lib/auth/rate-limit';

// Đổi mật khẩu cho tài khoản email đã đăng nhập (ADR-034). Tài khoản OAuth-only
// không có password_hash → 400, không hỗ trợ "đặt mật khẩu" cho OAuth.
export const POST: APIRoute = async ({ cookies, locals, request, url }) => {
  const user = requireUser(locals);
  if (!user) return Response.json({ error: 'Chưa đăng nhập.' }, { status: 401 });
  if (request.headers.get('origin') !== url.origin) {
    return Response.json({ error: 'Yêu cầu không hợp lệ.' }, { status: 403 });
  }
  if (!request.headers.get('content-type')?.includes('application/json')) {
    return Response.json({ error: 'Yêu cầu không hợp lệ.' }, { status: 415 });
  }
  let payload: { currentPassword?: unknown; newPassword?: unknown };
  try {
    const raw = await request.text();
    if (raw.length > 10_000) return Response.json({ error: 'Yêu cầu quá lớn.' }, { status: 413 });
    payload = JSON.parse(raw) as { currentPassword?: unknown; newPassword?: unknown };
  } catch {
    return Response.json({ error: 'Dữ liệu không hợp lệ.' }, { status: 400 });
  }

  const current = typeof payload.currentPassword === 'string' && payload.currentPassword.length <= 128
    ? payload.currentPassword : '';
  const next = typeof payload.newPassword === 'string' && payload.newPassword.length >= 12 && payload.newPassword.length <= 128
    ? payload.newPassword : '';
  if (!current || !next) {
    return Response.json({ error: 'Nhập mật khẩu hiện tại và mật khẩu mới từ 12 đến 128 ký tự.' }, { status: 400 });
  }
  // So sánh sớm trước khi chạm PBKDF2 (600k vòng) — trùng nhau thì trả 400 ngay.
  if (current === next) {
    return Response.json({ error: 'Mật khẩu mới phải khác mật khẩu hiện tại.' }, { status: 400 });
  }

  const env = getEnv(locals);
  if (!(await allowAuthAttempt(env.DB, 'password', request, 10))) {
    return Response.json({ error: 'Bạn thử quá nhiều lần. Vui lòng đợi 15 phút rồi thử lại.' }, { status: 429 });
  }

  try {
    const row = await env.DB.prepare('SELECT password_hash FROM users WHERE id = ?').bind(user.id)
      .first<{ password_hash: string | null }>();
    // Kiểm tra trước verifyPassword để không đốt CPU derive cho tài khoản không có mật khẩu.
    if (!row?.password_hash) {
      return Response.json({ error: 'Tài khoản này đăng nhập bằng Google/GitHub, không dùng mật khẩu.' }, { status: 400 });
    }
    if (!(await verifyPassword(current, row.password_hash))) {
      return Response.json({ error: 'Mật khẩu hiện tại chưa đúng.' }, { status: 401 });
    }

    const passwordHash = await hashPassword(next);
    // Giữ session hiện tại (id đọc từ cookie — locals.user không chứa sessionId),
    // thu hồi mọi session khác: thiết bị khác phải đăng nhập lại sau khi đổi mật khẩu.
    const currentSessionId = cookies.get(SESSION_COOKIE)?.value ?? '';
    await env.DB.batch([
      env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(passwordHash, user.id),
      env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').bind(user.id, currentSessionId),
    ]);
    return Response.json({ message: 'Đã đổi mật khẩu. Các phiên đăng nhập khác đã bị đăng xuất.' });
  } catch (error) {
    console.error('[auth] password change failed:', error);
    return Response.json({ error: 'Không thể hoàn tất yêu cầu lúc này. Vui lòng thử lại sau.' }, { status: 503 });
  }
};
