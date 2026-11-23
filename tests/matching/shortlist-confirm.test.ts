// Hợp đồng POST của dialog xác nhận "Ứng tuyển" (ADR-350): body đúng contract
// cũ của trang (/api/applications action=shortlist), lỗi server → ném câu của
// server, mất mạng → TypeError (dialog dịch thành câu tiếng Việt).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { submitShortlist } from '@/components/matching/ShortlistConfirmDialog';

describe('submitShortlist (ADR-350)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('POST /api/applications với body {jobId, action: "shortlist"}', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await submitShortlist('job_123');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/applications');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ jobId: 'job_123', action: 'shortlist' });
  });

  it('server từ chối → ném đúng câu lỗi của server', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: false, message: 'Không lưu được quyết định.' }), { status: 500 })));
    await expect(submitShortlist('job_123')).rejects.toThrow('Không lưu được quyết định.');
  });

  it('thiếu câu lỗi → dùng câu mặc định', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 500 })));
    await expect(submitShortlist('job_123')).rejects.toThrow('Không lưu được quyết định.');
  });

  it('mất mạng → TypeError (không nuốt lỗi)', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(submitShortlist('job_123')).rejects.toBeInstanceOf(TypeError);
  });
});
