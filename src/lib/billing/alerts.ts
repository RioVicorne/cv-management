// Alert admin khi tiền VÀO STK thật nhưng KHÔNG tự động đối soát thành công
// (ADR-299 — owner rule "hệ thống không được im lặng khi tiền đã thật sự vào
// tài khoản"): sai số tiền (mismatch), không khớp đơn nào (unmatched — gồm
// tiền về muộn cho đơn hết hạn TTL, đơn user đã hủy, mã memo không trích
// được). Giao dịch trên STK sandbox SePay Test mode KHÔNG alert (tránh nhiễu).
// Email best-effort qua Resend — thiếu cấu hình thì chỉ console.warn; hàm
// KHÔNG BAO GIỜ throw để webhook luôn trả 200 sau khi ghi sổ (SePay retry
// 7 lần sẽ bị dedup nuốt — alert phải chạy đúng lần đầu tiên).

export interface PaymentAlertEnv {
  RESEND_API_KEY?: string;
  AUTH_EMAIL_FROM?: string;
  ADMIN_ALERT_EMAIL?: string;
  SEPAY_BANK_ACCOUNT?: string;
  AUTH_BASE_URL?: string;
}

export interface PaymentAlertInfo {
  txnId: string;
  accountNumber: string;
  amountVnd: number;
  code: string | null;
  content: string | null;
  reason: 'mismatch' | 'unmatched';
  orderCode: string | null;
  orderStatus: string | null;
}

/** Chỉ alert cho STK NHẬN TIỀN THẬT (SEPAY_BANK_ACCOUNT — STK trên QR).
 *  STK sandbox của SePay Test mode (vào allowlist đối soát ADR-299 nhưng
 *  không phải STK thật) bỏ qua; thiếu cấu hình STK thật thì cứ alert
 *  (fail-noisy hơn fail-silent — tiền thật không được trôi im lặng). */
export function shouldAlertPayment(env: PaymentAlertEnv, accountNumber: string): boolean {
  const real = env.SEPAY_BANK_ACCOUNT?.trim();
  return !real || accountNumber === real;
}

function fmtVnd(n: number): string {
  return n.toLocaleString('vi-VN');
}

export function paymentAlertSubject(info: PaymentAlertInfo): string {
  return `[SePay] Tiền vào chưa đối soát tự động — ${fmtVnd(info.amountVnd)}đ (txn ${info.txnId})`;
}

/** Diễn giải lý do chưa auto-pay theo ngữ cảnh đơn — pure, test riêng. */
export function paymentAlertReasonText(info: PaymentAlertInfo): string {
  if (info.reason === 'mismatch') {
    return `Giao dịch khớp mã đơn ${info.orderCode ?? '—'} nhưng SAI SỐ TIỀN — đơn giữ nguyên pending, admin duyệt tay hoặc đợi giao dịch đúng tiền.`;
  }
  if (info.orderStatus === 'cancelled') {
    return `Đơn ${info.orderCode} đã bị người mua hủy nhưng tiền vẫn về — admin quyết định hoàn tiền hay duyệt tay.`;
  }
  if (info.orderStatus === 'expired') {
    return `Tiền về SAU khi đơn ${info.orderCode} hết hạn (TTL 5 phút) — admin duyệt tay (manualConfirm) hoặc hoàn tiền.`;
  }
  return 'Không khớp đơn nào theo mã memo (user gõ sai nội dung chuyển khoản / giao dịch lạ) — xem sổ /admin/payments.';
}

export function paymentAlertText(info: PaymentAlertInfo, baseUrl?: string): string {
  const lines = [
    'Tiền đã vào STK nhận nhưng KHÔNG tự động cộng credit — cần admin xử lý:',
    '',
    `- Lý do: ${paymentAlertReasonText(info)}`,
    `- Số tiền: ${fmtVnd(info.amountVnd)}đ`,
    `- STK nhận: ${info.accountNumber}`,
    `- Mã memo trích được: ${info.code ?? '(không có)'}`,
    `- Nội dung: ${info.content ?? '(không có)'}`,
    `- SePay txn id: ${info.txnId}`,
    ...(info.orderCode ? [`- Đơn liên quan: ${info.orderCode} (trạng thái ${info.orderStatus})`] : []),
    '',
    baseUrl ? `Xử lý tại: ${baseUrl.replace(/\/$/, '')}/admin/payments` : 'Xử lý tại: /admin/payments (admin console)',
  ];
  return lines.join('\n');
}

/** Best-effort: luôn console.warn; email khi đủ RESEND_API_KEY +
 *  ADMIN_ALERT_EMAIL + AUTH_EMAIL_FROM. Không throw bao giờ. */
export async function sendPaymentAlert(env: PaymentAlertEnv, info: PaymentAlertInfo): Promise<void> {
  console.warn(
    `[sepay-alert] ${info.reason} txn=${info.txnId} amount=${info.amountVnd} code=${info.code ?? '—'} account=${info.accountNumber}` +
      (info.orderCode ? ` order=${info.orderCode}/${info.orderStatus}` : '')
  );
  const { RESEND_API_KEY: apiKey, AUTH_EMAIL_FROM: from, ADMIN_ALERT_EMAIL: to } = env;
  if (!apiKey || !from || !to) return; // chưa cấu hình email — đã log console
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from,
        to: [to],
        subject: paymentAlertSubject(info),
        text: paymentAlertText(info, env.AUTH_BASE_URL),
      }),
    });
    if (!res.ok) {
      console.error('[sepay-alert] Resend lỗi:', res.status, (await res.text().catch(() => '')).slice(0, 200));
    }
  } catch (err) {
    console.error('[sepay-alert] gửi email thất bại:', err);
  }
}
