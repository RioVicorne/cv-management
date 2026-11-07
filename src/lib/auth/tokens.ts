import { randomHex, sha256Hex } from './codec';

// Token ngẫu nhiên 32 byte; D1 chỉ lưu SHA-256 hash (giá trị raw chỉ tồn tại
// trong email gửi đi — xem email-flow.ts, ADR-016).
export function newAuthToken(): string {
  return randomHex(32);
}

export function hashAuthToken(token: string): Promise<string> {
  return sha256Hex(token);
}

// Mã OTP 6 số (zero-pad) cho xác minh email / đặt lại mật khẩu (ADR-186).
// D1 vẫn chỉ lưu hash — xem sendOtpEmail trong email-flow.ts.
export function newOtpCode(): string {
  const buffer = new Uint32Array(1);
  crypto.getRandomValues(buffer);
  return String(buffer[0] % 1_000_000).padStart(6, '0');
}
