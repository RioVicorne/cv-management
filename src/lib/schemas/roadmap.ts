import { z } from 'zod';

// Schema lộ trình học (FDD 4.2, bảng `roadmaps` cột `plan_json`) — dùng chung cho
// LLM structured output và validate khi đọc lại từ D1.
// Nguyên tắc "không bịa" (ADR-005): `resourceHint` chỉ là TỪ KHÓA TÌM KIẾM / tên
// tài nguyên (ví dụ "khóa AWS Cloud Practitioner trên Udemy") — tuyệt đối không có URL.

export const ROADMAP_PRIORITIES = ['bat_buoc', 'nen_co'] as const;
export const ROADMAP_RESOURCE_TYPES = ['khoa_hoc', 'tai_lieu', 'video', 'sach', 'thuc_hanh'] as const;

// Nguyên tắc "không bịa" (ADR-005): resourceHint chỉ là từ khóa tìm kiếm/tên tài nguyên —
// schema cấm URL ngay từ tầng parse, không phụ thuộc LLM nghe lời prompt.
const URL_LIKE = /https?:\/\/|www\./i;

export const roadmapStepSchema = z.object({
  order: z.coerce.number().int().min(1).default(1),
  skill: z.string().default(''),
  priority: z.enum(ROADMAP_PRIORITIES),
  title: z.string().default(''),
  why: z.string().default(''),
  resourceType: z.enum(ROADMAP_RESOURCE_TYPES),
  resourceHint: z
    .string()
    .default('')
    .refine((value) => !URL_LIKE.test(value), {
      message: 'resourceHint chỉ là từ khóa tìm kiếm/tên tài nguyên — không chứa URL',
    }),
  // coerce: LLM thỉnh thoảng trả giờ học dạng chuỗi ("12") — vẫn chấp nhận được
  estimatedHours: z.coerce.number().min(0).default(0),
});

export const roadmapSchema = z.object({
  summary: z.string().default(''),
  totalHours: z.coerce.number().min(0).default(0),
  steps: z.array(roadmapStepSchema).default([]),
});

export type RoadmapStep = z.infer<typeof roadmapStepSchema>;
export type Roadmap = z.infer<typeof roadmapSchema>;

/** Parse an toàn JSON roadmap từ D1 (plan_json) — trả null nếu JSON hỏng hoặc sai schema. */
export function parseRoadmap(json: string): Roadmap | null {
  try {
    const result = roadmapSchema.safeParse(JSON.parse(json));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}
