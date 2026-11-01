import { describe, expect, it } from 'vitest';
import { likePattern, pageParam, pageUrl, paginationOf } from './admin/index';

describe('likePattern', () => {
  it('thoát wildcard và bao % cho LIKE', () => {
    expect(likePattern('react')).toBe('%react%');
    expect(likePattern('50%_off\\')).toBe('%50\\%\\_off\\\\%');
  });
});

describe('pageParam', () => {
  it('chấp nhận số trang hợp lệ và ép về 1 khi rác/âm', () => {
    expect(pageParam('3')).toBe(3);
    expect(pageParam(null)).toBe(1);
    expect(pageParam('abc')).toBe(1);
    expect(pageParam('-5')).toBe(1);
  });
});

describe('paginationOf', () => {
  it('tính offset và kẹp trang cuối', () => {
    expect(paginationOf(1, 60)).toMatchObject({ page: 1, totalPages: 3, offset: 0 });
    expect(paginationOf(99, 60)).toMatchObject({ page: 3, offset: 50 });
    expect(paginationOf(2, 0)).toMatchObject({ page: 1, totalPages: 1, offset: 0 });
  });
});

describe('pageUrl', () => {
  it('giữ tham số lọc và chỉ thêm page khi > 1', () => {
    expect(pageUrl('/admin/jobs', { q: 'react', source: undefined }, 1)).toBe('/admin/jobs?q=react');
    expect(pageUrl('/admin/jobs', { q: 'react', source: 'vlance' }, 3)).toBe('/admin/jobs?q=react&source=vlance&page=3');
    expect(pageUrl('/admin/users', {}, 1)).toBe('/admin/users');
  });
});
