// Step-up passkey (ADR-097) — sinh token MCP là hành vi cấp credential, session
// cookie thiếu mạnh: bị cắp session vẫn tự tạo được token. Khi user CÓ passkey,
// mọi lượt tạo token (PAT tay lẫn OAuth consent) phải kèm assertion WebAuthn
// chứng minh authenticator vật lý đang hiện diện. User chưa có passkey thì đi
// như cũ (session-only) — không chặn người chưa kịp tạo passkey.

import {
  verifyAuthenticationResponse,
  type AuthenticationResponseJSON,
} from '@simplewebauthn/server';
import { consumePasskeyChallenge, getPasskeyCredential, passkeyRp, touchPasskey } from './passkey';

export type StepUpAssertion = AuthenticationResponseJSON;

/**
 * Verify assertion step-up: challenge purpose 'stepup' PHẢI do user session này
 * sinh ra (bind user_id), credential PHẢI thuộc user đó (không mượn passkey người
 * khác), origin/rpID đúng request. Challenge tiêu một lần, counter cập nhật như
 * mọi lượt verify (chống replay).
 */
export async function verifyStepUp(
  db: D1Database,
  request: Request,
  url: URL,
  userId: string,
  assertion: unknown
): Promise<boolean> {
  if (!assertion || typeof assertion !== 'object' || typeof (assertion as { id?: unknown }).id !== 'string') {
    return false;
  }
  const a = assertion as AuthenticationResponseJSON;
  const stored = await getPasskeyCredential(db, a.id);
  if (!stored || stored.userId !== userId) return false;

  const { rpID, origin } = passkeyRp(request, url);
  try {
    const verification = await verifyAuthenticationResponse({
      response: a,
      expectedChallenge: async (challenge) => (await consumePasskeyChallenge(db, challenge, 'stepup')) === userId,
      expectedOrigin: origin,
      expectedRPID: rpID,
      credential: {
        id: a.id,
        publicKey: stored.publicKey,
        counter: stored.counter,
        ...(stored.transports ? { transports: stored.transports } : {}),
      },
    });
    if (!verification.verified) return false;
    await touchPasskey(db, a.id, verification.authenticationInfo.newCounter);
    return true;
  } catch {
    return false;
  }
}
