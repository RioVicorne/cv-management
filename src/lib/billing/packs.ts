// Gói credit bán trên /pricing (ADR-198, pricing.md P1 §3; đơn vị credit chung
// từ ADR-285). Giá đặt trong wrangler
// vars (SEPAY_PACK_10_VND / SEPAY_PACK_25_VND) để owner duyệt giá xong chỉ cần
// đổi var + bật BILLING_ENABLED, không sửa code. Placeholder mặc định 99k/199k
// theo hướng biz-sustain — CHƯA được duyệt: BILLING_ENABLED=false ẩn nút mua.

export interface CreditPack {
  id: string;
  /** Số credit cộng vào tài khoản khi đơn được thanh toán (ADR-285). */
  credits: number;
  title: string;
  tagline: string;
  amountVnd: number;
}

const DEFAULT_PACK_10_VND = 99_000;
const DEFAULT_PACK_25_VND = 199_000;

function readAmountVnd(raw: string | undefined, fallback: number): number {
  // F20 (ADR-212): strict — chỉ chuỗi toàn CHỮ SỐ, kèm biên sanity. parseInt cũ
  // cắt âm thầm '99.000'/'199,000' (thói quen VN) thành 99/199đ rồi cả chuỗi
  // tạo-đơn → QR → đối soát cùng bán rẻ đúng giá sai đó.
  const t = (raw ?? '').trim();
  const n = /^\d+$/.test(t) ? Number(t) : NaN;
  return Number.isFinite(n) && n >= 10_000 && n <= 100_000_000 ? n : fallback;
}

/** Bán hàng bật/tắt bằng var BILLING_ENABLED ('true'/'1') — giá chốt xong mới bật. */
export function billingEnabled(env: { BILLING_ENABLED?: string }): boolean {
  const v = (env.BILLING_ENABLED ?? '').trim().toLowerCase();
  return v === 'true' || v === '1';
}

export function listPacks(env: { SEPAY_PACK_10_VND?: string; SEPAY_PACK_25_VND?: string }): CreditPack[] {
  const pack10 = readAmountVnd(env.SEPAY_PACK_10_VND, DEFAULT_PACK_10_VND);
  const pack25 = readAmountVnd(env.SEPAY_PACK_25_VND, DEFAULT_PACK_25_VND);
  return [
    {
      id: 'pack_10',
      credits: 10,
      title: 'Gói 10 credit',
      tagline: 'Đúng cho đợt săn việc chủ lực',
      amountVnd: pack10,
    },
    {
      id: 'pack_25',
      credits: 25,
      title: 'Gói 25 credit',
      tagline: 'Tiết kiệm hơn cho hành trình dài',
      amountVnd: pack25,
    },
  ];
}

export function getPack(env: { SEPAY_PACK_10_VND?: string; SEPAY_PACK_25_VND?: string }, packId: string): CreditPack | null {
  return listPacks(env).find((p) => p.id === packId) ?? null;
}

/** Đơn giá mỗi credit (chia chính xác đến đồng) — hiển thị "9.900đ/credit".
 *  UX-07 (audit run-4): bản cũ Math.round tới nghìn làm tròn LÊN đơn giá hiển thị
 *  (99.000/10 = 9.900 → lại hiện 10.000; 199.000/25 = 7.960 → 8.000) — chính doc
 *  cũ của hàm ghi "9.900đ/việc" mà code không làm vậy. Đơn giá hiển thị không
 *  được cao hơn phép chia thật. */
export function perCreditVnd(pack: CreditPack): number {
  return Math.round(pack.amountVnd / pack.credits);
}
