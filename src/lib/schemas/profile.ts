import { z } from 'zod';

// Schema profile trích xuất từ CV (FDD 1.3) — dùng chung cho LLM structured output,
// validate khi lưu/đọc D1, và là nguồn sự thật cho matching/tailoring (ADR-005: không bịa).

export const experienceSchema = z.object({
  company: z.string().default(''),
  title: z.string().default(''),
  start: z.string().optional(),
  end: z.string().optional(),
  current: z.boolean().default(false),
  description: z.string().default(''),
  highlights: z.array(z.string()).default([]),
});

export const educationSchema = z.object({
  school: z.string().default(''),
  degree: z.string().default(''),
  field: z.string().optional(),
  start: z.string().optional(),
  end: z.string().optional(),
});

export const projectSchema = z.object({
  name: z.string().default(''),
  description: z.string().default(''),
  url: z.string().optional(),
  tech: z.array(z.string()).default([]),
});

export const certificationSchema = z.object({
  name: z.string(),
  issuer: z.string().optional(),
  year: z.string().optional(),
});

export const cvProfileSchema = z.object({
  fullName: z.string().default(''),
  headline: z.string().default(''),
  email: z.string().optional(),
  phone: z.string().optional(),
  dateOfBirth: z.string().optional(), // ngày sinh — form onboarding điền (ADR-015)
  location: z.string().optional(),
  githubUrl: z.string().optional(), // link GitHub — form onboarding điền (ADR-015)
  website: z.string().optional(),
  summary: z.string().default(''),
  skills: z.array(z.string()).default([]),
  experiences: z.array(experienceSchema).default([]),
  education: z.array(educationSchema).default([]),
  projects: z.array(projectSchema).default([]),
  certifications: z.array(certificationSchema).default([]),
  languages: z
    .array(z.object({ name: z.string(), level: z.string().optional() }))
    .default([]),
});

export type Experience = z.infer<typeof experienceSchema>;
export type Education = z.infer<typeof educationSchema>;
export type Project = z.infer<typeof projectSchema>;
export type CVProfile = z.infer<typeof cvProfileSchema>;

/** Parse an toàn: trả null nếu JSON không khớp schema (dữ liệu cũ/hỏng). */
export function parseCVProfile(json: string): CVProfile | null {
  try {
    const result = cvProfileSchema.safeParse(JSON.parse(json));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}
