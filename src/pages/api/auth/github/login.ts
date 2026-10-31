import type { APIRoute } from 'astro';
import { getEnv, isLocal } from '@/lib/env';
import { buildGithubAuthUrl } from '@/lib/auth/github';
import { requireGithubConfig, sanitizeRedirect } from '@/lib/auth/index';
import { createStateToken } from '@/lib/auth/state';
import { allowAuthAttempt } from '@/lib/auth/rate-limit';
import { effectiveOrigin } from '@/lib/api';

const GITHUB_STATE_COOKIE = 'cvm_github_state';

export const GET: APIRoute = async ({ cookies, url, locals, redirect, request }) => {
  const env = getEnv(locals);
  // ADR-058: mọi lượt đăng nhập (kể cả OAuth) đều qua rate limit theo IP
  if (!(await allowAuthAttempt(env.DB, 'oauth-start', request, 20))) {
    return redirect('/login?error=rate_limited');
  }
  let config;
  try {
    config = requireGithubConfig(env);
  } catch (error) {
    console.error('[auth] GitHub OAuth is not configured:', error);
    return redirect('/login?error=github_unconfigured');
  }

  const state = await createStateToken(config.authSecret, sanitizeRedirect(url.searchParams.get('redirect')));
  cookies.set(GITHUB_STATE_COOKIE, state, {
    path: '/',
    httpOnly: true,
    secure: !isLocal(env),
    sameSite: 'lax',
    maxAge: 600,
  });
  return redirect(
    buildGithubAuthUrl({
      clientId: config.clientId,
      redirectUri: `${effectiveOrigin(request, url)}/api/auth/github/callback`,
      state,
    }),
    302
  );
};
