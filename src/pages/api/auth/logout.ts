import type { APIRoute } from 'astro';
import { getEnv } from '../../../lib/env';
import { deleteSession, SESSION_COOKIE } from '../../../lib/auth/session';

export const POST: APIRoute = async ({ cookies, locals, redirect }) => {
  const env = getEnv(locals);
  await deleteSession(env.DB, cookies.get(SESSION_COOKIE)?.value);
  cookies.delete(SESSION_COOKIE, { path: '/' });
  return redirect('/', 302);
};
