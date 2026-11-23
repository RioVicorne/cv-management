import type { APIRoute } from 'astro';
import { apiError, assertSameOrigin, parseJsonBody } from '@/lib/api';
import { getEnv } from '@/lib/env';
import { sanitizeRedirect } from '@/lib/auth/index';
import { signInOAuth, type OAuthSignIn } from '@/lib/auth/identity';
import { establishSession, OAUTH_PENDING_COOKIE, verifyPendingOAuthToken } from '@/lib/auth/oauth-consent';
import { allowAuthAttempt } from '@/lib/auth/rate-limit';

// POST /api/auth/consent — người dùng CHƯA có tài khoản vừa đăng nhập Google/GitHub
// lần đầu trả lời màn đồng ý ở /consent (ADR-347). Callback OAuth đã giữ hồ sơ của họ
// trong cookie ký tạm `cvm_oauth_pending`; đến đây mới quyết định tạo tài khoản:
//   { accept: true }  → tạo tài khoản + phiên (identity đã có tài khoản thì đăng nhập luôn)
//   { accept: false } → không tạo gì, về trang chủ
// Cookie tạm dùng MỘT lần: đọc xong xoá ngay nên không thể tái dùng để tạo trùng.
// Route public (không cần phiên) nhưng vẫn same-origin + JSON như mọi route ghi (ADR-037).
const EXPIRED = 'Phiên đăng nhập đã hết hạn. Hãy thử đăng nhập lại.';

export const POST: APIRoute = async ({ request, url, locals, cookies }) => {
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);

  const pending = cookies.get(OAUTH_PENDING_COOKIE)?.value;
  cookies.delete(OAUTH_PENDING_COOKIE, { path: '/' });

  if (!request.headers.get('content-type')?.includes('application/json')) {
    return apiError(415, 'unsupported_media_type', 'Yêu cầu không hợp lệ.');
  }
  const parsed = await parseJsonBody<{ accept?: unknown }>(request);
  if (!parsed.ok) return parsed.response;
  if (!pending) return apiError(400, 'state_invalid', EXPIRED);

  const held = await verifyPendingOAuthToken(env.AUTH_SECRET ?? '', pending);
  if (!held) return apiError(400, 'state_invalid', EXPIRED);
  if (parsed.body.accept !== true) return Response.json({ redirect: '/' });

  if (!(await allowAuthAttempt(env.DB, 'oauth-consent', request, 20))) {
    return apiError(429, 'rate_limited', 'Bạn thử quá nhiều lần. Vui lòng đợi 15 phút rồi thử lại.');
  }

  let outcome: OAuthSignIn;
  try {
    outcome = await signInOAuth(env.DB, held.identity, true);
  } catch (err) {
    console.error('[auth] consent sign-in failed:', err);
    return apiError(503, 'internal', 'Không thể hoàn tất yêu cầu lúc này. Vui lòng thử lại sau.');
  }
  if (outcome.kind === 'conflict') return Response.json({ redirect: '/login?error=account_conflict' });
  // consentGranted=true nên không thể cần thêm đồng ý; nhánh còn lại chỉ để type narrowing chắc chắn.
  if (outcome.kind !== 'session') return apiError(503, 'internal', 'Không thể hoàn tất yêu cầu lúc này. Vui lòng thử lại sau.');

  return Response.json({ redirect: await establishSession(env, cookies, outcome, sanitizeRedirect(held.redirect)) });
};
