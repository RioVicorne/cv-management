// Meta mua "gói việc" dùng client-side (ADR-223): mọi nơi user hết vé việc khi
// tạo CV (429 followup_credits_exhausted) đều có đường thoát 1-click sang trang
// Nạp việc — thay vì chỉ câu chữ "xem trang Giá cả" như trước.

export const TOPUP_EXHAUSTED_CODE = 'followup_credits_exhausted';
export const TOPUP_URL = '/nap-viec';

/** Error chuẩn mang kèm mã lỗi máy (ADR-037) để caller phân nhánh upsell. */
export function apiErrorWithCode(message: string, code?: string): Error & { code?: string } {
  const err = new Error(message) as Error & { code?: string };
  if (code) err.code = code;
  return err;
}

/** Nút action chuẩn cho sonner toast hết vé — "Nạp việc" → /nap-viec. */
export function topupToastAction(): { label: string; onClick: () => void } {
  return {
    label: 'Nạp việc',
    onClick: () => {
      window.location.href = TOPUP_URL;
    },
  };
}
