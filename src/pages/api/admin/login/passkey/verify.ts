// Bước 2 đăng nhập console bằng passkey (ADR-306) — PUBLIC. Verify assertion với
// credential trong admin_passkeys (passkey USER không bao giờ khớp) → mint cookie
// cvm_admin 30 ngày như OTP (ADR-305) + audit admin_login method=passkey.

import type { APIRoute } from 'astro';
import {
  verifyAuthenticationResponse,
  type AuthenticationResponseJSON,
} from '@simplewebauthn/server';
import { apiError, assertSameOrigin, parseJsonBody } from '@/lib/api';
import { getEnv } from '@/lib/env';
import { allowAuthAttempt } from '@/lib/auth/rate-limit';
import { passkeyRp } from '@/lib/auth/passkey';
import {
  consumeAdminPasskeyChallenge,
  getAdminCredential,
  touchAdminPasskey,
} from '@/lib/auth/admin-passkey';
import {
  ADMIN_SESSION_COOKIE,
  adminCookieOptions,
  createAdminSession,
} from '@/lib/auth/admin-session';
import { adminActor } from '@/lib/admin/api';
import { writeAdminAudit } from '@/lib/admin/audit';

export const POST: APIRoute = async ({ locals, request, url, cookies }) => {
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);
  if (!(await allowAuthAttempt(env.DB, 'admin-passkey-auth', request, 10))) {
    return apiError(429, 'rate_limited', 'Bạn thử quá nhiều lần. Vui lòng đợi 15 phút rồi thử lại.');
  }

  const parsed = await parseJsonBody<{ response?: unknown }>(request);
  if (!parsed.ok) return parsed.response;
  const { response } = parsed.body;
  if (!response || typeof response !== 'object') {
    return apiError(400, 'invalid_input', 'Thiếu dữ liệu passkey từ trình duyệt.');
  }
  const assertion = response as AuthenticationResponseJSON;

  const stored = await getAdminCredential(env.DB, assertion.id);
  if (!stored) return apiError(401, 'passkey_unknown', 'Passkey không còn hiệu lực. Hãy dùng cách đăng nhập khác.');

  const { rpID, origin } = passkeyRp(request, url);
  let verified = false;
  let newCounter = stored.counter;
  try {
    const verification = await verifyAuthenticationResponse({
      response: assertion,
      expectedChallenge: (challenge) => consumeAdminPasskeyChallenge(env.DB, challenge, 'admin-auth'),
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
  await touchAdminPasskey(env.DB, assertion.id, newCounter);

  if (!env.AUTH_SECRET) return apiError(500, 'server_error', 'Lỗi cấu hình phiên quản trị.');
  const token = await createAdminSession(env.AUTH_SECRET);
  if (!token) return apiError(500, 'server_error', 'Không tạo được phiên quản trị.');
  cookies.set(ADMIN_SESSION_COOKIE, token, adminCookieOptions());
  await writeAdminAudit(env.DB, {
    actor: adminActor(env),
    action: 'admin_login',
    result: 'ok',
    meta: { method: 'passkey', credential: assertion.id.slice(0, 24) },
  }).catch(() => {});
  return Response.json({ redirect: '/admin' });
};
