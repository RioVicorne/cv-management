import type { APIRoute } from 'astro';
import { getEnv, isLocal } from '@/lib/env';
import { buildAuthUrl } from '@/lib/auth/google';
import { requireGoogleConfig, sanitizeRedirect, STATE_COOKIE } from '@/lib/auth/index';
import { createStateToken } from '@/lib/auth/state';
import { allowAuthAttempt } from '@/lib/auth/rate-limit';

export const GET: APIRoute = async ({ cookies, url, locals, redirect, request }) => {
  const env = getEnv(locals);
  // ADR-058: mọi lượt đăng nhập (kể cả OAuth) đều qua rate limit theo IP
  if (!(await allowAuthAttempt(env.DB, 'oauth-start', request, 20))) {
    return redirect('/login?error=rate_limited');
  }
  let config;
  try {
    config = requireGoogleConfig(env);
  } catch (err) {
    console.error('[auth] Google OAuth is not configured:', err);
    return redirect('/login?error=google_unconfigured');
  }

  const redirectTarget = sanitizeRedirect(url.searchParams.get('redirect'));
  const state = await createStateToken(config.authSecret, redirectTarget);

  cookies.set(STATE_COOKIE, state, {
    path: '/',
    httpOnly: true,
    secure: !isLocal(env),
    sameSite: 'lax',
    maxAge: 600,
  });

  const callbackUri = `${url.origin}/api/auth/callback`;
  return redirect(buildAuthUrl({ clientId: config.clientId, redirectUri: callbackUri, state }), 302);
};
