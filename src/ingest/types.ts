import { z } from 'zod';

// Job chuẩn hóa từ mọi nguồn (FDD 2.5) — adapter nào cũng map về schema này.
// source: freelancer | vlance | remoteok | remotive | manual

export const JOB_SOURCES = ['freelancer', 'vlance', 'remoteok', 'remotive', 'manual'] as const;
export type JobSource = (typeof JOB_SOURCES)[number];

// Phân loại job (ADR-181): employment_type + category. Adapter có tín hiệu riêng
// (remotive trả job_type + category) thì map thẳng; không có thì đoán từ title/tags
// (src/ingest/category.ts). Optional trong schema — normalize ghi COALESCE để sync
// lại không ghi đè backfill bằng NULL.
export const EMPLOYMENT_TYPES = ['freelance', 'full_time', 'contract', 'part_time'] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];

// Thứ tự ƯU TIÊN khi đoán category (bucket hẹp trước bucket rộng):
// ai_data > software > design > marketing > sales > support > finance > writing > ops_admin > product_pm
export const JOB_CATEGORIES = [
  'software',
  'ai_data',
  'design',
  'marketing',
  'sales',
  'support',
  'finance',
  'writing',
  'ops_admin',
  'product_pm',
  'other',
] as const;
export type JobCategory = (typeof JOB_CATEGORIES)[number];

export const normalizedJobSchema = z.object({
  source: z.enum(JOB_SOURCES),
  externalId: z.string().min(1),
  title: z.string().min(1),
  company: z.string().optional(),
  employmentType: z.enum(EMPLOYMENT_TYPES).optional(),
  category: z.enum(JOB_CATEGORIES).optional(),
  // z.string().url() dùng new URL() nên javascript:… vẫn "hợp lệ" — chặn scheme
  // tại ingest để không bao giờ trồng URL có thể thực thi khi render vào href (ADR-054).
  // Chuỗi không parse được URL thì để check .url() báo lỗi — refine chỉ lo scheme.
  url: z
    .string()
    .url()
    .refine(
      (v) => {
        try {
          void new URL(v);
        } catch {
          return true; // không phải URL — .url() đã bắt lỗi này
        }
        return /^https?:\/\//i.test(v);
      },
      { message: 'url chỉ chấp nhận http(s)' }
    ),
  description: z.string().min(1),
  skills: z.array(z.string()).default([]),
  budgetMin: z.number().optional(),
  budgetMax: z.number().optional(),
  currency: z.string().optional(),
  location: z.string().optional(),
  remote: z.boolean().default(false),
  postedAt: z.string().optional(), // ISO date
});

export type NormalizedJob = z.infer<typeof normalizedJobSchema>;

/** Giới hạn an toàn cho D1 (~1MB/row) — mô tả cắt ở 8.000 ký tự (AGENTS.md constraint #5). */
export const MAX_DESCRIPTION_CHARS = 8_000;

export function stripHtml(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function truncateDescription(text: string): string {
  return text.length <= MAX_DESCRIPTION_CHARS
    ? text
    : text.slice(0, MAX_DESCRIPTION_CHARS) + '…';
}
