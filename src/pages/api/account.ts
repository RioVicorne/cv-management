import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin } from '@/lib/api';
import { requireUser, SESSION_COOKIE } from '@/lib/auth/session';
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
