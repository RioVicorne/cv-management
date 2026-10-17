import { z } from 'zod';

// Schema CV đã tối ưu theo vị trí (FDD 5.1, US-10) — đầu ra của tailorCvForJob (ADR-007).
// Nguyên tắc "không bịa" (ADR-005, AGENTS.md #2): mọi trường chỉ là diễn lại/lựa chọn/
// sắp xếp thông tin CÓ SẴN trong CVProfile nguồn. Kỹ năng thiếu chỉ được xuất hiện
// trong gapNote — không bao giờ được nhét vào coreSkills hay mục nào khác.

export const tailoredContactSchema = z.object({
  fullName: z.string(),
  email: z.string().optional(),
  phone: z.string().optional(),
  location: z.string().optional(),
  website: z.string().optional(),
});

// Kinh nghiệm đã "gia công": period ghép sẵn từ start/end/current của profile
export const tailoredExperienceSchema = z.object({
  company: z.string().default(''),
  title: z.string().default(''),
  period: z.string().default(''),
  highlights: z.array(z.string()).default([]),
});

export const tailoredEducationSchema = z.object({
  school: z.string().default(''),
  degree: z.string().default(''),
  period: z.string().optional(),
});

export const tailoredProjectSchema = z.object({
  name: z.string().default(''),
  description: z.string().default(''),
  tech: z.array(z.string()).default([]),
});

export const tailoredCertificationSchema = z.object({
  name: z.string(),
  issuer: z.string().optional(),
  year: z.string().optional(),
});

export const tailoredLanguageSchema = z.object({
  name: z.string(),
  level: z.string().optional(),
});

// headline/summary/coreSkills là phần cốt lõi của việc tailoring → BẮT BUỘC có
// (LLM bỏ qua sẽ bị coi là sai schema và rotate provider, xem chatJson).
// Các mục danh sách có .default([]) để LLM bỏ qua không làm hỏng cả bản CV.
export const tailoredCvSchema = z.object({
  contact: tailoredContactSchema,
  headline: z.string(),
  summary: z.string(),
  coreSkills: z.array(z.string()),
  experiences: z.array(tailoredExperienceSchema).default([]),
  education: z.array(tailoredEducationSchema).default([]),
  projects: z.array(tailoredProjectSchema).default([]),
  certifications: z.array(tailoredCertificationSchema).default([]),
  languages: z.array(tailoredLanguageSchema).default([]),
  // 1–2 câu chân thành nêu kỹ năng JD cần mà profile đang thiếu —
  // chỗ DUY NHẤT trong CV được nhắc tới kỹ năng không có trong profile
  gapNote: z.string().optional(),
});

export type TailoredCV = z.infer<typeof tailoredCvSchema>;
