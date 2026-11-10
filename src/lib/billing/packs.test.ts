import { describe, expect, it } from 'vitest';
import { getPack, listPacks } from './packs';

// F20 (ADR-212) — giá từ vars phải là chuỗi thuần chữ số trong biên sanity;
// định dạng VN ("99.000", "199,000") không bị cắt âm thầm thành 99/199đ nữa.
describe('readAmountVnd qua listPacks/getPack — strict parse', () => {
  it('chuỗi số thuần hợp lệ → dùng giá var', () => {
    const packs = listPacks({ SEPAY_PACK_10_VND: '120000', SEPAY_PACK_25_VND: '250000' });
    expect(packs.map((p) => p.amountVnd)).toEqual([120_000, 250_000]);
    expect(getPack({ SEPAY_PACK_10_VND: '120000' }, 'pack_10')?.amountVnd).toBe(120_000);
  });

  it('định dạng VN có separator / khoảng trắng / chữ → fallback default (không bán rẻ 99đ)', () => {
    for (const bad of ['99.000', '199,000', '99 000', '99000đ', 'abc', '', ' 99000 ', '-99000', '0', '5000', '999999999']) {
      const packs = listPacks({ SEPAY_PACK_10_VND: bad, SEPAY_PACK_25_VND: bad });
      expect(packs[0]?.amountVnd, `SEPAY_PACK_10_VND=${JSON.stringify(bad)}`).toBe(99_000);
    }
  });
});
