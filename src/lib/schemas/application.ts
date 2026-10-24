import { z } from 'zod';

// Schema hành trình ứng tuyển (ADR-080, migration 0010) — validate body API
// applications/board-columns/events theo cùng nguyên tắc wallet: route mỏng,
// service + schema giữ phần validate.

/** Hành động quyết định ở khối Quyết định: cho lên bảng (shortlist) / bỏ qua. */
export const APPLICATION_ACTIONS = ['shortlist', 'dismiss'] as const;

/** Loại sự kiện lịch ứng tuyển. */
export const EVENT_KINDS = ['deadline', 'interview', 'followup', 'reminder'] as const;

export type ApplicationAction = (typeof APPLICATION_ACTIONS)[number];
export type EventKind = (typeof EVENT_KINDS)[number];

/** Nhãn tiếng Việt hiển thị theo loại sự kiện (calendar + dialog thêm hạn). */
export const EVENT_KIND_LABELS: Record<EventKind, string> = {
  deadline: 'Hạn nộp',
  interview: 'Phỏng vấn',
  followup: 'Nhắc theo dõi',
  reminder: 'Lưu ý',
};

// datetime-local truyền "YYYY-MM-DDTHH:mm" (có thể kèm :ss) — sort chuỗi ISO
// ra đúng thứ tự thời gian ở D1.
const ISO_LOCAL_DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;

export const decideMatchSchema = z.object({
  jobId: z.string().min(1),
  action: z.enum(APPLICATION_ACTIONS),
});

export const moveApplicationSchema = z
  .object({
    columnId: z.string().min(1).optional(),
    position: z.number().int().min(0).optional(),
    note: z.string().max(2000).nullable().optional(),
  })
  .refine((v) => v.columnId !== undefined || v.position !== undefined || v.note !== undefined, {
    message: 'Cần ít nhất một trong columnId / position / note.',
  });

export const createBoardColumnSchema = z.object({
  label: z.string().trim().min(1, 'Tên cột không được để trống.').max(40),
});

export const renameBoardColumnSchema = createBoardColumnSchema;

export const reorderBoardColumnsSchema = z.object({
  order: z.array(z.string().min(1)).min(1),
});

export const createEventSchema = z.object({
  applicationId: z.string().min(1).nullable().optional(),
  kind: z.enum(EVENT_KINDS),
  title: z.string().trim().min(1, 'Tiêu đề không được để trống.').max(120),
  startsAt: z.string().regex(ISO_LOCAL_DATETIME, 'Thời gian phải đúng định dạng YYYY-MM-DDTHH:mm.'),
  notes: z.string().max(500).nullable().optional(),
});

export const updateEventSchema = z
  .object({
    kind: z.enum(EVENT_KINDS).optional(),
    title: z.string().trim().min(1).max(120).optional(),
    startsAt: z.string().regex(ISO_LOCAL_DATETIME).optional(),
    notes: z.string().max(500).nullable().optional(),
    done: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Body rỗng.' });

export type DecideMatchInput = z.infer<typeof decideMatchSchema>;
export type MoveApplicationInput = z.infer<typeof moveApplicationSchema>;
export type CreateEventInput = z.infer<typeof createEventSchema>;
export type UpdateEventInput = z.infer<typeof updateEventSchema>;
