type SendAuthEmailOptions = {
  env: Pick<CloudflareEnv, 'RESEND_API_KEY' | 'AUTH_EMAIL_FROM'>; // ADR-300: admin-otp truyền env hẹp AdminOtpEnv — email chỉ cần 2 biến này
  to: string;
  subject: string;
  title: string;
  message: string;
  warning?: string; // ghi đè cảnh báo mặc định (ADR-300 — email quản trị nặng chữ hơn)
} & (
  | { actionLabel: string; actionUrl: string; code?: undefined } // email có nút link
  | { code: string; actionLabel?: undefined; actionUrl?: undefined } // email có mã OTP (ADR-186)
);

export async function sendAuthEmail(options: SendAuthEmailOptions): Promise<void> {
  const { RESEND_API_KEY: apiKey, AUTH_EMAIL_FROM: from } = options.env;
  if (!apiKey || !from) throw new Error('Thiếu RESEND_API_KEY hoặc AUTH_EMAIL_FROM');
  // Thân email: mã OTP hiển thị khối số lớn thay cho nút link khi có `code`.
  // Email client (Gmail…) cấm JavaScript nên không copy được bằng code — dùng
  // user-select:all (client hỗ trợ: chạm 1 lần chọn cả mã) + hướng dẫn nhấn giữ/
  // chạm đôi cho Gmail. Kèm cảnh báo không chia sẻ mã cho ai (owner yêu cầu).
  const warning = options.warning
    ?? '<b>Không chia sẻ mã này cho bất kỳ ai</b> — kể cả người xưng là nhân viên Việc Nhanh AI. Chúng tôi sẽ không bao giờ hỏi mã của bạn.';
  const body = options.code
    ? `<div style="margin:28px 0;text-align:center"><span style="display:inline-block;border:1px solid #e2e8f0;border-radius:12px;padding:14px 26px;font-size:32px;font-weight:700;letter-spacing:.35em;-webkit-user-select:all;user-select:all;cursor:pointer">${options.code}</span><p style="margin:12px 0 0;color:#666;font-size:13px">Nhấn giữ hoặc chạm hai lần vào mã để sao chép.</p></div><p style="margin:22px 0;padding:12px 16px;background:#fef3c7;border:1px solid #fcd34d;border-radius:10px;color:#92400e;font-size:13px;line-height:1.5">${warning}</p>`
    : `<p style="margin:28px 0"><a href="${options.actionUrl}" style="display:inline-block;background:#111;color:#fff;padding:12px 18px;border-radius:8px;text-decoration:none;font-weight:700">${options.actionLabel}</a></p>`;
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from,
      to: [options.to],
      subject: options.subject,
      html: `<!doctype html><html lang="vi"><body style="font:16px/1.6 Arial,sans-serif;color:#111;max-width:560px;margin:40px auto;padding:24px"><p style="font-weight:700;letter-spacing:.08em">Việc Nhanh AI</p><h1 style="font-size:26px">${options.title}</h1><p>${options.message}</p>${body}<p style="color:#666;font-size:13px">Nếu bạn không yêu cầu thao tác này, có thể bỏ qua email.</p></body></html>`,
    }),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`Resend request failed (${response.status}): ${detail.slice(0, 200)}`);
  }
}
