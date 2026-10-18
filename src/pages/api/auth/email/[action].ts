import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { handleEmailAction, type EmailAction } from '@/lib/auth/email-flow';

const ACTIONS = new Set<EmailAction>(['register', 'login', 'forgot', 'reset']);

export const POST: APIRoute = async ({ params, request, locals, cookies, url }) => {
  const action = params.action as EmailAction;
  if (!ACTIONS.has(action)) return Response.json({ error: 'Không tìm thấy thao tác.' }, { status: 404 });
  if (request.headers.get('origin') !== url.origin) {
    return Response.json({ error: 'Yêu cầu không hợp lệ.' }, { status: 403 });
  }
  if (!request.headers.get('content-type')?.includes('application/json')) {
    return Response.json({ error: 'Yêu cầu không hợp lệ.' }, { status: 415 });
  }
  let rawBody: string;
  let payload: Record<string, unknown>;
  try {
    rawBody = await request.text();
    if (rawBody.length > 10_000) return Response.json({ error: 'Yêu cầu quá lớn.' }, { status: 413 });
    payload = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return Response.json({ error: 'Dữ liệu không hợp lệ.' }, { status: 400 });
  }
  try {
    const result = await handleEmailAction({
      action,
      payload,
      request,
      env: getEnv(locals),
      cookies,
    });
    return Response.json(result.body, { status: result.status });
  } catch (error) {
    console.error(`[auth] email ${action} failed:`, error);
    return Response.json({ error: 'Không thể hoàn tất yêu cầu lúc này. Vui lòng thử lại sau.' }, { status: 503 });
  }
};
