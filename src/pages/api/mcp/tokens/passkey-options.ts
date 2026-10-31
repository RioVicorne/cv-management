// Bước 1 step-up passkey (ADR-097): sinh authentication options cho user đang
// đăng nhập (allowCredentials = đúng passkey của user, challenge purpose 'stepup'
// bind user_id) — client chạy ceremony rồi gửi assertion kèm lệnh tạo token.
import type { APIRoute } from 'astro';
import { generateAuthenticationOptions } from '@simplewebauthn/server';
import { apiError, apiUnauthorized } from '@/lib/api';
import { createPasskeyChallenge, listPasskeyCredentialIds, passkeyChallengeInput, passkeyRp } from '@/lib/auth/passkey';
import { requireUser } from '@/lib/auth/session';
import { getEnv } from '@/lib/env';
import { getFeatureFlags } from '@/lib/flags';

export const GET: APIRoute = async ({ locals, request, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  const env = getEnv(locals);
  if (!getFeatureFlags(env).mcpEnabled) return apiError(404, 'not_found');

  const credentials = await listPasskeyCredentialIds(env.DB, user.id);
  if (credentials.length === 0) return apiError(404, 'no_passkey', 'Bạn chưa có passkey — thêm ở trang Bảo mật.');

  const challenge = await createPasskeyChallenge(env.DB, 'stepup', user.id);
  const options = await generateAuthenticationOptions({
    rpID: passkeyRp(request, url).rpID,
    challenge: passkeyChallengeInput(challenge),
    userVerification: 'preferred',
    allowCredentials: credentials,
  });
  return Response.json(options);
};
