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

/** Chặn POST/PATCH/DELETE cross-site (CSRF lớp 2, cạnh SameSite=Lax của cookie session). */
export function assertSameOrigin(request: Request, url: URL): boolean {
  return request.headers.get('origin') === url.origin;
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
