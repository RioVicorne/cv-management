export async function sendAuthEmail(options: {
  env: CloudflareEnv;
  to: string;
  subject: string;
  title: string;
  message: string;
  actionLabel: string;
  actionUrl: string;
}): Promise<void> {
  const { RESEND_API_KEY: apiKey, AUTH_EMAIL_FROM: from } = options.env;
  if (!apiKey || !from) throw new Error('Thiếu RESEND_API_KEY hoặc AUTH_EMAIL_FROM');
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from,
      to: [options.to],
      subject: options.subject,
      html: `<!doctype html><html lang="vi"><body style="font:16px/1.6 Arial,sans-serif;color:#111;max-width:560px;margin:40px auto;padding:24px"><p style="font-weight:700;letter-spacing:.08em">VIECNHANHAI</p><h1 style="font-size:26px">${options.title}</h1><p>${options.message}</p><p style="margin:28px 0"><a href="${options.actionUrl}" style="display:inline-block;background:#111;color:#fff;padding:12px 18px;border-radius:8px;text-decoration:none;font-weight:700">${options.actionLabel}</a></p><p style="color:#666;font-size:13px">Nếu bạn không yêu cầu thao tác này, có thể bỏ qua email.</p></body></html>`,
    }),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`Resend request failed (${response.status}): ${detail.slice(0, 200)}`);
  }
}
