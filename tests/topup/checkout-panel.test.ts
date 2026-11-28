// Hồi quy ADR-356: lần render đầu của CheckoutPanel chỉ phụ thuộc PROPS (mốc
// `serverNow` của server), KHÔNG gọi Date.now() — server và trình duyệt lúc
// hydrate ra cùng một chữ đếm ngược, mức thanh, nút hủy. Trước khi sửa:
// `useState(() => Date.now())` → hai bên lệch nhau → React báo lỗi hydration và
// vẽ lại cả panel thanh toán.
// Chạy node (không DOM) → kiểm SSR bằng renderToString; hydration thật do
// harness browser đo riêng (~/audits/cv-match/upgrade-v2-2026-11-26/work).
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import CheckoutPanel from '@/components/topup/CheckoutPanel';
import type { CheckoutOrderStatus } from '@/components/checkout/CheckoutStatus';

const T0 = Date.parse('2026-11-28T12:00:00Z');
/** D1 datetime('now') là UTC dạng "YYYY-MM-DD HH:MM:SS" (cách trắng). */
const d1Utc = (ms: number) => new Date(ms).toISOString().replace('T', ' ').slice(0, 19);

const order = (status: CheckoutOrderStatus, expiresInMs: number, paidAt: string | null = null) => ({
  code: 'VNHTEST1',
  packTitle: 'Gói 10 Job',
  credits: 10,
  amountVnd: 99000,
  amountLabel: '99.000 ₫',
  status,
  paidAt,
  expiresAt: d1Utc(T0 + expiresInMs),
});

const render = (serverNow: number, o: ReturnType<typeof order>) =>
  renderToString(
    createElement(CheckoutPanel, {
      order: o,
      bankName: 'BIDV',
      bankAccount: '0000000001',
      accountName: 'CONG TY A',
      serverNow,
    }),
  );

describe('CheckoutPanel — lần render đầu theo mốc server (ADR-356)', () => {
  it('chữ đếm ngược, aria-valuenow và mức thanh tính từ serverNow', () => {
    const o = order('pending', 299_000); // hết hạn lúc T0 + 4:59
    const fresh = render(T0, o);
    expect(fresh).toContain('>04:59<');
    expect(fresh).toContain('aria-valuenow="299"');
    expect(fresh).toContain(`scaleX(${299_000 / 300_000})`);

    // Cùng đơn, server render muộn hơn 100 giây → còn 3:19
    const later = render(T0 + 100_000, o);
    expect(later).toContain('>03:19<');
    expect(later).toContain('aria-valuenow="199"');
    expect(later).toContain(`scaleX(${199_000 / 300_000})`);
  });

  it('không đọc đồng hồ máy khi render — server render rồi 100 giây sau mới hydrate vẫn ra cùng HTML', () => {
    const o = order('pending', 299_000);
    vi.useFakeTimers();
    try {
      vi.setSystemTime(T0); // server render HTML lúc T0
      const serverHtml = render(T0, o);
      vi.setSystemTime(T0 + 100_000); // trình duyệt chậm 100 giây mới hydrate
      const clientHtml = render(T0, o);
      expect(clientHtml).toBe(serverHtml);
    } finally {
      vi.useRealTimers();
    }
  });

  it('đơn đã quá hạn theo mốc server → không có QR, không có nút hủy', () => {
    const html = render(T0 + 400_000, order('pending', 300_000));
    expect(html).not.toContain('Quét QR để thanh toán');
    expect(html).not.toContain('Hủy đơn thanh toán');
    expect(html).not.toContain('Thời gian giữ đơn');
  });

  it('đơn đã trả tiền → không có đếm ngược, có dòng Thời điểm', () => {
    const html = render(T0, order('paid', 300_000, d1Utc(T0)));
    expect(html).not.toContain('Thời gian giữ đơn');
    expect(html).not.toContain('Hủy đơn thanh toán');
    expect(html).toContain('Thời điểm');
  });
});
