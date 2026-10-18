import { randomHex, sha256Hex } from './codec';

// Token ngẫu nhiên 32 byte; D1 chỉ lưu SHA-256 hash (giá trị raw chỉ tồn tại
// trong email gửi đi — xem email-flow.ts, ADR-016).
export function newAuthToken(): string {
  return randomHex(32);
}

export function hashAuthToken(token: string): Promise<string> {
  return sha256Hex(token);
}
