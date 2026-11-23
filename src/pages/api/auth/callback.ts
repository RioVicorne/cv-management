import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { exchangeCode } from '@/lib/auth/google';
import { requireGoogleConfig, sanitizeRedirect, STATE_COOKIE } from '@/lib/auth/index';
import { timingSafeEqualString } from '@/lib/auth/codec';
import { verifyStateToken } from '@/lib/auth/state';
import { signInOAuth, type OAuthIdentity, type OAuthSignIn } from '@/lib/auth/identity';
import { createPendingOAuthToken, establishSession, OAUTH_PENDING_COOKIE, pendingOAuthCookieOptions } from '@/lib/auth/oauth-consent';
import { allowAuthAttempt } from '@/lib/auth/rate-limit';
import { effectiveOrigin } from '@/lib/api';

export const GET: APIRoute = async ({ cookies, url, locals, redirect, request }) => {
  const env = getEnv(locals);
  // ADR-058: callback OAuth chạm DB (resolveOAuthUser) — giới hạn theo IP chống dập
  if (!(await allowAuthAttempt(env.DB, 'oauth-callback', request, 20))) {
    return redirect('/login?error=rate_limited');
  }

  const oauthError = url.searchParams.get('error');
  if (oauthError) {
    cookies.delete(STATE_COOKIE, { path: '/' });
    return redirect(`/login?error=${encodeURIComponent(oauthError)}`);
  }

  const code = url.searchParams.get('code');
  const stateFromQuery = url.searchParams.get('state');
  const stateFromCookie = cookies.get(STATE_COOKIE)?.value;

  if (!code || !stateFromQuery || !stateFromCookie || !timingSafeEqualString(stateFromQuery, stateFromCookie)) {
    cookies.delete(STATE_COOKIE, { path: '/' });
    return redirect('/login?error=state_mismatch');
  }

  let config;
  try {
    config = requireGoogleConfig(env);
  } catch (err) {
    // Không trả message lỗi cấu hình ra response — tránh dò được secret nào đang thiếu
    // (cùng pattern `github_unconfigured` của GitHub callback).
    console.error('[auth] Google OAuth is not configured:', err);
    return redirect('/login?error=google_unconfigured');
  }

  const verified = await verifyStateToken(config.authSecret, stateFromQuery);
  if (!verified) {
    return redirect('/login?error=state_invalid');
  }

  let profile;
  try {
    profile = await exchangeCode({
      clientId: config.clientId,
      clientSecret: config.clientSecret,
      code,
      redirectUri: `${effectiveOrigin(request, url)}/api/auth/callback`,
    });
  } catch (err) {
    console.error('[auth] token exchange failed:', err);
    cookies.delete(STATE_COOKIE, { path: '/' });
    return redirect('/login?error=exchange_failed');
  }

  const identity: OAuthIdentity = {
    provider: 'google',
    subject: profile.sub,
    email: profile.email,
    name: profile.name,
    avatarUrl: profile.picture,
  };
  let outcome: OAuthSignIn;
  try {
    // ADR-347: callback KHÔNG tạo tài khoản mới. consentGranted=false → hồ sơ của
    // người chưa có tài khoản trả 'needs_consent' và được giữ tạm trong cookie ký,
    // chờ họ đồng ý ở /consent; user cũ (identity đã gắn) đăng nhập thẳng như cũ.
    outcome = await signInOAuth(env.DB, identity, false);
  } catch (err) {
    console.error('[auth] Google identity resolution failed:', err);
    cookies.delete(STATE_COOKIE, { path: '/' });
    return redirect('/login?error=account_conflict');
  }
  if (outcome.kind === 'conflict') {
    cookies.delete(STATE_COOKIE, { path: '/' });
    return redirect('/login?error=account_conflict');
  }
  if (outcome.kind === 'needs_consent') {
    try {
      const pending = await createPendingOAuthToken(config.authSecret, {
        identity,
        redirect: sanitizeRedirect(verified.redirect),
      });
      cookies.set(OAUTH_PENDING_COOKIE, pending, pendingOAuthCookieOptions(env));
    } catch (err) {
      // Không giữ được hồ sơ tạm → /consent không có cookie hợp lệ sẽ đưa về /login
      console.error('[auth] Google pending-consent token failed:', err);
    }
    cookies.delete(STATE_COOKIE, { path: '/' });
    return redirect('/consent');
  }
  cookies.delete(STATE_COOKIE, { path: '/' });
  // User chưa onboarding (ADR-041, wallet-first) → establishSession về /wallet, giữ target gốc trong ?next
  return redirect(await establishSession(env, cookies, outcome, sanitizeRedirect(verified.redirect)));
};
