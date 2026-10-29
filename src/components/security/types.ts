// Kiểu dữ liệu dùng chung cho panel Bảo mật (ADR-115): endpoint GET /api/security
// (modal Cài đặt) và trang /security (props SSR) cùng trả/nhận cấu trúc này.
export interface PasskeyItem {
  id: string;
  name: string | null;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface SessionItem {
  id: string;
  createdAt: string;
  expiresAt: string;
  current: boolean;
}

export interface SecurityOverview {
  passkeys: PasskeyItem[];
  sessions: SessionItem[];
  hasPassword: boolean;
  oauthProviders: string[];
}
