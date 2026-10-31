import type { APIRoute } from 'astro';
import {
  verifyRegistrationResponse,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { apiError, apiUnauthorized, assertSameOrigin, parseJsonBody } from '@/lib/api';
import { getEnv } from '@/lib/env';
import { requireUser } from '@/lib/auth/session';
import { allowUserAction } from '@/lib/auth/rate-limit';
import { consumePasskeyChallenge, passkeyRp, savePasskeyCredential } from '@/lib/auth/passkey';

// Bước 2 đăng ký passkey (ADR-059): verify attestation rồi lưu credential.
// expectedChallenge là predicate: consume challenge từ DB (một lần dùng) và bảo đảm
// nó thuộc về user hiện tại — client không bao giờ tự khai challenge được.
export const POST: APIRoute = async ({ locals, request, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);
  if (!(await allowUserAction(env.DB, 'passkey-register', user.id, 5))) {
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
      expectedChallenge: async (challenge) =>
        (await consumePasskeyChallenge(env.DB, challenge, 'register')) === user.id,
      expectedOrigin: origin,
      expectedRPID: rpID,
      // options đặt userVerification: 'preferred' — authenticator không có sinh trắc
      // (Chrome Linux tạo passkey phần mềm, UV=false) vẫn hợp lệ; v14 mặc định
      // requireUserVerification=true sẽ từ chối hết máy không có Touch ID/Hello.
      // User PRESENCE vẫn bắt buộc (mặc định requireUserPresence=true).
      requireUserVerification: false,
    });
    if (!verification.verified || !verification.registrationInfo) {
      return apiError(400, 'passkey_invalid', 'Không thể xác minh passkey. Hãy thử lại.');
    }
    const info = verification.registrationInfo;
    await savePasskeyCredential(env.DB, {
      userId: user.id,
      // v14: credential lồng trong registrationInfo.credential (WebAuthnCredential)
      credentialId: info.credential.id,
      publicKey: info.credential.publicKey,
      counter: info.credential.counter,
      transports: (response as RegistrationResponseJSON).response.transports,
      deviceType: info.credentialDeviceType,
      backedUp: info.credentialBackedUp,
      name: label,
    });
    return Response.json({ ok: true });
  } catch (err) {
    // Lỗi thật của WebAuthn xuống console server — không còn debug mù như trước
    console.error('[passkey-register]', err instanceof Error ? `${err.name}: ${err.message}` : err);
    return apiError(400, 'passkey_invalid', 'Không thể xác minh passkey. Hãy thử lại.');
  }
};
