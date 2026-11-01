import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { exchangeCode } from '@/lib/auth/google';
import { requireGoogleConfig, sanitizeRedirect, STATE_COOKIE } from '@/lib/auth/index';
import { timingSafeEqualString } from '@/lib/auth/codec';
import { verifyStateToken } from '@/lib/auth/state';
import { resolveOAuthUser } from '@/lib/auth/identity';
import { createSession, SESSION_COOKIE, sessionCookieOptions } from '@/lib/auth/session';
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

  let row;
  try {
    row = await resolveOAuthUser(env.DB, {
      provider: 'google',
      subject: profile.sub,
      email: profile.email,
      name: profile.name,
      avatarUrl: profile.picture,
    });
  } catch (err) {
    console.error('[auth] Google identity resolution failed:', err);
    cookies.delete(STATE_COOKIE, { path: '/' });
    return redirect('/login?error=account_conflict');
  }
  if (!row) {
    cookies.delete(STATE_COOKIE, { path: '/' });
    return redirect('/login?error=account_conflict');
  }

  const sessionId = await createSession(env.DB, row.id);
  if (!sessionId) {
    // ADR-153: tài khoản bị khóa — không bao giờ đặt cookie phiên
    cookies.delete(STATE_COOKIE, { path: '/' });
    return redirect('/login?error=account_locked');
  }
  cookies.set(SESSION_COOKIE, sessionId, sessionCookieOptions(env));
  cookies.delete(STATE_COOKIE, { path: '/' });

  // User chưa onboarding (ADR-041, wallet-first) → về /wallet điền Hồ sơ cơ bản, giữ target gốc trong ?next
  const target = sanitizeRedirect(verified.redirect);
  if (!row.onboarded) {
    return redirect(`/wallet?next=${encodeURIComponent(target)}`);
  }
  return redirect(target);
};
