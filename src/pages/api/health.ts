import type { APIRoute } from 'astro';
import { getEnv } from '../../lib/env';

// Health check: xác nhận Worker chạy và bindings D1/R2 truy cập được.
export const GET: APIRoute = async ({ locals }) => {
  const env = getEnv(locals);
  const checks: Record<string, string> = {
    environment: env.ENVIRONMENT ?? 'unknown',
  };
  try {
    const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM sqlite_master').first<{ n: number }>();
    checks.d1 = row ? 'ok' : 'empty';
  } catch {
    checks.d1 = 'unavailable';
  }
  try {
    await env.STORAGE.head('healthcheck-probe');
    checks.r2 = 'ok';
  } catch {
    checks.r2 = 'unavailable';
  }
  return Response.json({ status: 'ok', checks, time: new Date().toISOString() });
};
