// Đọc body request dạng form-encoded HOẶC JSON (ADR-089) — client OAuth chuẩn
// gửi form (RFC 6749), nhưng Inspector/tool test hay dùng JSON; nhận cả hai,
// mọi giá trị về string như form.

export async function readFormOrJsonBody(request: Request): Promise<Record<string, string>> {
  const contentType = request.headers.get('content-type') ?? '';
  try {
    if (contentType.includes('application/json')) {
      const raw = (await request.json()) as Record<string, unknown>;
      const out: Record<string, string> = {};
      for (const [key, value] of Object.entries(raw)) {
        if (typeof value === 'string') out[key] = value;
        else if (typeof value === 'number' || typeof value === 'boolean') out[key] = String(value);
      }
      return out;
    }
    const form = await request.formData();
    const out: Record<string, string> = {};
    for (const [key, value] of form.entries()) out[key] = typeof value === 'string' ? value : value.name;
    return out;
  } catch {
    return {};
  }
}
