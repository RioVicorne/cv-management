import { describe, expect, it } from 'vitest';
import { dayMonth, estimateJobs, formatCount, vnDate } from './credit-pace';

// Nhịp dùng + ước tính "còn đủ bao nhiêu ngày" dùng chung cho /credits (ADR-353)
// và /upgrade (ADR-354). 25/11 18:30 UTC = 26/11 01:30 giờ Việt Nam.
const NOW = Date.parse('2026-11-25T18:30:00Z');

describe('credit-pace', () => {
  it('định dạng ngày theo giờ Việt Nam', () => {
    expect(dayMonth(NOW)).toBe('26/11');
    expect(vnDate('2026-11-25 18:30:00')).toBe('26/11/2026'); // 01:30 ngày 26/11 VN
    expect(vnDate('2026-11-25 16:59:00')).toBe('25/11/2026'); // 23:59 ngày 25/11 VN
    expect(formatCount(28)).toBe('28');
    expect(formatCount(28 / 26, 1)).toBe('1,1');
  });

  it('estimateJobs: số Job ÷ nhịp mỗi ngày, làm tròn, kèm mốc ngày theo giờ Việt Nam', () => {
    const balance = estimateJobs(19, 28, 26, NOW); // 19 ÷ (28/26) ≈ 17,6
    expect(balance.value).toBe('~18');
    expect(balance.unit).toBe('ngày');
    expect(balance.foot).toBe('đến khoảng 14/12'); // 26/11 + 18 ngày
    expect(balance.short).toBe('~18 ngày');

    expect(estimateJobs(10, 28, 26, NOW).short).toBe('~9 ngày'); // 9,28
    expect(estimateJobs(25, 28, 26, NOW).short).toBe('~23 ngày'); // 23,2
  });

  it('estimateJobs: chưa có lượt chạy → "—"; đã hết Job → 0; dưới 1 ngày → nói rõ', () => {
    const none = estimateJobs(19, 0, 26, NOW);
    expect(none).toMatchObject({ days: null, value: '—', unit: '', foot: 'Chưa đủ dữ liệu để ước tính', short: null });
    expect(estimateJobs(0, 28, 26, NOW)).toMatchObject({ days: 0, value: '0', foot: 'Đã dùng hết', short: '0 ngày' });
    expect(estimateJobs(1, 28, 26, NOW)).toMatchObject({ value: 'dưới 1', foot: 'theo nhịp dùng của tháng này', short: 'dưới 1 ngày' });
  });
});
