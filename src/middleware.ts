import { defineMiddleware } from 'astro:middleware';
import { getEnv } from '@/lib/env';
import { getSessionUser, SESSION_COOKIE } from '@/lib/auth/session';
import { isAdminEmail } from '@/lib/admin';
import { ADMIN_SESSION_COOKIE, verifyAdminSession } from '@/lib/auth/admin-session';

// Route riêng tư: chưa đăng nhập → bắt đăng nhập (ADR-006). /profile là tiền tố
// của /profiles và giờ redirect sang /wallet (ADR-041) — giữ ở lại cho link cũ
// còn hoạt động. ADR-044: /jobs (cả danh sách lẫn chi tiết) vào vùng riêng tư —
// việc làm là database ngầm, không còn trang public; danh sách redirect về /dashboard.
// /admin có nhánh riêng bên dưới (ADR-045/046) — KHÔNG nằm trong PRIVATE_PREFIXES.
const PRIVATE_PREFIXES = ['/dashboard', '/cv/', '/jobs', '/profile', '/profiles', '/wallet'];
// Route ép onboarding (ADR-041/044, wallet-first): đã đăng nhập mà chưa onboarded thì
// đẩy về /wallet điền Hồ sơ cơ bản. KHÔNG chứa /wallet (tránh vòng lặp redirect);
// /api/* không khớp prefix nào trong cả hai danh sách nên API route tự kiểm tra
// requireUser.
const FORCE_ONBOARDING_PREFIXES = ['/dashboard', '/cv/', '/jobs', '/profile', '/profiles'];

export const onRequest = defineMiddleware(async (context, next) => {
  const env = getEnv(context.locals);
  const user = await getSessionUser(env.DB, context.cookies.get(SESSION_COOKIE)?.value);
  context.locals.user = user ?? undefined;

  const path = context.url.pathname;

  // Khu quản trị /admin* (ADR-045/046): cookie phiên quản trị hợp lệ → qua;
  // user thường có email trong ADMIN_EMAILS → qua (đường vào phụ); guest →
  // /admin/login; user không quyền → 404 (không lộ console).
  if (path.startsWith('/admin')) {
    if (path === '/admin/login') return next();
    const adminCookie = context.cookies.get(ADMIN_SESSION_COOKIE)?.value;
    if (adminCookie && (await verifyAdminSession(env.AUTH_SECRET ?? '', adminCookie))) {
      context.locals.adminAuthed = true;
      return next();
    }
    if (user && isAdminEmail(env, user.email)) return next();
    if (!user) return context.redirect('/admin/login');
    return new Response(null, { status: 404 });
  }

  const isPrivate = PRIVATE_PREFIXES.some((p) => path.startsWith(p));
  if (isPrivate && !user) {
    return context.redirect(`/login?redirect=${encodeURIComponent(path)}`);
  }

  // Chưa onboarding (ADR-041, wallet-first) → ép về /wallet điền Hồ sơ cơ bản.
  if (user && !user.onboarded) {
    const needsOnboarding = FORCE_ONBOARDING_PREFIXES.some((p) => path.startsWith(p));
    if (needsOnboarding) {
      return context.redirect(`/wallet?next=${encodeURIComponent(path)}`);
    }
  }

  return next();
});
