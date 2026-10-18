// Meta hiển thị các loại "giấy tờ" trong Ví hồ sơ (ADR-041) — dùng chung cho
// /wallet và /wallet/[slug]. slug là dạng URL kebab; kind là giá trị cột DB.
// Module thuần UI (không đụng D1) để cả trang SSR lẫn island import nhẹ.

import type { WalletBundle, WalletKind } from '@/lib/schemas/wallet';

export interface WalletSectionMeta {
  kind: WalletKind;
  slug: string;
  label: string;
  description: string;
}

export const WALLET_SECTIONS: readonly WalletSectionMeta[] = [
  {
    kind: 'basic_info',
    slug: 'basic-info',
    label: 'Hồ sơ cơ bản',
    description: 'Họ tên, liên hệ và dòng giới thiệu — dùng làm mặc định cho matching và CV tối ưu.',
  },
  {
    kind: 'experience',
    slug: 'experience',
    label: 'Kinh nghiệm làm việc',
    description: 'Mỗi vị trí đã làm là một mục — matching đối chiếu trực tiếp với yêu cầu của job.',
  },
  { kind: 'education', slug: 'education', label: 'Học vấn', description: 'Bằng cấp và trường lớp đã theo học.' },
  {
    kind: 'certification',
    slug: 'certification',
    label: 'Chứng chỉ',
    description: 'Chứng chỉ nghề nghiệp (AWS, PMP, IELTS…).',
  },
  { kind: 'skill', slug: 'skill', label: 'Kỹ năng', description: 'Kỹ năng nghề nghiệp dùng để chấm điểm fit với job.' },
  { kind: 'language', slug: 'language', label: 'Ngoại ngữ', description: 'Ngôn ngữ và trình độ tương ứng.' },
  { kind: 'project', slug: 'project', label: 'Dự án', description: 'Dự án cá nhân hoặc theo đội — minh chứng cho kỹ năng.' },
];

export function walletSectionBySlug(slug: string): WalletSectionMeta | undefined {
  return WALLET_SECTIONS.find((s) => s.slug === slug);
}

export function walletSectionByKind(kind: WalletKind): WalletSectionMeta {
  return WALLET_SECTIONS.find((s) => s.kind === kind)!;
}

export function walletSectionCount(bundle: WalletBundle, kind: WalletKind): number {
  switch (kind) {
    case 'basic_info':
      return bundle.basicInfo ? 1 : 0;
    case 'experience':
      return bundle.experiences.length;
    case 'education':
      return bundle.education.length;
    case 'certification':
      return bundle.certifications.length;
    case 'skill':
      return bundle.skills.length;
    case 'language':
      return bundle.languages.length;
    case 'project':
      return bundle.projects.length;
  }
}

/** Kind được tính "đã có thông tin": basic_info cần tên hoặc ít nhất một liên hệ. */
export function walletSectionFilled(bundle: WalletBundle, kind: WalletKind): boolean {
  if (kind === 'basic_info') {
    const b = bundle.basicInfo?.data;
    if (!b) return false;
    return Boolean(
      b.fullName.trim() ||
        b.headline.trim() ||
        b.email ||
        b.phone ||
        b.location ||
        b.githubUrl ||
        b.website
    );
  }
  return walletSectionCount(bundle, kind) > 0;
}

/** Mức hoàn thiện ví cho progress bar: n/7 loại đã có thông tin. */
export function walletFilledCount(bundle: WalletBundle): { filled: number; total: number } {
  const filled = WALLET_SECTIONS.filter((s) => walletSectionFilled(bundle, s.kind)).length;
  return { filled, total: WALLET_SECTIONS.length };
}
