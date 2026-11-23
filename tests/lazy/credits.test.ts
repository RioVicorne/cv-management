// Render smoke cho island shell-first (ADR-351): view render được với cả
// placeholder (trạng thái skeleton) lẫn data thật, không throw, đủ khung tĩnh
// và đúng số bone. Chạy node (không DOM) → chỉ kiểm tra SSR; geometry do
// harness browser đo riêng.
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LazyData } from '@/components/skeletons/LazyData';
import { BoneList } from '@/components/skeletons/Bone';
import { CreditsView, CREDITS_PLACEHOLDER } from '@/components/pages/credits/CreditsView';
import type { CreditsOverview } from '@/lib/credits-stats';

const count = (html: string, needle: string) => html.split(needle).length - 1;
/** Assert có/không có chuỗi — chỉ báo chuỗi thiếu thay vì dump cả HTML khi fail. */
const has = (html: string, ...needles: string[]) => {
  for (const n of needles) expect(count(html, n), `thiếu chuỗi: "${n}"`).toBeGreaterThan(0);
};
const lacks = (html: string, ...needles: string[]) => {
  for (const n of needles) expect(count(html, n), `không được có chuỗi: "${n}"`).toBe(0);
};

const FIXTURE: CreditsOverview = {
  balances: { credits: 19 },
  orders: [
    { code: 'VNHTEST1', packId: 'pack_10', credits: 10, amountVnd: 99000, status: 'pending', paidAt: null, createdAt: '2026-11-22 10:00:00' },
  ],
  monthUsage: [{ task: 'match', runs: 5 }],
};

describe('/credits — view shell-first (ADR-351)', () => {
  it('LazyData lúc chưa có data: SSR ra skeleton (placeholder) với mọi bone đang loading', () => {
    const html = renderToString(
      createElement(LazyData<CreditsOverview>, {
        endpoint: '/api/credits/overview',
        placeholder: CREDITS_PLACEHOLDER,
        children: (overview: CreditsOverview) =>
          createElement(CreditsView, { overview, canBuy: true, monthLabel: 'Tháng 11/2026' }),
      }),
    );
    const bones = count(html, 'data-bone=');
    expect(bones).toBeGreaterThan(0);
    // Mọi bone đều ở trạng thái loading + KHÔNG hiện chữ data giả ra ngoài lớp tàng hình
    expect(count(html, 'aria-busy="true"')).toBe(bones);
    has(html, 'Cách tính Job', 'Lịch sử giao dịch');
    // Chữ tĩnh của card không nằm trong bone
    has(html, 'Số dư Job AI', 'Lượt dùng theo tính năng');
  });

  it('View với data thật (hết loading): đủ nội dung, không còn bone loading', () => {
    const html = renderToString(
      createElement(
        BoneList,
        { loading: false },
        createElement(CreditsView, { overview: FIXTURE, canBuy: true, monthLabel: 'Tháng 11/2026' }),
      ),
    );
    expect(count(html, 'aria-busy="true"')).toBe(0);
    has(html, '19', 'Job còn lại', 'Tìm việc', '5 lượt', 'VNHTEST1', 'Đang chờ thanh toán', 'Tiếp tục', 'Hiển thị 1/20 giao dịch gần nhất');
  });

  it('Trạng thái rỗng: không có đơn/ltượt dùng thì hiện câu rỗng thay vì bảng', () => {
    const html = renderToString(
      createElement(CreditsView, {
        overview: { balances: { credits: 0 }, orders: [], monthUsage: [] },
        canBuy: false,
        monthLabel: 'Tháng 11/2026',
      }),
    );
    has(html, 'Chưa có giao dịch nào.', 'Chưa có lượt chạy AI thành công nào trong tháng này.', 'Sắp hết — nên nạp thêm');
  });
});
