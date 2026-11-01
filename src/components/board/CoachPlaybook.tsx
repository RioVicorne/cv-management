// Chiến lược phỏng vấn (ADR-163) — PHẦN TỬ NỘI DUNG cho luồng vòng của trang
// Lộ trình ứng tuyển. ADR-172 (pattern c-stepper-19 của Reui): bar vòng NGANG
// (tiles + connector + panel MỘT vòng) nằm ở ApplyBriefPage; ADR-173: panel
// vòng chia HAI CỘT — "Việc cần làm" (PrepSteps: prep ĐÁNH SỐ từng bước) và
// "Dự đoán của AI" (StagePredictions: tiêu chí thắng + câu hỏi STAR, ghi rõ
// nguồn dự đoán). Module cũng giữ tham chiếu blueprint & câu hỏi ngược
// (CoachReferences) và skeleton trạng thái đang sinh (spinner nằm trong node 1
// của bar + dòng tiến trình tự chạy — giữ tinh thần ADR-169/170: skeleton tự
// thân là loading indicator). Thang chữ 11/13/15/22 (ADR-167); khối nhấn nền
// tint toàn phần, không sọc viền trái (impeccable BAN 1).

import { useEffect, useState } from 'react';
import { ChevronDownIcon, Loader2Icon, ShieldAlertIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { COACH_KIND_LABELS, type CoachQuestion, type InterviewCoachPrep } from '@/lib/schemas/application';

export type CoachStage = InterviewCoachPrep['stages'][number];

const KIND_BADGE: Record<string, string> = {
  technical: 'bg-sky-100 text-sky-700 dark:bg-sky-400/15 dark:text-sky-300',
  behavioral: 'bg-violet-100 text-violet-700 dark:bg-violet-400/15 dark:text-violet-300',
  trap: 'bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300',
};

const STAR_ROWS: Array<[keyof CoachQuestion['star'], string]> = [
  ['situation', 'Tình huống'],
  ['task', 'Nhiệm vụ'],
  ['action', 'Hành động'],
  ['result', 'Kết quả'],
];

function QuestionBlock({ question }: { question: CoachQuestion }) {
  return (
    <div className="py-4 first:pt-3 last:pb-0">
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 flex-1 text-[13px] font-semibold leading-snug text-foreground">“{question.question}”</p>
        <span className={cn('shrink-0 rounded px-1.5 py-0.5 text-[11px] font-semibold', KIND_BADGE[question.kind])}>
          {COACH_KIND_LABELS[question.kind]}
        </span>
      </div>
      <div className="mt-2 rounded-md bg-muted/60 px-3 py-2">
        {STAR_ROWS.map(([key, label]) => (
          <p key={key} className="flex gap-2.5 py-0.5 text-[13px] leading-relaxed text-foreground/85">
            <span className="w-[68px] shrink-0 pt-px text-[11px] font-bold uppercase tracking-wide text-foreground/60">
              {label}
            </span>
            <span className="min-w-0 flex-1">{question.star[key]}</span>
          </p>
        ))}
      </div>
      {question.tip && (
        <p className="mt-2 flex items-start gap-1.5 text-[13px] leading-relaxed text-amber-800 dark:text-amber-300">
          <ShieldAlertIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>
            <span className="font-semibold">Hóa giải:</span> {question.tip}
          </span>
        </p>
      )}
    </div>
  );
}

/**
 * Tab "Việc cần làm" (ADR-173) — checklist prep ĐÁNH SỐ bước (bước 1, bước 2…)
 * theo đúng ngôn ngữ node của stepper: vòng tròn mono nhỏ + nội dung thật.
 */
export function PrepSteps({ prep }: { prep: string[] }) {
  if (prep.length === 0) return null;
  return (
    <ol className="mt-3 flex flex-col gap-2.5">
      {prep.map((item, j) => (
        <li key={j} className="flex items-start gap-2.5">
          <span
            className="mt-px grid size-5 shrink-0 place-items-center rounded-full bg-muted font-mono text-[11px] font-bold text-foreground/70"
            aria-hidden="true"
          >
            {j + 1}
          </span>
          <p className="min-w-0 flex-1 text-[13px] leading-relaxed text-foreground/80">{item}</p>
        </li>
      ))}
    </ol>
  );
}

/**
 * Tab "Dự đoán AI" (ADR-173) — những gì LLM ĐOÁN về vòng này: khối tint "Tiêu
 *  chí thắng" (đoán interviewer đang tìm gì) + các câu hỏi có thể gặp kèm mẫu
 * STAR. Note nguồn gốc dự đoán ngay cuối — brand honest (ADR-005), không để
 * dự đoán đọc như sự thật chắc chắn.
 */
export function StagePredictions({ stage }: { stage: CoachStage }) {
  return (
    <div className="flex flex-col">
      <div className="rounded-md border border-emerald-200/70 bg-emerald-50/80 px-3.5 py-2.5 dark:border-emerald-400/20 dark:bg-emerald-400/10">
        <p className="text-[13px] leading-relaxed text-emerald-900 dark:text-emerald-100">
          <span className="font-bold">Tiêu chí thắng: </span>
          <span className="text-emerald-800/90 dark:text-emerald-200/90">{stage.winStrategy}</span>
        </p>
      </div>

      {stage.questions.length > 0 && (
        <div className="mt-4 flex flex-col divide-y divide-border border-t border-border">
          {stage.questions.map((q, j) => (
            <QuestionBlock key={j} question={q} />
          ))}
        </div>
      )}

      <p className="mt-4 text-[11px] leading-relaxed text-foreground/60">
        Dự đoán do AI sinh theo JD và hồ sơ của bạn: vòng phỏng vấn thật có thể khác, mẫu STAR là khung minh họa để bạn thay bằng chuyện thật.
      </p>
    </div>
  );
}

const COACH_PHASES = [
  'Đang đọc JD của vị trí này…',
  'Đang đối chiếu với hồ sơ của bạn…',
  'Đang viết chiến lược từng vòng…',
];

/** Dashed ring (r=7, pathLength 44, dash 3 1) — đúng hình tile "chưa tới" của
 *  bar thật; spin = vòng đang được AI xử lý (arc quay quanh, nguồn c-stepper-19). */
export function StageRing({ spin = false }: { spin?: boolean }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" strokeWidth={1.6} className="size-4.5" aria-hidden="true">
      <circle cx="8" cy="8" r="7" pathLength={44} strokeDasharray="3 1" className="stroke-border" />
      {spin && (
        <circle
          cx="8"
          cy="8"
          r="7"
          pathLength={44}
          strokeDasharray="17 27"
          strokeDashoffset="14.4"
          className="origin-center stroke-foreground motion-safe:animate-spin"
        />
      )}
    </svg>
  );
}

/**
 * Skeleton trạng thái sinh playbook (ADR-169/170, dời sang bố cục bar ngang
 * ADR-172): bar tiles shimmer đúng hình kết quả — node vòng 1 mang ring quay,
 * các node còn lại + label giả shimmer; panel dưới có dòng trạng thái tiến
 * trình tự chạy (9s/bước) + khối skeleton đúng hình nội dung vòng thật.
 */
export function CoachSkeleton() {
  const [phase, setPhase] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setPhase((p) => Math.min(p + 1, COACH_PHASES.length - 1)), 9000);
    return () => clearInterval(t);
  }, []);
  return (
    <>
      <div className="border-b border-border bg-muted/60 p-1.5 dark:bg-input/50">
        <div className="flex items-center gap-0.5" aria-hidden="true">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className={cn('flex min-w-0 items-center gap-0.5', i < 3 && 'flex-auto')}>
              <span
                className={cn(
                  'grid size-8.5 shrink-0 place-items-center rounded-lg',
                  i === 0 ? 'bg-transparent' : 'animate-pulse bg-background/70'
                )}
              >
                <StageRing spin={i === 0} />
              </span>
              {i < 3 && <span className="hidden h-3 w-16 animate-pulse rounded bg-background/60 @min-xl:block" />}
              {i < 3 && <span className="size-3.5 shrink-0 animate-pulse rounded bg-background/40" />}
            </div>
          ))}
        </div>
      </div>
      <div className="p-4 sm:p-6">
        <p role="status" aria-live="polite" className="flex items-center gap-2 text-[13px] font-medium text-foreground">
          <Loader2Icon className="size-3.5 shrink-0 animate-spin" aria-hidden="true" />
          {COACH_PHASES[phase]}
        </p>
        <div className="mt-4 flex flex-col gap-2.5" aria-hidden="true">
          <div className="h-3 w-3/5 animate-pulse rounded bg-muted" />
          <div className="h-12 animate-pulse rounded-md bg-emerald-50/90 dark:bg-emerald-400/10" />
          <div className="h-3 w-5/6 animate-pulse rounded bg-muted/70" />
          <div className="h-3 w-2/3 animate-pulse rounded bg-muted/70" />
          <div className="h-24 animate-pulse rounded-md bg-muted/60" />
        </div>
      </div>
    </>
  );
}

/** Tham chiếu phụ dưới panel: 3 USP nên đánh ở mọi vòng + 3 câu hỏi nên hỏi
 *  lại ở vòng cuối — hairline rows (chia bởi divide-y của khu phụ ở trang). */
export function CoachReferences({ prep }: { prep: InterviewCoachPrep }) {
  const [openBlueprint, setOpenBlueprint] = useState(false);
  const [openReverse, setOpenReverse] = useState(false);

  return (
    <>
      <div>
        <button
          type="button"
          onClick={() => setOpenBlueprint((v) => !v)}
          aria-expanded={openBlueprint}
          className="flex w-full items-center gap-2 py-3 text-left"
        >
          <ChevronDownIcon
            className={cn('size-4 shrink-0 text-muted-foreground transition-transform', openBlueprint && 'rotate-180')}
            aria-hidden="true"
          />
          <span className="min-w-0 flex-1">
            <span className="text-[13px] font-semibold text-foreground">3 điểm mạnh nên đánh ở mọi vòng</span>
            {!openBlueprint && (
              <span className="mt-0.5 block truncate text-[13px] text-foreground/60">
                {prep.blueprint.valueProps.map((v) => v.label).join(' · ')}
              </span>
            )}
          </span>
        </button>
        {openBlueprint && (
          <div className="flex flex-col gap-3 pb-4 pl-6">
            <p className="text-[13px] leading-relaxed">
              <span className="font-semibold text-foreground">Nhà tuyển dụng tìm: </span>
              <span className="text-foreground/80">{prep.blueprint.hiringManagerProfile}</span>
            </p>
            <ol className="flex flex-col gap-3">
              {prep.blueprint.valueProps.map((prop, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="mt-px font-mono text-[11px] font-bold text-primary">{i + 1}.</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-semibold leading-snug text-foreground">{prop.label}</p>
                    <p className="mt-0.5 text-[13px] leading-relaxed text-foreground/75">{prop.detail}</p>
                    {prop.evidenceSkills.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {prop.evidenceSkills.map((skill) => (
                          <span key={skill} className="rounded bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary">
                            {skill}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>

      <div>
        <button
          type="button"
          onClick={() => setOpenReverse((v) => !v)}
          aria-expanded={openReverse}
          className="flex w-full items-center gap-2 py-3 text-left"
        >
          <ChevronDownIcon
            className={cn('size-4 shrink-0 text-muted-foreground transition-transform', openReverse && 'rotate-180')}
            aria-hidden="true"
          />
          <span className="text-[13px] font-semibold text-foreground">3 câu hỏi nên hỏi lại ở vòng cuối</span>
        </button>
        {openReverse && (
          <ol className="flex flex-col gap-3 pb-4 pl-6">
            {prep.reverseQuestions.map((item, i) => (
              <li key={i} className="flex items-start gap-2">
                <span className="mt-px font-mono text-[11px] font-bold text-foreground/60">{i + 1}.</span>
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-medium leading-snug text-foreground">{item.question}</p>
                  <p className="mt-0.5 text-[13px] leading-relaxed text-foreground/75">{item.why}</p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>

      <p className="py-3 text-[11px] leading-relaxed text-foreground/60">
        Khung thời gian chỉ là ước lượng tương đối — mốc thật do bạn đặt vào lịch ứng tuyển. Mẫu trả lời STAR là minh họa:
        thay bằng kết quả thật của bạn trước khi dùng.
      </p>
    </>
  );
}
