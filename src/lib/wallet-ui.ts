// Meta hiển thị các loại "giấy tờ" trong Ví hồ sơ (ADR-041) — dùng chung cho
// /wallet và /wallet/[slug]. slug là dạng URL kebab; kind là giá trị cột DB.
// Module thuần UI (không đụng D1) để cả trang SSR lẫn island import nhẹ.

import type { WalletBundle, WalletKind } from '@/lib/schemas/wallet';

export interface WalletSectionMeta {
  kind: WalletKind;
  slug: string;
  label: string;
}

export const WALLET_SECTIONS: readonly WalletSectionMeta[] = [
  { kind: 'basic_info', slug: 'basic-info', label: 'Hồ sơ cơ bản' },
  { kind: 'experience', slug: 'experience', label: 'Kinh nghiệm làm việc' },
  { kind: 'education', slug: 'education', label: 'Học vấn' },
  { kind: 'certification', slug: 'certification', label: 'Chứng chỉ' },
  { kind: 'skill', slug: 'skill', label: 'Kỹ năng' },
  { kind: 'language', slug: 'language', label: 'Ngoại ngữ' },
  { kind: 'project', slug: 'project', label: 'Dự án' },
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
