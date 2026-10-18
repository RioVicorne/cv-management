export { cn } from "cn";

// Tên hiển thị: dùng users.name nếu đã có (OAuth profile hoặc form onboarding);
// chưa có (đăng ký email chưa đi onboarding) thì suy từ phần local của email —
// "khoa.tran98" → "Khoa Tran". Không bao giờ ghi ngược xuống DB: chỉ là lớp hiển thị.
export function displayName(name: string | null | undefined, email: string): string {
  const trimmed = name?.trim();
  if (trimmed) return trimmed;
  const local = email.split('@')[0]?.split('+')[0] ?? '';
  const words = local
    .split(/[._-]+/)
    .map((w) => w.replace(/^\d+|\d+$/g, ''))
    .filter(Boolean)
    .slice(0, 4)
    .map((w) => w[0].toUpperCase() + w.slice(1));
  return words.length ? words.join(' ') : 'Người dùng';
}
