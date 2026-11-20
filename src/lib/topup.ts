// Meta mua "gói credit" dùng client-side (ADR-223, route /upgrade từ ADR-235):
// mọi nơi user hết credit AI khi tạo/quét (429 credits_exhausted — mã thống
// nhất toàn app từ ADR-285) đều có đường thoát 1-click sang trang Nâng cấp —
// thay vì chỉ câu chữ "xem trang Giá cả" như trước.

export const TOPUP_EXHAUSTED_CODE = 'credits_exhausted';
export const TOPUP_URL = '/upgrade';

/** Error chuẩn mang kèm mã lỗi máy (ADR-037) để caller phân nhánh upsell. */
export function apiErrorWithCode(message: string, code?: string): Error & { code?: string } {
  const err = new Error(message) as Error & { code?: string };
  if (code) err.code = code;
  return err;
}

/** Nút action chuẩn cho sonner toast hết vé — "Nâng cấp" → /upgrade (ADR-235). */
export function topupToastAction(): { label: string; onClick: () => void } {
  return {
    label: 'Nâng cấp',
    onClick: () => {
      window.location.href = TOPUP_URL;
    },
  };
}
