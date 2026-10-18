import { defineMiddleware } from 'astro:middleware';
import { getEnv } from '@/lib/env';
import { getSessionUser, SESSION_COOKIE } from '@/lib/auth/session';

// Route riêng tư: chưa đăng nhập → bắt đăng nhập (ADR-006). /onboarding nằm đây
// để khách vãng lai không vào được form. /profile là tiền tố của /profiles và
// giờ redirect sang /wallet (ADR-041) — giữ ở lại cho link cũ còn hoạt động.
const PRIVATE_PREFIXES = ['/dashboard', '/cv/', '/profile', '/profiles', '/onboarding', '/wallet'];
// Route ép onboarding (ADR-015): đã đăng nhập mà chưa điền form thì đẩy về /onboarding.
// KHÔNG chứa /onboarding (tránh vòng lặp redirect); /api/* không khớp prefix nào trong
// cả hai danh sách nên API route tự kiểm tra requireUser.
const FORCE_ONBOARDING_PREFIXES = ['/dashboard', '/cv/', '/profile', '/profiles', '/wallet'];

export const onRequest = defineMiddleware(async (context, next) => {
  const env = getEnv(context.locals);
  const user = await getSessionUser(env.DB, context.cookies.get(SESSION_COOKIE)?.value);
  context.locals.user = user ?? undefined;

  const path = context.url.pathname;
  const isPrivate = PRIVATE_PREFIXES.some((p) => path.startsWith(p));
  if (isPrivate && !user) {
    return context.redirect(`/login?redirect=${encodeURIComponent(path)}`);
  }

  // Chưa onboarding (ADR-015) → ép qua form. Đã onboarding thì VÀO LẠI /onboarding
  // được bất cứ lúc nào (ADR-028) — sau khi bỏ UI upload, form là lối tạo profile
  // thủ công duy nhất; hoàn tất lại chỉ tạo profile mới, không đè active profile.
  if (user && !user.onboarded) {
    const needsOnboarding = FORCE_ONBOARDING_PREFIXES.some((p) => path.startsWith(p));
    if (needsOnboarding) {
      return context.redirect(`/onboarding?next=${encodeURIComponent(path)}`);
    }
  }

  return next();
});
