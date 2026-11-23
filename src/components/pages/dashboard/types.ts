// Payload của GET /api/dashboard (ADR-351 shell-first) — HÀNG THÔ như frontmatter
// /dashboard cũ fetch (cùng SQL, cùng service), chỉ lược cột template không dùng.
// File chỉ có type → browser-safe: endpoint import type từ đây, island import type
// từ đây. Chuỗi hiển thị (formatBudget, employmentLabel…), gộp trùng (ADR-180) và
// cờ auto-run là view-model THUẦN — chạy trong DashboardView, một đường code cho cả
// skeleton (placeholder) lẫn data thật.

/** Dòng profile active (profiles ⋈ users.active_profile_id). `structured_json` nguyên văn — View tự parseCVProfile. */
export interface DashboardProfileRow {
  id: string;
  structured_json: string;
  updated_at: string;
}

/** Một kết quả đối chiếu của profile active (matches ⋈ jobs) — giữ tên cột của câu SELECT. */
export interface DashboardMatchRow {
  jobId: string;
  score: number;
  matched_skills_json: string;
  missing_skills_json: string;
  created_at: string;
  title: string;
  company: string | null;
  url: string;
  budget_min: number | null;
  budget_max: number | null;
  currency: string | null;
  location: string | null;
  remote: number;
  employment_type: string | null;
}

/** Application của user — chỉ 4 field trang Quyết định dùng (listApplications trả rộng hơn). */
export interface DashboardApplication {
  jobId: string;
  dismissedAt: string | null;
  jobTitle: string;
  jobCompany: string;
}

/** Mức hoàn thiện ví n/7 mục (walletFilledCount) — không ship cả bundle vì trang chỉ dùng để tính %. */
export interface DashboardWalletFilled {
  filled: number;
  total: number;
}

export interface DashboardPayload {
  /** null = user chưa có profile active → trang hiện khối "Điều kiện để bắt đầu đối chiếu". */
  activeProfileRow: DashboardProfileRow | null;
  matches: DashboardMatchRow[];
  walletFilled: DashboardWalletFilled;
  applications: DashboardApplication[];
}
