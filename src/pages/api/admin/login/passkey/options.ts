// Bước 1 đăng nhập console bằng passkey (ADR-306) — PUBLIC (chưa có session).
// allowCredentials = admin_passkeys; chưa có passkey nào → 404 no_passkey để UI
// ẩn nút. Challenge purpose 'admin-auth' (user_id NULL) — tách user flow.

import type { APIRoute } from 'astro';
import { generateAuthenticationOptions } from '@simplewebauthn/server';
import { apiError, assertSameOrigin } from '@/lib/api';
import { getEnv } from '@/lib/env';
import { allowAuthAttempt } from '@/lib/auth/rate-limit';
import { passkeyChallengeInput, passkeyRp } from '@/lib/auth/passkey';
import { createAdminPasskeyChallenge, listAdminCredentialIds } from '@/lib/auth/admin-passkey';

export const POST: APIRoute = async ({ locals, request, url }) => {
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);
  if (!(await allowAuthAttempt(env.DB, 'admin-passkey-auth', request, 10))) {
    return apiError(429, 'rate_limited', 'Bạn thử quá nhiều lần. Vui lòng đợi 15 phút rồi thử lại.');
  }

  const credentials = await listAdminCredentialIds(env.DB);
  if (credentials.length === 0) {
    return apiError(404, 'no_passkey', 'Chưa có passkey quản trị nào — hãy đăng nhập bằng email OTP.');
  }
  const challenge = await createAdminPasskeyChallenge(env.DB, 'admin-auth');
  const options = await generateAuthenticationOptions({
    rpID: passkeyRp(request, url).rpID,
    challenge: passkeyChallengeInput(challenge),
    allowCredentials: credentials,
    userVerification: 'preferred',
  });
  return Response.json(options);
};
