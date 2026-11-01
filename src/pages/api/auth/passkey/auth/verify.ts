import type { APIRoute } from 'astro';
import {
  verifyAuthenticationResponse,
  type AuthenticationResponseJSON,
} from '@simplewebauthn/server';
import { apiError, assertSameOrigin, parseJsonBody } from '@/lib/api';
import { getEnv } from '@/lib/env';
import { allowAuthAttempt } from '@/lib/auth/rate-limit';
import { sanitizeRedirect } from '@/lib/auth/index';
import { createSession, SESSION_COOKIE, sessionCookieOptions } from '@/lib/auth/session';
import { consumePasskeyChallenge, getPasskeyCredential, passkeyRp, touchPasskey } from '@/lib/auth/passkey';

// Bước 2 đăng nhập passkey (ADR-059): verify assertion → tạo session như mọi luồng
// đăng nhập khác (ADR-006). Credential lookup theo response.id — usernameless.
export const POST: APIRoute = async ({ locals, request, url, cookies }) => {
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);
  if (!(await allowAuthAttempt(env.DB, 'passkey-auth', request, 10))) {
    return apiError(429, 'rate_limited', 'Bạn thử quá nhiều lần. Vui lòng đợi 15 phút rồi thử lại.');
  }

  const parsed = await parseJsonBody<{ response?: unknown; redirect?: unknown }>(request);
  if (!parsed.ok) return parsed.response;
  const { response } = parsed.body;
  if (!response || typeof response !== 'object') {
    return apiError(400, 'invalid_input', 'Thiếu dữ liệu passkey từ trình duyệt.');
  }
  const assertion = response as AuthenticationResponseJSON;

  const stored = await getPasskeyCredential(env.DB, assertion.id);
  if (!stored) return apiError(401, 'passkey_unknown', 'Passkey không còn hiệu lực. Hãy dùng cách đăng nhập khác.');

  const { rpID, origin } = passkeyRp(request, url);
  let verified = false;
  let newCounter = stored.counter;
  try {
    const verification = await verifyAuthenticationResponse({
      response: assertion,
      expectedChallenge: async (challenge) =>
        (await consumePasskeyChallenge(env.DB, challenge, 'auth')) !== undefined,
      expectedOrigin: origin,
      expectedRPID: rpID,
      credential: {
        id: assertion.id,
        publicKey: stored.publicKey,
        counter: stored.counter,
        ...(stored.transports ? { transports: stored.transports } : {}),
      },
    });
    verified = verification.verified;
    newCounter = verification.authenticationInfo.newCounter;
  } catch {
    verified = false;
  }
  if (!verified) return apiError(401, 'passkey_invalid', 'Không thể xác minh passkey. Hãy thử lại.');
  await touchPasskey(env.DB, assertion.id, newCounter);

  // Redirect cùng logic password login (email-flow): chưa onboarded → /wallet điền hồ sơ
  const userRow = await env.DB
    .prepare('SELECT onboarded FROM users WHERE id = ?')
    .bind(stored.userId)
    .first<{ onboarded: number }>();
  const sessionId = await createSession(env.DB, stored.userId);
  if (!sessionId) return apiError(403, 'account_locked', 'Tài khoản đã bị khóa. Vui lòng liên hệ hỗ trợ.'); // ADR-153
  cookies.set(SESSION_COOKIE, sessionId, sessionCookieOptions(env));

  // Trả JSON redirect giống password login (email-flow) — client window.location.assign
  const target = sanitizeRedirect(typeof parsed.body.redirect === 'string' ? parsed.body.redirect : null);
  const redirectTarget = userRow?.onboarded ? target : `/wallet?next=${encodeURIComponent(target)}`;
  return Response.json({ redirect: redirectTarget });
};
