// ADR-045/046 (sửa bởi ADR-047): cổng trang quản trị /admin CHỈ còn một đường vào
// duy nhất — đăng nhập riêng username/mật khẩu tại /admin/login, cấp cookie phiên
// `cvm_admin` ký HMAC. Phiên đăng nhập user thường (Google/GitHub/email) KHÔNG bao
// giờ mở được /admin, kể cả khi email trùng người vận hành — không còn allowlist
// ADMIN_EMAILS. Bỏ trống ADMIN_PASSWORD_HASH = không đăng nhập được = console tắt.

import { verifyAdminSession } from '@/lib/auth/admin-session';

export interface AdminAccessEnv {
  ADMIN_USERNAME?: string;
  ADMIN_PASSWORD_HASH?: string;
  AUTH_SECRET?: string;
}

/**
 * Một request có quyền truy cập console /admin hay không (ADR-047):
 * duy nhất qua cookie phiên quản trị `cvm_admin` hợp lệ.
 */
export async function hasAdminAccess(
  env: AdminAccessEnv,
  adminCookie: string | null | undefined
): Promise<boolean> {
  return !!(adminCookie && (await verifyAdminSession(env.AUTH_SECRET ?? '', adminCookie)));
}

/** Chuẩn bị từ khóa tìm kiếm cho LIKE: thoát % _ \ và bao wildcard (dùng kèm ESCAPE '\'). */
export function likePattern(needle: string): string {
  return `%${needle.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** Đọc & kẹp số trang (bắt đầu từ 1) từ search params. */
export function pageParam(value: string | null): number {
  const n = Number(value ?? '1');
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
}

export interface Pagination {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  offset: number;
}

export function paginationOf(page: number, total: number, pageSize = 25): Pagination {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  return { page: safePage, pageSize, total, totalPages, offset: (safePage - 1) * pageSize };
}

/** Giữ các tham số lọc khi đổi trang: ?q=..&source=..&page=N */
export function pageUrl(path: string, params: Record<string, string | undefined>, page: number): string {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) sp.set(key, value);
  }
  if (page > 1) sp.set('page', String(page));
  const qs = sp.toString();
  return qs ? `${path}?${qs}` : path;
}
