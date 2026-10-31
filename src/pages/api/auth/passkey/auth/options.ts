import type { APIRoute } from 'astro';
import { generateAuthenticationOptions } from '@simplewebauthn/server';
import { apiError, assertSameOrigin } from '@/lib/api';
import { getEnv } from '@/lib/env';
import { allowAuthAttempt } from '@/lib/auth/rate-limit';
import { createPasskeyChallenge, passkeyChallengeInput, passkeyRp } from '@/lib/auth/passkey';

// Bước 1 đăng nhập passkey (ADR-059): sinh auth options USERNAMELESS — không truyền
// allowCredentials để authenticator tự đề xuất passkey đã lưu cho rpID này; server
// không cần biết (và không biết) ai đang đăng nhập cho tới khi verify.
export const POST: APIRoute = async ({ locals, request, url }) => {
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);
  if (!(await allowAuthAttempt(env.DB, 'passkey-auth', request, 10))) {
    return apiError(429, 'rate_limited', 'Bạn thử quá nhiều lần. Vui lòng đợi 15 phút rồi thử lại.');
  }

  const challenge = await createPasskeyChallenge(env.DB, 'auth', null);
  const options = await generateAuthenticationOptions({
    rpID: passkeyRp(request, url).rpID,
    challenge: passkeyChallengeInput(challenge),
    userVerification: 'preferred',
  });
  return Response.json(options);
};
