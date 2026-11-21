// Chiến lược phỏng vấn (ADR-163) — PHẦN TỬ NỘI DUNG cho luồng vòng của trang
// Lộ trình ứng tuyển. ADR-172 (pattern c-stepper-19 của Reui): bar vòng NGANG
// (tiles + connector + panel MỘT vòng) nằm ở ApplyBriefPage; ADR-173: panel
// vòng chia HAI CỘT — "Việc cần làm" (PrepSteps: prep ĐÁNH SỐ từng bước) và
// "Dự đoán của AI" (StagePredictions: tiêu chí thắng + câu hỏi STAR, ghi rõ
// nguồn dự đoán). Module cũng giữ tham chiếu blueprint & câu hỏi ngược
// (CoachReferences) và loading full-height JD/CV (ADR-251).
// Thang chữ 11/13/15/22 (ADR-167); khối nhấn nền
// tint toàn phần, không sọc viền trái (impeccable BAN 1).

import { useEffect, useState } from 'react';
import { ChevronDownIcon, ShieldAlertIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { COACH_KIND_LABELS, type CoachQuestion, type InterviewCoachPrep } from '@/lib/schemas/application';

export type CoachStage = InterviewCoachPrep['stages'][number];

const KIND_BADGE: Record<string, string> = {
  technical: 'bg-sky-100 text-sky-700',
  behavioral: 'bg-violet-100 text-violet-700',
  trap: 'bg-amber-100 text-amber-800',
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
        <p className="mt-2 flex items-start gap-1.5 text-[13px] leading-relaxed text-amber-800">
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
      <div className="rounded-md border border-emerald-200/70 bg-emerald-50/80 px-3.5 py-2.5">
        <p className="text-[13px] leading-relaxed text-emerald-900">
          <span className="font-bold">Tiêu chí thắng: </span>
          <span className="text-emerald-800/90">{stage.winStrategy}</span>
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

/** Dashed ring (r=7, pathLength 44, dash 3 1) cho tile "chưa tới" của stepper. */
export function StageRing() {
  return (
    <svg viewBox="0 0 16 16" fill="none" strokeWidth={1.6} className="size-4.5" aria-hidden="true">
      <circle cx="8" cy="8" r="7" pathLength={44} strokeDasharray="3 1" className="stroke-border" />
    </svg>
  );
}

/**
 * Loading toàn pane cho fetch và sinh playbook (ADR-251).
 */
export function CoachLoadingState({ fetching = false }: { fetching?: boolean }) {
  const [phase, setPhase] = useState(0);
  useEffect(() => {
    if (fetching) return;
    const t = setInterval(() => setPhase((p) => Math.min(p + 1, COACH_PHASES.length - 1)), 9000);
    return () => clearInterval(t);
  }, [fetching]);
  return (
    <div className="flex min-h-[20rem] flex-1 flex-col items-center justify-center overflow-hidden px-5 py-8 text-center sm:min-h-[24rem] sm:px-8">
      <svg viewBox="0 0 288 200" className="mb-4 h-44 w-64 shrink-0 sm:mb-5 sm:h-52 sm:w-72" fill="none" aria-hidden="true">
        <ellipse cx="144" cy="100" rx="112" ry="67" className="stroke-border/80" strokeDasharray="2 7" />
        <g className="origin-center motion-safe:animate-[spin_24s_linear_infinite]">
          <circle cx="32" cy="100" r="4" className="fill-primary" />
          <circle cx="256" cy="100" r="3" className="fill-emerald-500" />
          <circle cx="144" cy="33" r="2.5" className="fill-primary/60" />
        </g>
        <path d="M64 100h24m112 0h24" className="stroke-border" strokeDasharray="3 5" />
        <rect x="94" y="35" width="100" height="130" rx="13" className="fill-card stroke-border" />
        <rect x="109" y="51" width="34" height="17" rx="5" className="fill-primary/10" />
        <text x="126" y="63" textAnchor="middle" className="fill-primary font-mono text-[8px] font-bold">JD</text>
        <rect x="109" y="79" width="67" height="5" rx="2.5" className="fill-foreground/15" />
        <rect x="109" y="92" width="57" height="4" rx="2" className="fill-foreground/10" />
        <rect x="109" y="105" width="67" height="3" rx="1.5" className="fill-primary/20 motion-safe:animate-pulse" />
        <rect x="109" y="117" width="49" height="4" rx="2" className="fill-foreground/10" />
        <rect x="109" y="130" width="62" height="4" rx="2" className="fill-foreground/10" />
        <rect x="109" y="144" width="34" height="5" rx="2.5" className="fill-emerald-500/35 motion-safe:animate-pulse" />
        <rect x="190" y="76" width="62" height="43" rx="10" className="fill-card stroke-border" />
        <rect x="200" y="87" width="15" height="19" rx="4" className="fill-emerald-500/15" />
        <path d="m204 96 3 3 5-6" className="stroke-emerald-600" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" />
        <rect x="220" y="88" width="22" height="4" rx="2" className="fill-foreground/15" />
        <rect x="220" y="97" width="17" height="3" rx="1.5" className="fill-foreground/10" />
      </svg>
      <p role="status" aria-live="polite" className="text-[15px] font-semibold text-foreground">
        {fetching ? 'Đang mở lộ trình ứng tuyển…' : COACH_PHASES[phase]}
      </p>
      <p className="mt-1.5 max-w-sm text-[13px] leading-relaxed text-muted-foreground">
        {fetching
          ? 'Đang tải thông tin vị trí, tiến độ và nội dung chuẩn bị.'
          : 'Đang ghép yêu cầu trong JD với kinh nghiệm và kỹ năng của bạn.'}
      </p>
      {!fetching && (
        <p className="mt-2 max-w-sm text-[11px] leading-relaxed text-foreground/55">
          Tải lại trang không mất lần tạo này — lần tạo được ghi lại ở server, mở lại sẽ tiếp tục theo dõi, không trừ credit lần hai.
        </p>
      )}
      <div className="mt-6 h-1 w-full max-w-sm overflow-hidden rounded-full bg-muted" aria-hidden="true">
        <div className="h-full w-1/3 rounded-full bg-primary motion-safe:animate-[coach-loading-line_1.4s_ease-in-out_infinite]" />
      </div>
    </div>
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
