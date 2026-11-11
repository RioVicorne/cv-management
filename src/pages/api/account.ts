import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin, parseJsonBody } from '@/lib/api';
import { requireUser, SESSION_COOKIE } from '@/lib/auth/session';
import { userHasPasskey } from '@/lib/auth/passkey';
import { verifyStepUp } from '@/lib/auth/stepup';
import { verifyPassword } from '@/lib/auth/password';
import { allowUserAction } from '@/lib/auth/rate-limit';
import { deleteAllUserFiles } from '@/lib/r2';

// Xoá tài khoản tự phục vụ (ADR-206 — finding ĐỎ #2 audit vn-law-check 10/11).
// Thứ tự: dọn R2 TRƯỚC (lỗi giữa chừng thì account còn nguyên để user thử lại),
// rồi D1 batch (transaction) xoá users — mọi bảng FK ON DELETE CASCADE đi theo.
// GIỮ LẠI có chủ đích: orders (chứng từ kế toán/đối soát SePay — chỉ UUID +
// số tiền + trạng thái, không PII), sepay_transactions (không có user_id) và
// admin_audit_logs (cố ý không FK để audit sống sót khi user bị xoá — 0018/0023).
export const DELETE: APIRoute = async ({ cookies, locals, request, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);

  // Run-3 / ADR-220 (supersede phần "chỉ session" của ADR-206): xoá tài khoản là
  // hành động HỦY DIỆT credential vĩnh viễn — mạnh hơn xoá 1 passkey (ADR-211 vẫn
  // cần step-up) nên phải có yếu tố xác nhận: có passkey → step-up WebAuthn;
  // tài khoản mật khẩu → nhập lại mật khẩu; OAuth-only (không còn factor nào
  // khác) → session + same-origin là tất cả những gì user có.
  if (!(await allowUserAction(env.DB, 'account-delete', user.id, 5))) {
    return apiError(429, 'rate_limited', 'Bạn thử quá nhiều lần — vui lòng đợi 15 phút.');
  }
  const parsed = await parseJsonBody<{ stepup?: unknown; password?: unknown }>(request);
  const proof = parsed.ok ? parsed.body : {};
  if (await userHasPasskey(env.DB, user.id)) {
    if (!(await verifyStepUp(env.DB, request, url, user.id, proof.stepup))) {
      return apiError(403, 'confirmation_required', 'Xoá tài khoản cần xác minh bằng passkey của bạn.', { method: 'passkey' });
    }
  } else {
    const row = await env.DB.prepare('SELECT password_hash FROM users WHERE id = ?').bind(user.id).first<{ password_hash: string | null }>();
    if (row?.password_hash) {
      const pw = typeof proof.password === 'string' ? proof.password : '';
      if (!pw || !(await verifyPassword(pw, row.password_hash))) {
        return apiError(403, 'confirmation_required', 'Nhập lại mật khẩu hiện tại để xoá tài khoản.', { method: 'password' });
      }
    }
  }

  try {
    await deleteAllUserFiles(env.STORAGE, user.id);
  } catch {
    // Không đụng D1 khi R2 lỗi — giữ nguyên account, user retry an toàn.
    return apiError(503, 'storage_busy', 'Không xoá được tệp lưu trữ — thử lại sau ít phút.');
  }

  // Hai bảng không FK phải xoá tay: followup_tickets (0022), passkey_challenges
  // (0008). orders KHÔNG xoá (chứng từ tài chính). ID giữa 2 lần gọi có thể
  // khác nhau — câu lệnh idempotent, chạy lại không hại.
  await env.DB.batch([
    env.DB.prepare('DELETE FROM followup_tickets WHERE user_id = ?').bind(user.id),
    env.DB.prepare('DELETE FROM passkey_challenges WHERE user_id = ?').bind(user.id),
    env.DB.prepare('DELETE FROM users WHERE id = ?').bind(user.id),
  ]);

  // Session đã chết theo FK cascade — xoá nốt cookie phía client.
  cookies.delete(SESSION_COOKIE, { path: '/' });
  return Response.json({ ok: true });
};
