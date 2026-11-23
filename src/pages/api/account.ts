import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin, parseJsonBody } from '@/lib/api';
import { requireUser, SESSION_COOKIE } from '@/lib/auth/session';
import { userHasPasskey } from '@/lib/auth/passkey';
import { verifyStepUp } from '@/lib/auth/stepup';
import { allowUserAction } from '@/lib/auth/rate-limit';
import { deleteAllUserFiles } from '@/lib/r2';

// Xoá tài khoản tự phục vụ (ADR-206 — finding ĐỎ #2 audit vn-law-check 10/11).
// Thứ tự: dọn R2 TRƯỚC (lỗi giữa chừng thì account còn nguyên để user thử lại),
// rồi D1 batch (transaction) xoá users — mọi bảng FK ON DELETE CASCADE đi theo.
// GIỮ LẠI có chủ đích: orders (chứng từ kế toán/đối soát SePay — UUID + số tiền +
// trạng thái; cột meta_json KHỬ NGÔI CÁ NHÂN ngay trong batch xoá — ADR-346),
// sepay_transactions (không có user_id) và admin_audit_logs (cố ý không FK để audit
// sống sót khi user bị xoá — 0018/0023).
export const DELETE: APIRoute = async ({ cookies, locals, request, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);

  // Run-3 / ADR-220 (supersede phần "chỉ session" của ADR-206): xoá tài khoản là
  // hành động HỦY DIỆT credential vĩnh viễn — mạnh hơn xoá 1 passkey (ADR-211 vẫn
  // cần step-up) nên phải có yếu tố xác nhận: có passkey → step-up WebAuthn;
  // không có passkey (ADR-293: không còn nhánh mật khẩu) → session + same-origin
  // là tất cả những gì user có.
  if (!(await allowUserAction(env.DB, 'account-delete', user.id, 5))) {
    return apiError(429, 'rate_limited', 'Bạn thử quá nhiều lần — vui lòng đợi 15 phút.');
  }
  const parsed = await parseJsonBody<{ stepup?: unknown }>(request);
  const proof = parsed.ok ? parsed.body : {};
  if (await userHasPasskey(env.DB, user.id)) {
    if (!(await verifyStepUp(env.DB, request, url, user.id, proof.stepup))) {
      return apiError(403, 'confirmation_required', 'Xoá tài khoản cần xác minh bằng passkey của bạn.', { method: 'passkey' });
    }
  }

  try {
    await deleteAllUserFiles(env.STORAGE, user.id);
  } catch {
    // Không đụng D1 khi R2 lỗi — giữ nguyên account, user retry an toàn.
    return apiError(503, 'storage_busy', 'Không xoá được tệp lưu trữ — thử lại sau ít phút.');
  }

  // Bảng không FK phải xoá tay: passkey_challenges (0008). orders KHÔNG xoá
  // (chứng từ tài chính) nhưng khử nhận dạng cột meta_json (ADR-346): cột này giữ
  // nguyên bản tin webhook SePay của đơn đối soát tự động (nội dung chuyển khoản,
  // tên người chuyển theo ngân hàng ghi) — /terms §9 + /privacy mục 8 hứa "chứng
  // từ kế toán không kèm thông tin định danh". Ghi đè bằng marker, các cột chứng từ
  // (sepay_txn_id, paid_amount_vnd, paid_at, status…) giữ nguyên. ID giữa 2 lần gọi
  // có thể khác nhau — câu lệnh idempotent, chạy lại không hại. (followup_tickets
  // đã drop ở migration 0026.)
  await env.DB.batch([
    env.DB.prepare('DELETE FROM passkey_challenges WHERE user_id = ?').bind(user.id),
    env.DB.prepare('UPDATE orders SET meta_json = ? WHERE user_id = ?')
      .bind(JSON.stringify({ scrubbed: 'account_deleted', scrubbedAt: new Date().toISOString() }), user.id),
    env.DB.prepare('DELETE FROM users WHERE id = ?').bind(user.id),
  ]);

  // Session đã chết theo FK cascade — xoá nốt cookie phía client.
  cookies.delete(SESSION_COOKIE, { path: '/' });
  return Response.json({ ok: true });
};
