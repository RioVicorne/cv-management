// Envelope chuẩn cho API JSON (ADR-037): { error: <mã máy>, message?: <câu tiếng Việt
// hiển thị cho người dùng>, ...extra }. Client luôn hiển thị `message ?? error`.
// Route mutating (POST/PATCH/DELETE) xác thực bằng session đều phải assertSameOrigin —
// trừ route xác thực bằng token ops (jobs/sync) vì curl/tool không có Origin.

export interface ApiErrorBody {
  error: string;
  message?: string;
  [key: string]: unknown;
}

export function apiError(status: number, code: string, message?: string, extra?: Record<string, unknown>): Response {
  const body: ApiErrorBody = { error: code, ...(message ? { message } : {}), ...(extra ?? {}) };
  return Response.json(body, { status });
}

/** 401 thống nhất toàn API — trước đây mỗi route một câu riêng (review P2-2). */
export function apiUnauthorized(): Response {
  return apiError(401, 'unauthorized');
}

/** Origin như app thấy được, tính cả reverse proxy dev (cloudflared quick tunnel
 *  ADR-123): TLS kết thúc ở edge nên url luôn http:// dù trình duyệt ở https://
 *  và Origin header khai https:// — nếu so thẳng là toàn POST bị 403 oan.
 *  Dựa X-Forwarded-Proto do cloudflared gắn; DEV-only vì prod (Workers) nhận
 *  URL đúng scheme sẵn, còn header này client tự gắn được nên không tin ở prod. */
export function effectiveOrigin(request: Request, url: URL): string {
  if (import.meta.env.DEV && url.protocol === 'http:' && request.headers.get('x-forwarded-proto') === 'https') {
    return `https://${url.host}`;
  }
  return url.origin;
}

/** Chặn POST/PATCH/DELETE cross-site (CSRF lớp 2, cạnh SameSite=Lax của cookie session). */
export function assertSameOrigin(request: Request, url: URL): boolean {
  return request.headers.get('origin') === effectiveOrigin(request, url);
}

export type JsonParseResult<T> = { ok: true; body: T } | { ok: false; response: Response };

/** Parse body JSON an toàn; lỗi → response 400 theo envelope, route chỉ việc return. */
export async function parseJsonBody<T>(request: Request): Promise<JsonParseResult<T>> {
  try {
    return { ok: true, body: (await request.json()) as T };
  } catch {
    return { ok: false, response: apiError(400, 'invalid_json', 'Body phải là JSON hợp lệ.') };
  }
}

// CORS cho endpoint OAuth công khai (ADR-089): client browser (claude.ai connector,
// MCP Inspector ở localhost...) đổi token ĐỀN TRỰC TIẾP từ trình duyệt → cần preflight
// OPTIONS + header Allow-Origin trên mọi response. An toàn vì 2 endpoint này không
// dùng cookie session — bảo mật nằm ở PKCE + code single-use, không ở same-origin.
export const PUBLIC_POST_CORS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'content-type, authorization',
  'access-control-max-age': '86400',
};

/** Đáp preflight OPTIONS cho endpoint POST công khai. */
export function corsPreflight(): Response {
  return new Response(null, { status: 204, headers: PUBLIC_POST_CORS });
}

/** Gắn header CORS vào response thật (sau preflight, browser vẫn đòi header này). */
export function withCors(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(PUBLIC_POST_CORS)) headers.set(key, value);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
