import { z } from 'zod';

// Job chuẩn hóa từ mọi nguồn (FDD 2.5) — adapter nào cũng map về schema này.
// source: freelancer | vlance | remoteok | remotive | manual

export const JOB_SOURCES = ['freelancer', 'vlance', 'remoteok', 'remotive', 'manual'] as const;
export type JobSource = (typeof JOB_SOURCES)[number];

export const normalizedJobSchema = z.object({
  source: z.enum(JOB_SOURCES),
  externalId: z.string().min(1),
  title: z.string().min(1),
  company: z.string().optional(),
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
