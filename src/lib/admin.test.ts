import { describe, expect, it } from 'vitest';
import { adminEmails, isAdminEmail } from './admin';

describe('adminEmails', () => {
  it('tách danh sách email phân tách bởi dấu phẩy và chuẩn hóa', () => {
    expect(adminEmails({ ADMIN_EMAILS: ' A@Example.com , b@test.io ,,' })).toEqual([
      'a@example.com',
      'b@test.io',
    ]);
  });

  it('trả về rỗng khi biến chưa cấu hình', () => {
    expect(adminEmails({})).toEqual([]);
    expect(adminEmails({ ADMIN_EMAILS: '' })).toEqual([]);
  });
});

describe('isAdminEmail', () => {
  const env = { ADMIN_EMAILS: 'admin@example.com' };

  it('nhận diện email trong allowlist (không phân biệt hoa/thường)', () => {
    expect(isAdminEmail(env, 'ADMIN@EXAMPLE.COM')).toBe(true);
    expect(isAdminEmail(env, 'admin@example.com')).toBe(true);
  });

  it('từ chối email ngoài allowlist và email rỗng', () => {
    expect(isAdminEmail(env, 'user@example.com')).toBe(false);
    expect(isAdminEmail(env, '')).toBe(false);
    expect(isAdminEmail(env, null)).toBe(false);
    expect(isAdminEmail(env, undefined)).toBe(false);
  });

  it('luôn từ chối khi hệ thống chưa cấu hình admin', () => {
    expect(isAdminEmail({}, 'admin@example.com')).toBe(false);
  });
});
