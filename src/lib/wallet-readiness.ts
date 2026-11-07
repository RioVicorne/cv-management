import type { CVProfile } from '@/lib/schemas/profile';

// ADR-044: ngưỡng "đủ điều kiện apply" — một nguồn sự thật cho tabs /dashboard,
// badge trạng thái và gợi ý chọn batch tailor.
export const READY_SCORE = 70;

// ADR-044: cap số CV tạo trong một lượt batch tailor (client loop /api/tailor).
export const MAX_BATCH_TAILOR = 8;

export interface ReadinessCheck {
  id: 'basic_info' | 'skills' | 'background';
  label: string;
  /** Đã đạt chưa */
  done: boolean;
  /** Trang ví cần vào để bổ sung khi chưa đạt */
  href: string;
  /** Diễn giải thêm (ví dụ số kỹ năng hiện có) */
  detail?: string;
}

export interface WalletReadiness {
  ready: boolean;
  checks: ReadinessCheck[];
}

type ReadinessProfile = Pick<
  CVProfile,
  'fullName' | 'skills' | 'experiences' | 'education' | 'projects'
>;

// Điều kiện mở khóa đối chiếu (ADR-044, chỉnh bởi ADR-188): fullName + ≥1 kỹ năng —
// đúng bằng dữ liệu onboarding 4 field thu thập, user mới xong onboarding thấy match
// liền. Mục "background" (kinh nghiệm/học vấn/dự án) và ngưỡng 3 kỹ năng chỉ còn là
// GỢI Ý nâng chất lượng — không chặn. Tính từ projection của Ví (ADR-041) — pure
// function để /dashboard và test dùng chung, không đụng DB.
export function walletReadiness(profile: ReadinessProfile | null): WalletReadiness {
  const checks: ReadinessCheck[] = [
    {
      id: 'basic_info',
      label: 'Họ tên trong Hồ sơ cơ bản',
      done: (profile?.fullName ?? '').trim().length > 0,
      href: '/wallet/basic-info',
    },
    {
      id: 'skills',
      label: 'Ít nhất 1 kỹ năng (nên có 3+ để match chính xác hơn)',
      detail: profile ? `hiện có ${profile.skills.length}` : undefined,
      done: (profile?.skills.length ?? 0) >= 1,
      href: '/wallet/skill',
    },
    {
      id: 'background',
      label: 'Nên thêm 1 mục kinh nghiệm, học vấn hoặc dự án (match chính xác hơn)',
      done:
        (profile?.experiences.length ?? 0) +
          (profile?.education.length ?? 0) +
          (profile?.projects.length ?? 0) >=
        1,
      href: '/wallet/experience',
    },
  ];
  // Chỉ 2 check đầu là BẮT BUỘC (ADR-188) — background là bonus.
  return { ready: checks[0].done && checks[1].done, checks };
}
