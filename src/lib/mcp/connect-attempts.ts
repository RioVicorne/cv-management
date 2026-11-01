// Trạng thái "đang kết nối" one-click trên trang /mcp (ADR-163) — attempt là
// state trình bày THỜI VỤNG phía client (localStorage, TTL 15 phút, per
// user+platform, không chứa secret). Nguồn sự thật "đã kết nối" LUÔN là server:
// mcp_tokens có via='oauth' còn sống (ADR-089) — UI không bao giờ tự phong
// connected chỉ vì user bấm nút hay quay lại tab.

import type { McpTokenInfo } from '@/lib/mcp/tokens';
import { matchClientId } from '@/lib/mcp/connect-links';

export const ATTEMPT_TTL_MS = 15 * 60 * 1000;
export const ATTEMPT_STORAGE_KEY = 'rf-mcp-connect-attempts';

/** Attempt cho một platform — chỉ mang userId (chống bleed giữa tài khoản) + thời điểm bắt đầu. */
export interface ConnectAttempt {
  userId: string;
  startedAt: number;
}

export type AttemptMap = Record<string, ConnectAttempt>;

/** Dấu giờ D1 "YYYY-MM-DD HH:MM:SS" (UTC) hoặc ISO → ms; NaN nếu rác. */
export function parseDbTime(value: string): number {
  if (value.includes(' ')) {
    const iso = value.replace(' ', 'T');
    return new Date(/Z$|[+-]\d{2}:?\d{2}$/.test(iso) ? iso : `${iso}Z`).getTime();
  }
  return new Date(value).getTime();
}

/** Token còn sống: chưa thu hồi + chưa hết hạn (cùng logic pill /mcp). */
export function isMcpTokenAlive(t: McpTokenInfo, now = Date.now()): boolean {
  if (t.revokedAt) return false;
  if (!t.expiresAt) return true;
  const exp = parseDbTime(t.expiresAt);
  return !isNaN(exp) && exp > now;
}

/**
 * Đọc attempts từ localStorage — bỏ attempt hết hạn, attempt của user khác và
 * dữ liệu hỏng; JSON rác → object rỗng (không throw).
 */
export function loadAttempts(raw: string | null, userId: string, now = Date.now()): AttemptMap {
  if (!raw) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  const out: AttemptMap = {};
  for (const [platformId, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (!value || typeof value !== 'object') continue;
    const a = value as Partial<ConnectAttempt>;
    if (typeof a.userId !== 'string' || typeof a.startedAt !== 'number') continue;
    if (a.userId !== userId) continue;
    if (now - a.startedAt > ATTEMPT_TTL_MS) continue;
    out[platformId] = { userId: a.userId, startedAt: a.startedAt };
  }
  return out;
}

/** Tìm token OAuth sống khớp platform, cấp SAU khi attempt bắt đầu — tín hiệu
 *  server-side duy nhất để tuyên bố kết nối thành công. Grace 2 phút cho lệch
 *  đồng hồ client/server (đánh dấu "vừa kết nối" chứ không quyết định connected). */
export function findNewOAuthToken(
  tokens: McpTokenInfo[],
  platformId: string,
  startedAt: number,
  now = Date.now()
): McpTokenInfo | null {
  const grace = startedAt - 2 * 60 * 1000;
  let best: McpTokenInfo | null = null;
  for (const t of tokens) {
    if (t.via !== 'oauth' || !isMcpTokenAlive(t, now)) continue;
    if (matchClientId(t.clientName ?? '') !== platformId) continue;
    if (best && (!t.createdAt || parseDbTime(t.createdAt) < parseDbTime(best.createdAt))) continue;
    best = t;
  }
  if (!best?.createdAt) return null;
  return parseDbTime(best.createdAt) >= grace ? best : null;
}
