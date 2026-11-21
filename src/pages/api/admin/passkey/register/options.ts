// Bước 1 thêm passkey quản trị (ADR-306) — YÊU CẦU session admin (cookie cvm_admin).
// residentKey 'required' + userVerification 'preferred' như user flow (ADR-059);
// userID cố định 'admin' vì console chỉ một danh tính vận hành.

import type { APIRoute } from 'astro';
import { generateRegistrationOptions } from '@simplewebauthn/server';
import { apiError } from '@/lib/api';
import { getEnv } from '@/lib/env';
import { ADMIN_SESSION_COOKIE } from '@/lib/auth/admin-session';
import { adminApiGuard } from '@/lib/admin/api';
import { allowAuthAttempt } from '@/lib/auth/rate-limit';
import { passkeyChallengeInput, passkeyRp } from '@/lib/auth/passkey';
import { createAdminPasskeyChallenge, listAdminCredentialIds } from '@/lib/auth/admin-passkey';

export const POST: APIRoute = async ({ locals, request, url, cookies }) => {
  const env = getEnv(locals);
  const guard = await adminApiGuard(env, cookies.get(ADMIN_SESSION_COOKIE)?.value, request, url);
  if (guard) return guard;
  if (!(await allowAuthAttempt(env.DB, 'admin-passkey-register', request, 5))) {
    return apiError(429, 'rate_limited', 'Bạn thử quá nhiều lần. Vui lòng đợi 15 phút rồi thử lại.');
  }

  const challenge = await createAdminPasskeyChallenge(env.DB, 'admin-register');
  const options = await generateRegistrationOptions({
    rpName: 'Việc Nhanh AI — Quản trị',
    rpID: passkeyRp(request, url).rpID,
    userID: new TextEncoder().encode('admin'),
    userName: env.ADMIN_EMAIL ?? 'admin',
    userDisplayName: 'Quản trị Việc Nhanh AI',
    challenge: passkeyChallengeInput(challenge),
    excludeCredentials: await listAdminCredentialIds(env.DB),
    authenticatorSelection: {
      residentKey: 'required',
      userVerification: 'preferred',
    },
  });
  return Response.json(options);
};
