import { describe, expect, it } from 'vitest';
import { isSafeHttpUrl } from './url';
import { normalizedJobSchema } from '@/ingest/types';

describe('isSafeHttpUrl (ADR-054)', () => {
  it('chỉ chấp nhận http/https tuyệt đối', () => {
    expect(isSafeHttpUrl('https://example.com/job')).toBe(true);
    expect(isSafeHttpUrl('http://example.com/job')).toBe(true);
    expect(isSafeHttpUrl('  https://example.com  ')).toBe(true); // trim
    expect(isSafeHttpUrl('HTTPS://EXAMPLE.COM')).toBe(true); // không phân biệt hoa
  });

  it('từ chối mọi scheme/khuôn dạng khác', () => {
    expect(isSafeHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeHttpUrl('JavaScript:alert(1)')).toBe(false);
    expect(isSafeHttpUrl('data:text/html,<script>')).toBe(false);
    expect(isSafeHttpUrl('vbscript:msgbox')).toBe(false);
    expect(isSafeHttpUrl('ftp://example.com')).toBe(false);
    expect(isSafeHttpUrl('//example.com')).toBe(false);
    expect(isSafeHttpUrl('example.com')).toBe(false);
    expect(isSafeHttpUrl('')).toBe(false);
    expect(isSafeHttpUrl(null)).toBe(false);
    expect(isSafeHttpUrl(undefined)).toBe(false);
  });
});

describe('normalizedJobSchema — url chỉ http(s) (ADR-054)', () => {
  const base = {
    source: 'remoteok' as const,
    externalId: 'x-1',
    title: 'Dev',
    description: 'JD',
  };

  it('chấp nhận url https bình thường', () => {
    expect(normalizedJobSchema.safeParse({ ...base, url: 'https://example.com' }).success).toBe(true);
  });

  it('từ chối javascript: dù new URL() coi là hợp lệ', () => {
    expect(normalizedJobSchema.safeParse({ ...base, url: 'javascript:alert(1)' }).success).toBe(false);
    expect(normalizedJobSchema.safeParse({ ...base, url: 'data:text/html,x' }).success).toBe(false);
  });
});
