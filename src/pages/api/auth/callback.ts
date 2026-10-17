import type { APIRoute } from 'astro';
import { getEnv, isLocal } from '@/lib/env';
import { exchangeCode } from '@/lib/auth/google';
import { requireGoogleConfig, sanitizeRedirect, STATE_COOKIE } from '@/lib/auth/index';
import { verifyStateToken } from '@/lib/auth/state';
import { createSession, SESSION_COOKIE, sessionCookieOptions } from '@/lib/auth/session';

export const GET: APIRoute = async ({ cookies, url, locals, redirect }) => {
  const env = getEnv(locals);

  const oauthError = url.searchParams.get('error');
  if (oauthError) {
    return redirect(`/?auth_error=${encodeURIComponent(oauthError)}`);
  }

  const code = url.searchParams.get('code');
  const stateFromQuery = url.searchParams.get('state');
  const stateFromCookie = cookies.get(STATE_COOKIE)?.value;

  if (!code || !stateFromQuery || !stateFromCookie || stateFromQuery !== stateFromCookie) {
    return redirect('/?auth_error=state_mismatch');
  }

  let config;
  try {
    config = requireGoogleConfig(env);
  } catch (err) {
    return new Response((err as Error).message, { status: 500 });
  }

  const verified = await verifyStateToken(config.authSecret, stateFromQuery);
  if (!verified) {
    return redirect('/?auth_error=state_invalid');
  }

  let profile;
  try {
    profile = await exchangeCode({
      clientId: config.clientId,
      clientSecret: config.clientSecret,
      code,
      redirectUri: `${url.origin}/api/auth/callback`,
    });
  } catch (err) {
    console.error('[auth] token exchange failed:', err);
    return redirect('/?auth_error=exchange_failed');
  }

  // upsert theo google_sub
  const row = await env.DB.prepare(
    `INSERT INTO users (id, google_sub, email, name, avatar_url)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(google_sub) DO UPDATE SET
       email = excluded.email, name = excluded.name, avatar_url = excluded.avatar_url
     RETURNING id, onboarded`
  )
    .bind(
      crypto.randomUUID(),
      profile.sub,
      profile.email,
      profile.name,
      profile.picture
    )
    .first<{ id: string; onboarded: number }>();

  if (!row) return redirect('/?auth_error=user_upsert_failed');

  const sessionId = await createSession(env.DB, row.id);
  cookies.set(SESSION_COOKIE, sessionId, sessionCookieOptions(env));
  cookies.delete(STATE_COOKIE, { path: '/' });

  // User chưa onboarding (ADR-015) → ép qua form /onboarding, giữ target gốc trong ?next
  const target = sanitizeRedirect(verified.redirect);
  if (!row.onboarded) {
    return redirect(`/onboarding?next=${encodeURIComponent(target)}`);
  }
  return redirect(target);
};
