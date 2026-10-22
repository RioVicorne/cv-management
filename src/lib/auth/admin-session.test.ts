import { describe, expect, it } from 'vitest';
import { hashPassword } from './password';
import {
  ADMIN_SESSION_COOKIE,
  createAdminSession,
  verifyAdminCredentials,
  verifyAdminSession,
} from './admin-session';

const SECRET = 'test-secret-32-chars-minimum-xxxxx';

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
