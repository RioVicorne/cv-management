import { z } from 'zod';
import {
  certificationSchema,
  educationSchema,
  experienceSchema,
  projectSchema,
  type CVProfile,
  type Education,
  type Experience,
  type Project,
} from '@/lib/schemas/profile';
import { SKILL_LEVELS, SKILL_SOURCES, evidenceRefSchema } from '@/lib/schemas/document';

// Ví hồ sơ (ADR-041): mỗi loại "giấy tờ" một schema con của wallet_items.data_json.
// Reuse schema experience/education/project của cvProfileSchema để bản chiếu
// walletBundleToProfile ra đúng kiểu CVProfile mà matching/tailoring đang đọc.

// Optional string: chấp nhận null (SQL backfill json_object) và chuỗi rỗng (form
// trống) → chuẩn hoá undefined; trim khoảng trắng.
const optionalString = z.preprocess(
  (v) => (v == null || String(v).trim() === '' ? undefined : String(v).trim()),
  z.string().optional()
);

// Bắt buộc không rỗng: trim trước khi kiểm tra min(1).
const requiredString = z.preprocess(
  (v) => (typeof v === 'string' ? v.trim() : v),
  z.string().min(1)
);

// Thông tin cơ bản (mục đơn — singleton trong wallet_items). UI ví không hỏi
// dateOfBirth nhưng schema giữ trường để không mất dữ liệu backfill.
export const walletBasicSchema = z.object({
  fullName: z.string().default(''),
  headline: z.string().default(''),
  summary: z.string().default(''),
  email: optionalString,
  phone: optionalString,
  location: optionalString,
  githubUrl: optionalString,
  website: optionalString,
  dateOfBirth: optionalString,
});

// Kỹ năng (ADR-056): mở rộng trường ngay trong wallet_items — không bảng riêng.
// Item cũ {name} vẫn hợp lệ: mọi trường mới optional, source mặc định
// 'user_confirmed' (grandfathering — dữ liệu đã hiển thị/sửa từ trước). Item do
// import/seed LLM tạo đánh dấu 'extracted' và chờ user xác nhận; phân tích
// (Phase 2) ưu tiên user_confirmed.
export const walletSkillSchema = z.object({
  name: requiredString,
  level: z.enum(SKILL_LEVELS).optional(),
  years: z.number().min(0).max(60).optional(),
  evidenceRefs: z.array(evidenceRefSchema).max(5).default([]),
  source: z.enum(SKILL_SOURCES).default('user_confirmed'),
  confirmedAt: z.string().optional(), // ISO datetime — set khi user bấm "Xác nhận"
});

export const walletLanguageSchema = z.object({ name: requiredString, level: optionalString });

// Chứng chỉ trong cvProfileSchema cho name rỗng được — ở ví thì tên là định danh mục.
export const walletCertificationSchema = certificationSchema.extend({ name: requiredString });

export const WALLET_KINDS = [
  'basic_info',
  'experience',
  'education',
  'certification',
  'skill',
  'language',
  'project',
] as const;

export type WalletKind = (typeof WALLET_KINDS)[number];

export const walletKindSchemas = {
  basic_info: walletBasicSchema,
  experience: experienceSchema,
  education: educationSchema,
  certification: walletCertificationSchema,
  skill: walletSkillSchema,
  language: walletLanguageSchema,
  project: projectSchema,
} as const satisfies Record<WalletKind, z.ZodTypeAny>;

export function isWalletKind(value: unknown): value is WalletKind {
  return typeof value === 'string' && (WALLET_KINDS as readonly string[]).includes(value);
}

export type WalletBasic = z.infer<typeof walletBasicSchema>;
export type WalletSkill = z.infer<typeof walletSkillSchema>;
export type WalletLanguage = z.infer<typeof walletLanguageSchema>;
export type WalletCertification = z.infer<typeof walletCertificationSchema>;

export interface WalletItem<T> {
  id: string;
  data: T;
  updatedAt: string;
}

export interface WalletBundle {
  basicInfo: WalletItem<WalletBasic> | null;
  experiences: WalletItem<Experience>[];
  education: WalletItem<Education>[];
  certifications: WalletItem<WalletCertification>[];
  skills: WalletItem<WalletSkill>[];
  languages: WalletItem<WalletLanguage>[];
  projects: WalletItem<Project>[];
}

export function emptyWalletBundle(): WalletBundle {
  return {
    basicInfo: null,
    experiences: [],
    education: [],
    certifications: [],
    skills: [],
    languages: [],
    projects: [],
  };
}

/** Parse an toàn data_json của một mục ví theo kind — trả null nếu hỏng/không khớp schema. */
export function parseWalletItemData(kind: WalletKind, json: string): unknown | null {
  try {
    const parsed = walletKindSchemas[kind].safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * Bản chiếu ví → CVProfile (ADR-041): wallet là nguồn sự thật, active profile
 * sinh lại từ đây sau mỗi mutation — matching/roadmap/tailoring không đổi.
 */
export function walletBundleToProfile(bundle: WalletBundle): CVProfile {
  const basic = bundle.basicInfo?.data;
  return {
    fullName: basic?.fullName ?? '',
    headline: basic?.headline ?? '',
    email: basic?.email,
    phone: basic?.phone,
    dateOfBirth: basic?.dateOfBirth,
    location: basic?.location,
    githubUrl: basic?.githubUrl,
    website: basic?.website,
    summary: basic?.summary ?? '',
    skills: bundle.skills.map((s) => s.data.name),
    experiences: bundle.experiences.map((e) => e.data),
    education: bundle.education.map((e) => e.data),
    projects: bundle.projects.map((p) => p.data),
    certifications: bundle.certifications.map((c) => c.data),
    languages: bundle.languages.map((l) => l.data),
  };
}
