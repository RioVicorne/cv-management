import { afterEach, describe, expect, it, vi } from 'vitest';
import { sendAuthEmail } from './email';
import { testEnv } from '@/testing/d1';

// Test HTTP boundary gửi email qua Resend (mock fetch).

const ENV = testEnv();

const BASE = {
  env: ENV,
  to: 'user@example.com',
  subject: 'Xác minh email VIECNHANHAI',
  title: 'Xác minh email của bạn',
  message: 'Xác minh địa chỉ email.',
  actionLabel: 'Xác minh email',
  actionUrl: 'https://app.example.com/api/auth/email/verify?token=abc',
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('sendAuthEmail (Resend)', () => {
  it('gửi đúng from/to/subject, nút action bọc actionUrl', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: 'email-1' }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await sendAuthEmail(BASE);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/emails');
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${ENV.RESEND_API_KEY}`);
    const body = JSON.parse(String(init.body)) as { from: string; to: string[]; subject: string; html: string };
    expect(body.from).toBe(ENV.AUTH_EMAIL_FROM);
    expect(body.to).toEqual(['user@example.com']);
    expect(body.subject).toBe('Xác minh email VIECNHANHAI');
    expect(body.html).toContain(BASE.actionUrl);
  });

  it('thiếu RESEND_API_KEY/AUTH_EMAIL_FROM → throw trước khi gọi mạng', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(sendAuthEmail({ ...BASE, env: testEnv({ RESEND_API_KEY: undefined }) })).rejects.toThrow(/RESEND_API_KEY/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('Resend lỗi 422 → throw kèm status và chi tiết', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"message":"invalid from"}', { status: 422 })));
    await expect(sendAuthEmail(BASE)).rejects.toThrow(/422.*invalid from/s);
  });
});
