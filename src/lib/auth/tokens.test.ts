import { describe, expect, it } from 'vitest';
import { hashAuthToken, newAuthToken, newOtpCode } from '@/lib/auth/tokens';

describe('email tokens (ADR-016: token một lần, chỉ lưu hash)', () => {
  it('newAuthToken là 64 hex, ngẫu nhiên mỗi lần', () => {
    const a = newAuthToken();
    const b = newAuthToken();
    expect(a).toMatch(/^[a-f0-9]{64}$/);
    expect(b).toMatch(/^[a-f0-9]{64}$/);
    expect(a).not.toBe(b);
  });

  it('hashAuthToken là SHA-256 hex của token', async () => {
    // sha256('abc') đã biết
    expect(await hashAuthToken('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    const token = newAuthToken();
    const hash = await hashAuthToken(token);
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hash).not.toBe(token);
  });

  it('newOtpCode (ADR-186) luôn đúng 6 chữ số, giữ số 0 đầu', () => {
    const codes = Array.from({ length: 200 }, () => newOtpCode());
    for (const code of codes) expect(code).toMatch(/^\d{6}$/);
    expect(new Set(codes).size).toBeGreaterThan(190); // ngẫu nhiên, gần như không trùng
  });
});
