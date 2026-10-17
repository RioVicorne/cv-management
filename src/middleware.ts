import { defineMiddleware } from 'astro:middleware';
import { getEnv } from '@/lib/env';
import { getSessionUser, SESSION_COOKIE } from '@/lib/auth/session';

// Route riêng tư: chưa đăng nhập → bắt đăng nhập (ADR-006). /onboarding nằm đây
// để khách vãng lai không vào được form.
const PRIVATE_PREFIXES = ['/dashboard', '/upload', '/cv/', '/profiles', '/onboarding'];
// Route ép onboarding (ADR-015): đã đăng nhập mà chưa điền form thì đẩy về /onboarding.
// KHÔNG chứa /onboarding (tránh vòng lặp redirect); /api/* không khớp prefix nào trong
// cả hai danh sách nên API route tự kiểm tra requireUser.
const FORCE_ONBOARDING_PREFIXES = ['/dashboard', '/upload', '/cv/', '/profiles'];

export const onRequest = defineMiddleware(async (context, next) => {
  const env = getEnv(context.locals);
  const user = await getSessionUser(env.DB, context.cookies.get(SESSION_COOKIE)?.value);
  context.locals.user = user ?? undefined;

  const path = context.url.pathname;
  const isPrivate = PRIVATE_PREFIXES.some((p) => path.startsWith(p));
  if (isPrivate && !user) {
    return context.redirect(`/api/auth/login?redirect=${encodeURIComponent(path)}`);
  }

  if (user) {
    if (!user.onboarded) {
      const needsOnboarding = FORCE_ONBOARDING_PREFIXES.some((p) => path.startsWith(p));
      if (needsOnboarding) {
        return context.redirect(`/onboarding?next=${encodeURIComponent(path)}`);
      }
    } else if (path.startsWith('/onboarding')) {
      // đã điền xong thì không cho vào form onboarding lần nữa
      return context.redirect('/dashboard');
    }
  }

  return next();
});
