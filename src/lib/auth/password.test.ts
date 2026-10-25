import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '@/lib/auth/password';

describe('hashPassword/verifyPassword (ADR-016: PBKDF2-SHA256 100k vòng — cap workerd, xem password.ts)', { timeout: 30_000 }, () => {
  it('roundtrip đúng mật khẩu', async () => {
    const hash = await hashPassword('mat-khau-an-toan-123');
    expect(hash).toMatch(/^pbkdf2-sha256\$100000\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{43}$/);
    expect(await verifyPassword('mat-khau-an-toan-123', hash)).toBe(true);
  });

  it('sai mật khẩu → false', async () => {
    const hash = await hashPassword('mat-khau-an-toan-123');
    expect(await verifyPassword('mat-khau-an-toan-124', hash)).toBe(false);
  });

  it('encoded null hoặc malformed → false (không ném lỗi)', async () => {
    for (const bad of [null, '', 'plain-text', 'pbkdf2-sha256$1$abc', 'pbkdf2-sha256$100000$###$###', 'pbkdf2-sha256$100000$abc$abc$extra', 'pbkdf2-sha256$600000$abc$abc']) {
      expect(await verifyPassword('mat-khau-an-toan-123', bad as string | null)).toBe(false);
    }
  });

  it('cùng một mật khẩu hash 2 lần → salt khác nhau', async () => {
    const a = await hashPassword('cung-mat-khau');
    const b = await hashPassword('cung-mat-khau');
    expect(a).not.toBe(b);
    expect(await verifyPassword('cung-mat-khau', a)).toBe(true);
    expect(await verifyPassword('cung-mat-khau', b)).toBe(true);
  });
});
