import { describe, expect, it } from 'vitest';
import { createStateToken, verifyStateToken, STATE_TTL_MS } from './state';

const SECRET = 'test-secret-please-ignore-0123456789';

describe('auth state token', () => {
  it('roundtrip: tạo rồi verify thành công, trả về redirect', async () => {
    const token = await createStateToken(SECRET, '/dashboard', 1_000_000);
    const result = await verifyStateToken(SECRET, token, 1_000_000 + 1000);
    expect(result).toEqual({ redirect: '/dashboard' });
  });

  it('sai secret → verify thất bại', async () => {
    const token = await createStateToken(SECRET, '/dashboard');
    expect(await verifyStateToken('another-secret-32-chars-long!!', token)).toBeNull();
  });

  it('giả mạo payload (giữ signature) → thất bại', async () => {
    const token = await createStateToken(SECRET, '/dashboard');
    const [body, sig] = token.split('.');
    // đổi 1 ký tự trong payload
    const tampered = (body[0] === 'A' ? 'B' : 'A') + body.slice(1);
    expect(await verifyStateToken(SECRET, `${tampered}.${sig}`)).toBeNull();
  });

  it('hết hạn → thất bại', async () => {
    const now = 1_000_000;
    const token = await createStateToken(SECRET, '/dashboard', now);
    const result = await verifyStateToken(SECRET, token, now + STATE_TTL_MS + 1);
    expect(result).toBeNull();
  });

  it('token rác → không nổ exception, trả null', async () => {
    expect(await verifyStateToken(SECRET, 'garbage')).toBeNull();
    expect(await verifyStateToken(SECRET, 'a.b')).toBeNull();
    expect(await verifyStateToken(SECRET, '....')).toBeNull();
  });
});
