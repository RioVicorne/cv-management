import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiUnauthorized } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';

// GET /api/nav-badges (ADR-080 → shell-first ADR-351): số badge sidebar —
// việc chờ quyết định + sự kiện 7 ngày tới. Trước đây query này chạy trong
// frontmatter Base.astro và chặn TTFB của MỌI trang authed; dời sang endpoint
// để shell trả ngay, nav tự fetch (span [data-nav-badge] + island MobileNav).
// Lỗi DB vẫn trả 0/0 (giữ tinh thần "layout không bao giờ 500 vì badge").
// GET xác thực session — không cần assertSameOrigin (ADR-037).
export const GET: APIRoute = async ({ locals }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  try {
    const env = getEnv(locals);
    const now = new Date();
    const todayKey = now.toISOString().slice(0, 10);
    const next7Key = new Date(now.getTime() + 7 * 86400000).toISOString().slice(0, 10);
    const row = await env.DB
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM matches m JOIN users u ON u.active_profile_id = m.profile_id
            WHERE u.id = ? AND NOT EXISTS (SELECT 1 FROM job_applications a WHERE a.user_id = ? AND a.job_id = m.job_id)) AS pending,
           (SELECT COUNT(*) FROM application_events WHERE user_id = ? AND done = 0 AND starts_at >= ? AND starts_at <= ?) AS upcoming`
      )
      .bind(user.id, user.id, user.id, todayKey, next7Key)
      .first<{ pending: number; upcoming: number }>();
    return Response.json({ pending: row?.pending ?? 0, upcoming: row?.upcoming ?? 0 });
  } catch {
    return Response.json({ pending: 0, upcoming: 0 });
  }
};
