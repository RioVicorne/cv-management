import { describe, expect, it } from 'vitest';
import { toBase64Url } from './codec';
import { hashPassword } from './password';
import { createStateToken, verifyStateToken } from './state';
import {
  ADMIN_SESSION_COOKIE,
  createAdminSession,
  verifyAdminCredentials,
  verifyAdminSession,
} from './admin-session';

const SECRET = 'test-secret-32-chars-minimum-xxxxx';

// Ký tay một token body.sig hex — dựng các token giả mạo đúng như kẻ tấn công nắm được chữ ký
async function signHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function encodePayload(payload: object): string {
  return toBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
}

describe('admin session token', () => {
  it('roundtrip: token hợp lệ verify đúng', async () => {
    const token = await createAdminSession(SECRET);
    await expect(verifyAdminSession(SECRET, token)).resolves.toBe(true);
  });

  it('token hết hạn bị từ chối', async () => {
    const token = await createAdminSession(SECRET, Date.now() - 9 * 60 * 60 * 1000);
    await expect(verifyAdminSession(SECRET, token)).resolves.toBe(false);
  });

  it('chữ ký bị sửa / sai secret / token dị dạng → từ chối', async () => {
    const token = await createAdminSession(SECRET);
    await expect(verifyAdminSession(SECRET, `${token}x`)).resolves.toBe(false);
    await expect(verifyAdminSession('other-secret-other-secret-xx', token)).resolves.toBe(false);
    await expect(verifyAdminSession(SECRET, 'khong-dau-cham')).resolves.toBe(false);
    await expect(verifyAdminSession(SECRET, '.chua-body-rong')).resolves.toBe(false);
  });

  it('secret rỗng (chưa cấu hình) → từ chối mọi token', async () => {
    const token = await createAdminSession('');
    await expect(verifyAdminSession('', token)).resolves.toBe(false);
  });

  it('tên cookie là cvm_admin', () => {
    expect(ADMIN_SESSION_COOKIE).toBe('cvm_admin');
  });
});

// ADR-204 — audit run-2 F01: OAuth state (mint công khai qua GET /api/auth/login, cùng AUTH_SECRET)
// từng qua được verifyAdminSession → mở toàn bộ /admin không cần đăng nhập.
describe('tách miền phiên quản trị khỏi token cùng AUTH_SECRET (ADR-204)', () => {
  it('OAuth state token KHÔNG được chấp nhận làm phiên quản trị', async () => {
    const state = await createStateToken(SECRET, '/dashboard');
    await expect(verifyStateToken(SECRET, state)).resolves.not.toBeNull(); // token state hợp lệ thật
    await expect(verifyAdminSession(SECRET, state)).resolves.toBe(false);
  });

  it('token định dạng cũ trước ADR-204 ({exp} ký không tiền tố miền) bị từ chối', async () => {
    const body = encodePayload({ exp: Date.now() + 60_000 });
    const legacy = `${body}.${await signHex(SECRET, body)}`;
    await expect(verifyAdminSession(SECRET, legacy)).resolves.toBe(false);
  });

  it('chữ ký đúng miền nhưng thiếu typ admin → từ chối', async () => {
    const body = encodePayload({ exp: Date.now() + 60_000 });
    const noTyp = `${body}.${await signHex(SECRET, `cvm-admin-session.v1:${body}`)}`;
    await expect(verifyAdminSession(SECRET, noTyp)).resolves.toBe(false);
  });

  it('chiều ngược lại: phiên quản trị không dùng được làm OAuth state', async () => {
    const admin = await createAdminSession(SECRET);
    await expect(verifyAdminSession(SECRET, admin)).resolves.toBe(true);
    await expect(verifyStateToken(SECRET, admin)).resolves.toBeNull();
  });
});

describe('verifyAdminCredentials', () => {
  it('đúng username + mật khẩu → true', async () => {
    const env = { ADMIN_USERNAME: 'admin', ADMIN_PASSWORD_HASH: await hashPassword('mat-khau-manh') };
    await expect(verifyAdminCredentials(env, 'admin', 'mat-khau-manh')).resolves.toBe(true);
  });

  it('sai mật khẩu hoặc sai username → false; thiếu cấu hình → false', async () => {
    const env = { ADMIN_USERNAME: 'admin', ADMIN_PASSWORD_HASH: await hashPassword('mat-khau-manh') };
    await expect(verifyAdminCredentials(env, 'admin', 'sai-roi')).resolves.toBe(false);
    await expect(verifyAdminCredentials(env, 'khac', 'mat-khau-manh')).resolves.toBe(false);
    await expect(verifyAdminCredentials({}, 'admin', 'mat-khau-manh')).resolves.toBe(false);
  });
});
