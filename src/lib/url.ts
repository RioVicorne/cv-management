// Guard URL http(s) dùng chung (ADR-054) — schema ingest chặn từ nguồn vào, còn
// các chỗ render dùng thêm lớp này làm defense-in-depth cho row cũ tồn đọng.

/** true khi url là http/https tuyệt đối — mọi scheme khác (javascript:, data:…) đều sai. */
export function isSafeHttpUrl(url: string | null | undefined): boolean {
  return typeof url === 'string' && /^https?:\/\//i.test(url.trim());
}
