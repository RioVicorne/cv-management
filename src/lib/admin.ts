// ADR-045: cổng trang quản trị /admin theo allowlist email qua biến môi trường
// ADMIN_EMAILS (secret, phân tách bằng dấu phẩy). Không thêm cột role vào users —
// admin là người vận hành hệ thống, khai báo khi deploy; bỏ trống = tắt hoàn toàn
// trang /admin (404 với mọi người, không lộ sự tồn tại của route).
// ADR-046 bổ sung đường vào chính: đăng nhập riêng username/mật khẩu tại /admin/login
// (cookie cvm_admin HMAC) — ADMIN_EMAILS trở thành đường vào phụ.

import { verifyAdminSession } from '@/lib/auth/admin-session';

export function adminEmails(env: { ADMIN_EMAILS?: string }): string[] {
  return (env.ADMIN_EMAILS ?? '')
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
}

export function isAdminEmail(env: { ADMIN_EMAILS?: string }, email: string | null | undefined): boolean {
  const normalized = email?.trim().toLowerCase() ?? '';
  return normalized.length > 0 && adminEmails(env).includes(normalized);
}

export interface AdminAccessEnv {
  ADMIN_EMAILS?: string;
  ADMIN_USERNAME?: string;
  ADMIN_PASSWORD_HASH?: string;
  AUTH_SECRET?: string;
}

interface MaybeSessionUser {
  email: string;
}

/**
 * Một request có quyền truy cập console /admin hay không (ADR-045/046):
 * (a) cookie phiên quản trị `cvm_admin` hợp lệ — đăng nhập username/mật khẩu riêng;
 * (b) HOẶC user đang đăng nhập thường mà email nằm trong allowlist ADMIN_EMAILS.
 */
export async function hasAdminAccess(
  env: AdminAccessEnv,
  user: MaybeSessionUser | null | undefined,
  adminCookie: string | null | undefined
): Promise<boolean> {
  if (adminCookie && (await verifyAdminSession(env.AUTH_SECRET ?? '', adminCookie))) return true;
  return isAdminEmail(env, user?.email);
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
