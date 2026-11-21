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

// ===== Lộ trình ứng tuyển: bước hành trình do AI sinh lần đầu (theo JD + đối
// chiếu), user tick/thêm/sửa/xóa sau đó; bước cuối chốt offer/reject. =====

/** Trạng thái 1 bước lộ trình. 'skipped' = bỏ qua (không tính vào tiến độ). */
export const STEP_STATES = ['pending', 'done', 'skipped'] as const;
export type StepState = (typeof STEP_STATES)[number];

/** Kết quả cuối của hành trình ứng tuyển: đậu (nhận offer) / rớt. */
export const STEP_OUTCOMES = ['offer', 'reject'] as const;
export type StepOutcome = (typeof STEP_OUTCOMES)[number];

/** 1 vòng trong kế hoạch phỏng vấn do LLM sinh — dùng seed application_steps. */
export const interviewPlanStageSchema = z.object({
  label: z.string().trim().min(1).max(60),
  focus: z.string().trim().min(1).max(400),
  prep: z.array(z.string().trim().min(1).max(200)).min(1).max(5),
  timelineHint: z.string().trim().min(1).max(120),
});

export const interviewPlanSchema = z.object({
  stages: z.array(interviewPlanStageSchema).min(3).max(7),
});

export type InterviewPlanStage = z.infer<typeof interviewPlanStageSchema>;
export type InterviewPlan = z.infer<typeof interviewPlanSchema>;

// ===== Chiến lược phỏng vấn (ADR-163): playbook thắng TỪNG VÒNG của quy trình
// công ty đích — JD nêu rõ quy trình thì chép đúng (số vòng 1–8 tùy JD), không
// thì dự kiến theo chuẩn vị trí (processOverview tự gõ nhãn rõ trường hợp nào).
// STAR cho phép số liệu minh họa (artifact luyện tập — UI ghi chú "thay số
// thật"); không phải content CV, không bao giờ inject vào tailored CV (ADR-005).

/** Loại câu hỏi trong playbook — technical / behavioral / trap (câu bẫy). */
export const COACH_QUESTION_KINDS = ['technical', 'behavioral', 'trap'] as const;
export type CoachQuestionKind = (typeof COACH_QUESTION_KINDS)[number];

export const COACH_KIND_LABELS: Record<CoachQuestionKind, string> = {
  technical: 'Kỹ thuật',
  behavioral: 'Hành vi',
  trap: 'Câu bẫy',
};

const coachQuestionSchema = z
  .object({
    question: z.string().trim().min(1).max(200),
    kind: z.enum(COACH_QUESTION_KINDS),
    star: z.object({
      situation: z.string().trim().min(1).max(220),
      task: z.string().trim().min(1).max(140),
      action: z.string().trim().min(1).max(320),
      result: z.string().trim().min(1).max(200),
    }),
    tip: z.string().trim().max(200).nullable(),
  })
  // Câu bẫy bắt buộc có tip khác rỗng (cách nhận diện + hóa giải) — chặn ở schema.
  .refine((q) => q.kind !== 'trap' || (q.tip ?? '').trim().length > 0, {
    message: 'Câu trap phải có tip (cách hóa giải).',
  });

export const coachStageSchema = z.object({
  label: z.string().trim().min(1).max(60),
  timelineHint: z.string().trim().min(1).max(120),
  goal: z.string().trim().min(1).max(220),
  winStrategy: z.string().trim().min(1).max(260),
  prep: z.array(z.string().trim().min(1).max(140)).min(2).max(3),
  questions: z.array(coachQuestionSchema).min(1).max(2),
});

export const interviewCoachSchema = z.object({
  processOverview: z.string().trim().min(1).max(400),
  stages: z.array(coachStageSchema).min(1).max(8),
  blueprint: z.object({
    hiringManagerProfile: z.string().trim().min(1).max(400),
    valueProps: z
      .array(
        z.object({
          label: z.string().trim().min(1).max(80),
          detail: z.string().trim().min(1).max(250),
          // Không cap số lượng: model hay liệt kê 7–8 kỹ năng (đã dính
          // schema_error thật) — chốt bằng prompt "2–4 kỹ năng" là đủ, UI chip
          // co giãn tự nhiên.
          evidenceSkills: z.array(z.string().trim().min(1).max(60)),
        })
      )
      .length(3),
  }),
  reverseQuestions: z
    .array(z.object({ question: z.string().trim().min(1).max(200), why: z.string().trim().min(1).max(150) }))
    .length(3),
});

export type CoachQuestion = z.infer<typeof coachQuestionSchema>;
export type CoachStage = z.infer<typeof coachStageSchema>;
export type InterviewCoachPrep = z.infer<typeof interviewCoachSchema>;

export const generateCoachSchema = z.object({
  force: z.boolean().optional(),
  // ADR-308: client thấy job chết (tim ngưng) → chốt + hoàn credit NGAY,
  // không sinh mới, không tốn thêm gì.
  release: z.boolean().optional(),
});

export const addStepSchema = z.object({
  label: z.string().trim().min(1, 'Tên bước không được để trống.').max(60),
});

export const updateStepSchema = z
  .object({
    state: z.enum(STEP_STATES).optional(),
    label: z.string().trim().min(1).max(60).optional(),
    outcome: z.enum(STEP_OUTCOMES).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Body rỗng.' });

export const generatePlanSchema = z.object({
  force: z.boolean().optional(),
});

export type UpdateStepInput = z.infer<typeof updateStepSchema>;
