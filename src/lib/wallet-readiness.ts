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

// Điều kiện mở khóa đối chiếu (ADR-044): fullName + ≥3 kỹ năng + ≥1 mục
// education/experience/project. Tính từ projection của Ví (ADR-041) — pure function
// để /dashboard và test dùng chung, không đụng DB.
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
      label: 'Ít nhất 3 kỹ năng',
      detail: profile ? `hiện có ${profile.skills.length}` : undefined,
      done: (profile?.skills.length ?? 0) >= 3,
      href: '/wallet/skill',
    },
    {
      id: 'background',
      label: 'Tối thiểu 1 mục kinh nghiệm, học vấn hoặc dự án',
      done:
        (profile?.experiences.length ?? 0) +
          (profile?.education.length ?? 0) +
          (profile?.projects.length ?? 0) >=
        1,
      href: '/wallet/experience',
    },
  ];
  return { ready: checks.every((c) => c.done), checks };
}
