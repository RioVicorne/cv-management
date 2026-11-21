// Bước 2 thêm passkey quản trị (ADR-306) — verify attestation rồi lưu vào admin_passkeys.
// YÊU CẦU session admin: chỉ chủ console đang đăng nhập mới thêm được passkey.
// expectedChallenge consume purpose 'admin-register' (một lần dùng) — challenge của
// user flow không tiêu thụ được ở đây và ngược lại.

import type { APIRoute } from 'astro';
import {
  verifyRegistrationResponse,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { apiError, parseJsonBody } from '@/lib/api';
import { getEnv } from '@/lib/env';
import { ADMIN_SESSION_COOKIE } from '@/lib/auth/admin-session';
import { adminApiGuard, adminActor } from '@/lib/admin/api';
import { allowAuthAttempt } from '@/lib/auth/rate-limit';
import { passkeyRp } from '@/lib/auth/passkey';
import { consumeAdminPasskeyChallenge, saveAdminCredential } from '@/lib/auth/admin-passkey';
import { writeAdminAudit } from '@/lib/admin/audit';

export const POST: APIRoute = async ({ locals, request, url, cookies }) => {
  const env = getEnv(locals);
  const guard = await adminApiGuard(env, cookies.get(ADMIN_SESSION_COOKIE)?.value, request, url);
  if (guard) return guard;
  if (!(await allowAuthAttempt(env.DB, 'admin-passkey-register', request, 5))) {
    return apiError(429, 'rate_limited', 'Bạn thử quá nhiều lần. Vui lòng đợi 15 phút rồi thử lại.');
  }

  const parsed = await parseJsonBody<{ name?: unknown; response?: unknown }>(request);
  if (!parsed.ok) return parsed.response;
  const { name, response } = parsed.body;
  if (!response || typeof response !== 'object') {
    return apiError(400, 'invalid_input', 'Thiếu dữ liệu passkey từ trình duyệt.');
  }
  const label = typeof name === 'string' && name.trim() ? name.trim().slice(0, 60) : null;

  const { rpID, origin } = passkeyRp(request, url);
  try {
    const verification = await verifyRegistrationResponse({
      response: response as RegistrationResponseJSON,
      expectedChallenge: (challenge) => consumeAdminPasskeyChallenge(env.DB, challenge, 'admin-register'),
      expectedOrigin: origin,
      expectedRPID: rpID,
      // ADR-059: Chrome Linux tạo passkey phần mềm UV=false — đặt 'preferred' ở options
      // thì verify phải nhận false, không thì mọi máy không có sinh trắc bị từ chối.
      requireUserVerification: false,
    });
    if (!verification.verified || !verification.registrationInfo) {
      return apiError(400, 'passkey_invalid', 'Không thể xác minh passkey. Hãy thử lại.');
    }
    const info = verification.registrationInfo;
    await saveAdminCredential(env.DB, {
      credentialId: info.credential.id,
      publicKey: info.credential.publicKey,
      counter: info.credential.counter,
      transports: (response as RegistrationResponseJSON).response.transports,
      deviceType: info.credentialDeviceType,
      backedUp: info.credentialBackedUp,
      name: label,
    });
    await writeAdminAudit(env.DB, {
      actor: adminActor(env),
      action: 'admin_passkey_enroll',
      result: 'ok',
      meta: { credential: info.credential.id.slice(0, 24), name: label },
    }).catch(() => {});
    return Response.json({ ok: true });
  } catch (err) {
    console.error('[admin-passkey-register]', err instanceof Error ? `${err.name}: ${err.message}` : err);
    return apiError(400, 'passkey_invalid', 'Không thể xác minh passkey. Hãy thử lại.');
  }
};
