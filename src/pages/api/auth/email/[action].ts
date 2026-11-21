import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, assertSameOrigin } from '@/lib/api';
import { handleEmailAction, type EmailAction } from '@/lib/auth/email-flow';

// ADR-290: bỏ check-otp/forgot/reset cùng mật khẩu — chỉ còn đăng ký, đăng nhập
// (đều gửi mã OTP) và verify-otp (tiêu thụ mã → session).
const ACTIONS = new Set<EmailAction>(['register', 'verify-otp', 'login']);

export const POST: APIRoute = async ({ params, request, locals, cookies, url }) => {
  const action = params.action as EmailAction;
  if (!ACTIONS.has(action)) return apiError(404, 'unknown_action', 'Không tìm thấy thao tác.');
  if (!assertSameOrigin(request, url)) {
    return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  }
  if (!request.headers.get('content-type')?.includes('application/json')) {
    return apiError(415, 'unsupported_media_type', 'Yêu cầu không hợp lệ.');
  }
  let rawBody: string;
  let payload: Record<string, unknown>;
  try {
    rawBody = await request.text();
    if (rawBody.length > 10_000) return apiError(413, 'payload_too_large', 'Yêu cầu quá lớn.');
    payload = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return apiError(400, 'invalid_json', 'Dữ liệu không hợp lệ.');
  }
  try {
    const result = await handleEmailAction({
      action,
      payload,
      request,
      env: getEnv(locals),
      cookies,
    });
    return Response.json(result.body, { status: result.status });
  } catch (error) {
    console.error(`[auth] email ${action} failed:`, error);
    return apiError(503, 'internal', 'Không thể hoàn tất yêu cầu lúc này. Vui lòng thử lại sau.');
  }
};
