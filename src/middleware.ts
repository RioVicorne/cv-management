import { defineMiddleware } from 'astro:middleware';
import { getEnv } from './lib/env';
import { getSessionUser, SESSION_COOKIE } from './lib/auth/session';

const PRIVATE_PREFIXES = ['/dashboard', '/upload', '/cv/', '/profiles'];

export const onRequest = defineMiddleware(async (context, next) => {
  const env = getEnv(context.locals);
  const user = await getSessionUser(env.DB, context.cookies.get(SESSION_COOKIE)?.value);
  context.locals.user = user ?? undefined;

  const path = context.url.pathname;
  const isPrivate = PRIVATE_PREFIXES.some((p) => path.startsWith(p));
  if (isPrivate && !user) {
    return context.redirect(`/api/auth/login?redirect=${encodeURIComponent(path)}`);
  }
  return next();
});
