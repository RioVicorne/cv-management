// ADR-163: attempt one-click là state client thuần — test lọc TTL/user, và
// tín hiệu "kết nối thành công" chỉ đến từ token OAuth sống phía server.
import { describe, expect, it } from 'vitest';
import {
  ATTEMPT_TTL_MS,
  findNewOAuthToken,
  isMcpTokenAlive,
  loadAttempts,
  parseDbTime,
} from './connect-attempts';
import type { McpTokenInfo } from './tokens';

const NOW = new Date('2026-11-01T12:00:00Z').getTime();

function token(over: Partial<McpTokenInfo>): McpTokenInfo {
  return {
    id: 't1',
    name: 'Claude',
    scopes: ['jobs:read'],
    createdAt: '2026-11-01 11:59:00',
    lastUsedAt: null,
    revokedAt: null,
    via: 'oauth',
    clientName: 'Claude',
    expiresAt: '2026-11-01 13:00:00',
    ...over,
  };
}

describe('parseDbTime', () => {
  it('đọc "YYYY-MM-DD HH:MM:SS" của D1 là UTC', () => {
    expect(parseDbTime('2026-11-01 12:00:00')).toBe(NOW);
  });
  it('đọc ISO zulu', () => {
    expect(parseDbTime('2026-11-01T12:00:00Z')).toBe(NOW);
  });
});

describe('isMcpTokenAlive', () => {
  it('chết khi đã thu hồi hoặc hết hạn, sống khi còn hạn/vô hạn', () => {
    expect(isMcpTokenAlive(token({ revokedAt: '2026-11-01 10:00:00' }), NOW)).toBe(false);
    expect(isMcpTokenAlive(token({ expiresAt: '2026-11-01 11:00:00' }), NOW)).toBe(false);
    expect(isMcpTokenAlive(token({}), NOW)).toBe(true);
    expect(isMcpTokenAlive(token({ expiresAt: null }), NOW)).toBe(true);
  });
});

describe('loadAttempts', () => {
  it('bỏ attempt hết hạn, user khác, dữ liệu rác', () => {
    const raw = JSON.stringify({
      claude: { userId: 'u1', startedAt: NOW - 60_000 },
      cursor: { userId: 'u1', startedAt: NOW - ATTEMPT_TTL_MS - 1 },
      chatgpt: { userId: 'u2', startedAt: NOW - 60_000 },
      bad: 'rác',
    });
    const out = loadAttempts(raw, 'u1', NOW);
    expect(Object.keys(out)).toEqual(['claude']);
  });
  it('JSON hỏng / rỗng → object rỗng, không throw', () => {
    expect(loadAttempts('{oops', 'u1', NOW)).toEqual({});
    expect(loadAttempts(null, 'u1', NOW)).toEqual({});
  });
});

describe('findNewOAuthToken', () => {
  const startedAt = NOW - 5 * 60_000; // attempt bắt đầu 11:55

  it('token OAuth sống khớp platform cấp SAU attempt → tìm thấy', () => {
    const t = token({ createdAt: '2026-11-01 11:58:00' });
    expect(findNewOAuthToken([t], 'claude', startedAt, NOW)?.id).toBe('t1');
  });

  it('token cấp TRƯỚC attempt (đã kết nối từ trước) → null, không tự phong mới', () => {
    const t = token({ createdAt: '2026-11-01 11:00:00' });
    expect(findNewOAuthToken([t], 'claude', startedAt, NOW)).toBeNull();
  });

  it('bỏ qua token manual, đã thu hồi, hết hạn, sai platform', () => {
    expect(findNewOAuthToken([token({ via: 'manual' })], 'claude', startedAt, NOW)).toBeNull();
    expect(findNewOAuthToken([token({ revokedAt: '2026-11-01 11:56:00' })], 'claude', startedAt, NOW)).toBeNull();
    expect(findNewOAuthToken([token({ expiresAt: '2026-11-01 11:59:00' })], 'claude', startedAt, NOW)).toBeNull();
    expect(findNewOAuthToken([token({ clientName: 'Cursor' })], 'claude', startedAt, NOW)).toBeNull();
  });

  it('lệch đồng hồ ≤2 phút vẫn tính là kết nối của attempt này', () => {
    const t = token({ createdAt: '2026-11-01 11:54:00' }); // sớm hơn attempt 1 phút
    expect(findNewOAuthToken([t], 'claude', startedAt, NOW)).not.toBeNull();
  });

  it('chọn token MỚI nhất khi có nhiều token khớp', () => {
    const old = token({ id: 'old', createdAt: '2026-11-01 10:00:00' });
    const fresh = token({ id: 'fresh', createdAt: '2026-11-01 11:57:00' });
    expect(findNewOAuthToken([old, fresh], 'claude', startedAt, NOW)?.id).toBe('fresh');
  });
});
