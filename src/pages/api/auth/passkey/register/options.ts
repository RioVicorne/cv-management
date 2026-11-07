import type { APIRoute } from 'astro';
import { generateRegistrationOptions } from '@simplewebauthn/server';
import { apiError, apiUnauthorized, assertSameOrigin } from '@/lib/api';
import { getEnv } from '@/lib/env';
import { requireUser } from '@/lib/auth/session';
import { allowUserAction } from '@/lib/auth/rate-limit';
import { createPasskeyChallenge, listPasskeyCredentialIds, passkeyChallengeInput, passkeyRp } from '@/lib/auth/passkey';

// Bước 1 đăng ký passkey (ADR-059): sinh registration options cho user đang đăng nhập.
// residentKey 'required' → passkey discovery được (đăng nhập không cần gõ email).
export const POST: APIRoute = async ({ locals, request, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);
  if (!(await allowUserAction(env.DB, 'passkey-register', user.id, 5))) {
    return apiError(429, 'rate_limited', 'Bạn thử quá nhiều lần. Vui lòng đợi 15 phút rồi thử lại.');
  }

  const challenge = await createPasskeyChallenge(env.DB, 'register', user.id);
  const options = await generateRegistrationOptions({
    rpName: 'Việc Nhanh AI',
    rpID: passkeyRp(request, url).rpID,
    userID: new TextEncoder().encode(user.id),
    userName: user.email,
    userDisplayName: user.name ?? user.email,
    challenge: passkeyChallengeInput(challenge),
    excludeCredentials: await listPasskeyCredentialIds(env.DB, user.id),
    authenticatorSelection: {
      residentKey: 'required',
      userVerification: 'preferred',
    },
  });
  return Response.json(options);
};
