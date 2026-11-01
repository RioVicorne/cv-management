import { useState } from 'react';
import { ChevronDownIcon, CircleIcon, MessageCircleQuestionIcon, ShieldAlertIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { COACH_KIND_LABELS, type CoachQuestion, type InterviewCoachPrep } from '@/lib/schemas/application';

// Playbook "Chiến lược phỏng vấn" (ADR-163): render structured JSON từ task
// coach — quy trình theo từng vòng của công ty đích, mỗi vòng có mục tiêu /
// tiêu chí thắng / câu hỏi kèm STAR / checklist, kèm chiến lược xuyên suốt
// (blueprint) và câu hỏi phản phỏng vấn vòng cuối. Data panel (không phải
// form) nên được phép viền/nền khối như đối chiếu thu gọn — hard constraint #12.

const KIND_BADGE: Record<string, string> = {
  technical: 'bg-sky-100 text-sky-700 dark:bg-sky-400/15 dark:text-sky-300',
  behavioral: 'bg-violet-100 text-violet-700 dark:bg-violet-400/15 dark:text-violet-300',
  trap: 'bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300',
};

const STAR_ROWS: Array<[keyof CoachQuestion['star'], string]> = [
  ['situation', 'Tình cảnh'],
  ['task', 'Nhiệm vụ'],
  ['action', 'Hành động'],
  ['result', 'Kết quả'],
];

function QuestionCard({ question }: { question: CoachQuestion }) {
  return (
    <div className="rounded-lg border border-border bg-card p-3">
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 flex-1 text-[13px] font-semibold leading-snug text-foreground">{question.question}</p>
        <span
          className={cn('shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-semibold', KIND_BADGE[question.kind])}
        >
          {COACH_KIND_LABELS[question.kind]}
        </span>
      </div>
      <div className="mt-2 flex flex-col gap-1 rounded-md bg-muted/50 px-2.5 py-2">
        <p className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
          Mẫu trả lời STAR <span className="font-normal normal-case tracking-normal">(minh họa — thay số thật của bạn)</span>
        </p>
        {STAR_ROWS.map(([key, label]) => (
          <p key={key} className="text-[12px] leading-relaxed text-foreground/85">
            <span className="font-semibold text-foreground">{label}:</span> {question.star[key]}
          </p>
        ))}
      </div>
      {question.tip && (
        <p className="mt-2 flex items-start gap-1.5 text-[12px] leading-relaxed text-amber-800 dark:text-amber-300">
          <ShieldAlertIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>
            <span className="font-semibold">Cách hóa giải:</span> {question.tip}
          </span>
        </p>
      )}
    </div>
  );
}

export default function CoachPlaybook({ prep }: { prep: InterviewCoachPrep }) {
  const [openStage, setOpenStage] = useState<number>(0);

  return (
    <div className="flex flex-col gap-4">
      {/* Bản đồ quy trình — tự nói rõ "theo JD" hay "dự kiến" */}
      <p className="rounded-lg border border-border bg-card px-4 py-3 text-[13px] leading-relaxed text-foreground/90">
        <span className="font-semibold text-foreground">Quy trình phỏng vấn: </span>
        {prep.processOverview}
      </p>

      {/* Blueprint — chiến lược xuyên suốt mọi vòng */}
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
          Nhà tuyển dụng tìm gì
        </p>
        <p className="mt-1.5 text-[13px] leading-relaxed text-foreground/90">{prep.blueprint.hiringManagerProfile}</p>
        <ol className="mt-3 flex flex-col gap-2">
          {prep.blueprint.valueProps.map((prop, i) => (
            <li key={i} className="flex items-start gap-2.5 rounded-lg border border-border bg-card px-3 py-2.5">
              <span className="grid size-5 shrink-0 place-items-center rounded-md bg-primary/10 font-mono text-[11px] font-bold text-primary">
                {i + 1}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold leading-snug text-foreground">{prop.label}</p>
                <p className="mt-0.5 text-[12px] leading-relaxed text-muted-foreground">{prop.detail}</p>
                {prop.evidenceSkills.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {prop.evidenceSkills.map((skill) => (
                      <span
                        key={skill}
                        className="rounded bg-primary/10 px-1.5 py-0.5 text-[10.5px] font-medium text-primary"
                      >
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

      {/* Playbook từng vòng */}
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
          Chiến thắng từng vòng
        </p>
        <div className="mt-2 flex flex-col gap-2">
          {prep.stages.map((stage, i) => {
            const open = openStage === i;
            return (
              <div key={i} className={cn('rounded-lg border bg-card transition-colors', open ? 'border-border' : 'border-border/70')}>
                <button
                  type="button"
                  onClick={() => setOpenStage(open ? -1 : i)}
                  aria-expanded={open}
                  className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left"
                >
                  <span className="grid size-5 shrink-0 place-items-center rounded-full bg-muted font-mono text-[10.5px] font-bold text-muted-foreground">
                    {i + 1}
                  </span>
                  <span className="min-w-0 flex-1 text-[13.5px] font-semibold leading-snug text-foreground">{stage.label}</span>
                  <span className="hidden shrink-0 font-mono text-[10px] uppercase tracking-wide text-muted-foreground sm:inline">
                    {stage.timelineHint}
                  </span>
                  <ChevronDownIcon
                    className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')}
                    aria-hidden="true"
                  />
                </button>
                {open && (
                  <div className="flex flex-col gap-3 border-t border-border px-3 py-3">
                    <div className="flex flex-col gap-2 sm:flex-row sm:gap-3">
                      <p className="min-w-0 flex-1 text-[12.5px] leading-relaxed text-foreground/85">
                        <span className="font-semibold text-foreground">Vòng này kiểm tra: </span>
                        {stage.goal}
                      </p>
                      <p className="min-w-0 flex-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[12.5px] leading-relaxed text-emerald-900 dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-200">
                        <span className="font-semibold">Tiêu chí thắng: </span>
                        {stage.winStrategy}
                      </p>
                    </div>
                    <ul className="flex flex-col gap-1">
                      {stage.prep.map((item, j) => (
                        <li key={j} className="flex items-start gap-1.5 text-[12px] leading-relaxed text-muted-foreground">
                          <CircleIcon className="mt-1 size-2.5 shrink-0 text-border" aria-hidden="true" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                    <div className="flex flex-col gap-2">
                      {stage.questions.map((q, j) => (
                        <QuestionCard key={j} question={q} />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Câu hỏi phản phỏng vấn — vòng cuối */}
      <div>
        <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
          <MessageCircleQuestionIcon className="size-3.5" aria-hidden="true" />
          Câu hỏi nên hỏi lại (vòng cuối)
        </p>
        <ol className="mt-2 flex flex-col gap-2">
          {prep.reverseQuestions.map((item, i) => (
            <li key={i} className="flex items-start gap-2.5">
              <span className="mt-0.5 font-mono text-[11px] font-bold text-muted-foreground">{i + 1}.</span>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-medium leading-snug text-foreground">{item.question}</p>
                <p className="mt-0.5 text-[12px] leading-relaxed text-muted-foreground">{item.why}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>

      <p className="text-[10.5px] leading-relaxed text-muted-foreground">
        Khung thời gian chỉ là ước lượng tương đối — mốc thật do bạn đặt vào lịch ứng tuyển. Số liệu trong mẫu trả lời
        STAR là minh họa: thay bằng kết quả thật của bạn trước khi dùng.
      </p>
    </div>
  );
}
