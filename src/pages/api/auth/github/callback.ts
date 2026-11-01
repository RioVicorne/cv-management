import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { exchangeGithubCode } from '@/lib/auth/github';
import { requireGithubConfig, sanitizeRedirect } from '@/lib/auth/index';
import { verifyStateToken } from '@/lib/auth/state';
import { timingSafeEqualString } from '@/lib/auth/codec';
import { resolveOAuthUser } from '@/lib/auth/identity';
import { createSession, SESSION_COOKIE, sessionCookieOptions } from '@/lib/auth/session';
import { allowAuthAttempt } from '@/lib/auth/rate-limit';
import { effectiveOrigin } from '@/lib/api';

const GITHUB_STATE_COOKIE = 'cvm_github_state';

export const GET: APIRoute = async ({ cookies, url, locals, redirect, request }) => {
  const env = getEnv(locals);
  // ADR-058: callback OAuth chạm DB (resolveOAuthUser) — giới hạn theo IP chống dập
  if (!(await allowAuthAttempt(env.DB, 'oauth-callback', request, 20))) {
    return redirect('/login?error=rate_limited');
  }
  const providerError = url.searchParams.get('error');
  if (providerError) {
    cookies.delete(GITHUB_STATE_COOKIE, { path: '/' });
    return redirect('/login?error=github_cancelled');
  }

  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const cookieState = cookies.get(GITHUB_STATE_COOKIE)?.value;
  cookies.delete(GITHUB_STATE_COOKIE, { path: '/' });
  if (!code || !state || !cookieState || !timingSafeEqualString(state, cookieState)) {
    return redirect('/login?error=state_mismatch');
  }

  let config;
  try {
    config = requireGithubConfig(env);
  } catch {
    return redirect('/login?error=github_unconfigured');
  }
  const statePayload = await verifyStateToken(config.authSecret, state);
  if (!statePayload) return redirect('/login?error=state_invalid');

  try {
    const profile = await exchangeGithubCode({
      clientId: config.clientId,
      clientSecret: config.clientSecret,
      code,
      redirectUri: `${effectiveOrigin(request, url)}/api/auth/github/callback`,
    });
    const user = await resolveOAuthUser(env.DB, {
      provider: 'github',
      ...profile,
    });
    if (!user) return redirect('/login?error=account_conflict');

    const sessionId = await createSession(env.DB, user.id);
    if (!sessionId) return redirect('/login?error=account_locked'); // ADR-153: tài khoản bị khóa
    cookies.set(SESSION_COOKIE, sessionId, sessionCookieOptions(env));
    const target = sanitizeRedirect(statePayload.redirect);
    if (!user.onboarded) return redirect(`/wallet?next=${encodeURIComponent(target)}`);
    return redirect(target);
  } catch (error) {
    console.error('[auth] GitHub sign-in failed:', error);
    return redirect('/login?error=github_failed');
  }
};
