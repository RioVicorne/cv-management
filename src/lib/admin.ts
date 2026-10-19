// ADR-045: cổng trang quản trị /admin theo allowlist email qua biến môi trường
// ADMIN_EMAILS (secret, phân tách bằng dấu phẩy). Không thêm cột role vào users —
// admin là người vận hành hệ thống, khai báo khi deploy; bỏ trống = tắt hoàn toàn
// trang /admin (404 với mọi người, không lộ sự tồn tại của route).

export function adminEmails(env: { ADMIN_EMAILS?: string }): string[] {
  return (env.ADMIN_EMAILS ?? '')
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
}

export function isAdminEmail(env: { ADMIN_EMAILS?: string }, email: string | null | undefined): boolean {
  const normalized = email?.trim().toLowerCase() ?? '';
  return normalized.length > 0 && adminEmails(env).includes(normalized);
}
