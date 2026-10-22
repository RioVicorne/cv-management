import { describe, expect, it } from 'vitest';
import { displayName } from '@/lib/utils';

describe('displayName', () => {
  it('name đã có → dùng nguyên si (kể cả khi chỉ là khoảng trắng xung quanh)', () => {
    expect(displayName('Nguyễn Văn A', 'a@x.com')).toBe('Nguyễn Văn A');
    expect(displayName('  Bình  ', 'b@x.com')).toBe('Bình');
  });

  it('chưa có name → suy từ email: tách . _ -, bỏ số đầu/cuối token, viết hoa', () => {
    expect(displayName(null, 'khoa.tran98@example.com')).toBe('Khoa Tran');
    expect(displayName(null, 'nguyen_van_a@example.com')).toBe('Nguyen Van A');
    expect(displayName(null, 'dev-fallback-smoke@example.com')).toBe('Dev Fallback Smoke');
    expect(displayName(null, '98khoa@example.com')).toBe('Khoa');
    expect(displayName(null, 'John.Doe@example.com')).toBe('John Doe');
  });

  it('bỏ email tag (+), giới hạn 4 token, không có gì suy được → "Người dùng"', () => {
    expect(displayName(null, 'khoa.tran+cv@example.com')).toBe('Khoa Tran');
    expect(displayName(null, 'a.b.c.d.e@example.com')).toBe('A B C D');
    expect(displayName(null, '12345@example.com')).toBe('Người dùng');
    expect(displayName(null, '@example.com')).toBe('Người dùng');
  });

  it('name rỗng/không truyền → vẫn suy từ email', () => {
    expect(displayName('', 'khoa@x.com')).toBe('Khoa');
    expect(displayName(undefined, 'khoa@x.com')).toBe('Khoa');
  });
});
