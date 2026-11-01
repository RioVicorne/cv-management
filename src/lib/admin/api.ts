// Shared guard cho API quản trị (ADR-153): 2 lớp — cookie phiên cvm_admin
// (check ở backend, không tin client) + assertSameOrigin cho route mutating
// (ADR-037). Trả null khi ĐƯỢC qua, hoặc Response để route return ngay.

import { apiError, apiUnauthorized, assertSameOrigin } from '@/lib/api';
import { hasAdminAccess } from '@/lib/admin/index';

export interface AdminApiEnv {
  ADMIN_USERNAME?: string;
  ADMIN_PASSWORD_HASH?: string;
  AUTH_SECRET?: string;
}

export async function adminApiGuard(
  env: AdminApiEnv,
  adminCookie: string | null | undefined,
  request: Request,
  url: URL
): Promise<Response | null> {
  if (!(await hasAdminAccess(env, adminCookie))) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) {
    return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ (origin).');
  }
  return null;
}

/** Actor ghi audit: username quản trị duy nhất từ env (cookie HMAC không mang tên). */
export function adminActor(env: { ADMIN_USERNAME?: string }): string {
  return env.ADMIN_USERNAME?.trim() || 'admin';
}
