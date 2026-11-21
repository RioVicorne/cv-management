import { describe, expect, it, vi } from 'vitest';
import {
  paymentAlertReasonText,
  paymentAlertSubject,
  paymentAlertText,
  sendPaymentAlert,
  shouldAlertPayment,
  type PaymentAlertInfo,
} from './alerts';

// ADR-299 — alert admin khi tiền vào STK thật không auto-pay. Pure functions
// (shouldAlert/reasonText) + best-effort send (không throw, thiếu env chỉ log).

const BASE: PaymentAlertInfo = {
  txnId: '4242',
  accountNumber: '8886612856',
  amountVnd: 99_000,
  code: 'VNH7K2QF',
  content: 'chuyen khoan VNH7K2QF',
  reason: 'unmatched',
  orderCode: 'VNH7K2QF',
  orderStatus: 'expired',
};

describe('shouldAlertPayment — chỉ STK thật mới alert', () => {
  it('STK khớp SEPAY_BANK_ACCOUNT → true; STK sandbox → false', () => {
    const env = { SEPAY_BANK_ACCOUNT: '8886612856' };
    expect(shouldAlertPayment(env, '8886612856')).toBe(true);
    expect(shouldAlertPayment(env, '0000000001')).toBe(false); // sandbox test mode
  });

  it('thiếu cấu hình STK thật → vẫn alert (fail-noisy)', () => {
    expect(shouldAlertPayment({}, '123')).toBe(true);
  });
});

describe('paymentAlertReasonText — diễn giải đúng ngữ cảnh đơn', () => {
  it('mismatch: khớp mã nhưng sai tiền', () => {
    const text = paymentAlertReasonText({ ...BASE, reason: 'mismatch' });
    expect(text).toContain('SAI SỐ TIỀN');
    expect(text).toContain('VNH7K2QF');
  });

  it('unmatched + expired: tiền về sau khi đơn hết hạn', () => {
    expect(paymentAlertReasonText(BASE)).toContain('hết hạn (TTL 5 phút)');
  });

  it('unmatched + cancelled: đơn đã hủy nhưng có tiền', () => {
    expect(paymentAlertReasonText({ ...BASE, orderStatus: 'cancelled' })).toContain('đã bị người mua hủy');
  });

  it('unmatched không đơn: giao dịch lạ', () => {
    expect(paymentAlertReasonText({ ...BASE, orderCode: null, orderStatus: null })).toContain('Không khớp đơn nào');
  });
});

describe('paymentAlertSubject/Text — định dạng', () => {
  it('subject có số tiền + txn id', () => {
    expect(paymentAlertSubject(BASE)).toContain('99.000');
    expect(paymentAlertSubject(BASE)).toContain('4242');
  });

  it('text có link admin khi có base URL (bỏ slash cuối)', () => {
    const text = paymentAlertText(BASE, 'https://viecnhanhai.com/');
    expect(text).toContain('https://viecnhanhai.com/admin/payments');
  });
});

describe('sendPaymentAlert — best-effort, không bao giờ throw', () => {
  it('thiếu cấu hình email → chỉ console.warn, không fetch', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));
    await sendPaymentAlert({}, BASE);
    expect(warn).toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    warn.mockRestore();
    fetchMock.mockRestore();
  });

  it('đủ env → gọi Resend; Resend lỗi cũng không throw', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('boom', { status: 500 }))
      .mockRejectedValueOnce(new Error('network down'));
    const env = { RESEND_API_KEY: 'k', AUTH_EMAIL_FROM: 'a@b.c', ADMIN_ALERT_EMAIL: 'admin@b.c' };
    await sendPaymentAlert(env, BASE); // 500 → log error
    await sendPaymentAlert(env, BASE); // network throw → log error
    expect(fetchMock).toHaveBeenCalledTimes(2);
    warn.mockRestore();
    err.mockRestore();
    fetchMock.mockRestore();
  });
});
