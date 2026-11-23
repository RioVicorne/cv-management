import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { exchangeGithubCode } from '@/lib/auth/github';
import { requireGithubConfig, sanitizeRedirect } from '@/lib/auth/index';
import { verifyStateToken } from '@/lib/auth/state';
import { timingSafeEqualString } from '@/lib/auth/codec';
import { signInOAuth, type OAuthSignIn } from '@/lib/auth/identity';
import { createPendingOAuthToken, establishSession, OAUTH_PENDING_COOKIE, pendingOAuthCookieOptions } from '@/lib/auth/oauth-consent';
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
    const identity = { provider: 'github' as const, ...profile };
    // ADR-347: callback KHÔNG tạo tài khoản mới — hồ sơ của người chưa có tài khoản
    // trả 'needs_consent', giữ tạm trong cookie ký, chờ đồng ý ở /consent.
    const outcome: OAuthSignIn = await signInOAuth(env.DB, identity, false);
    if (outcome.kind === 'conflict') return redirect('/login?error=account_conflict');
    if (outcome.kind === 'needs_consent') {
      try {
        const pending = await createPendingOAuthToken(config.authSecret, {
          identity,
          redirect: sanitizeRedirect(statePayload.redirect),
        });
        cookies.set(OAUTH_PENDING_COOKIE, pending, pendingOAuthCookieOptions(env));
      } catch (error) {
        // Không giữ được hồ sơ tạm → /consent không có cookie hợp lệ sẽ đưa về /login
        console.error('[auth] GitHub pending-consent token failed:', error);
      }
      return redirect('/consent');
    }
    return redirect(await establishSession(env, cookies, outcome, sanitizeRedirect(statePayload.redirect)));
  } catch (error) {
    console.error('[auth] GitHub sign-in failed:', error);
    return redirect('/login?error=github_failed');
  }
};
