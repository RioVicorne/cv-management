import type { APIRoute } from 'astro';
import { getEnv, isLocal } from '@/lib/env';
import { buildGithubAuthUrl } from '@/lib/auth/github';
import { requireGithubConfig, sanitizeRedirect } from '@/lib/auth/index';
import { createStateToken } from '@/lib/auth/state';

const GITHUB_STATE_COOKIE = 'cvm_github_state';

export const GET: APIRoute = async ({ cookies, url, locals, redirect }) => {
  const env = getEnv(locals);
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
      redirectUri: `${url.origin}/api/auth/github/callback`,
      state,
    }),
    302
  );
};
