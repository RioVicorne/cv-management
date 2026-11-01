import { useState } from 'react';
import {
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CircleIcon,
  ShieldAlertIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { COACH_KIND_LABELS, type CoachQuestion, type InterviewCoachPrep } from '@/lib/schemas/application';

// Playbook "Chiến lược phỏng vấn" (ADR-163) — trình bày THEO TỪNG TẦNG (vòng):
// một vòng hiển thị tại một thời điểm (chip chọn vòng + điều hướng trước/sau),
// chiến lược xuyên suốt + câu hỏi phản phỏng vấn thu gọn ở dưới để mặt chính
// luôn gọn. Data panel (không phải form) nên dùng khung viền như đối chiếu
// thu gọn — hard constraint #12.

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

function StarAnswer({ question }: { question: CoachQuestion }) {
  return (
    <div className="mt-2 rounded-md bg-muted/50 px-3 py-2">
      {STAR_ROWS.map(([key, label]) => (
        <p key={key} className="flex gap-2 py-0.5 text-[12px] leading-relaxed text-foreground/85">
          <span className="w-16 shrink-0 pt-px text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
            {label}
          </span>
          <span className="min-w-0 flex-1">{question.star[key]}</span>
        </p>
      ))}
    </div>
  );
}

function QuestionBlock({ question }: { question: CoachQuestion }) {
  return (
    <div className="py-3">
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 flex-1 text-[13px] font-semibold leading-snug text-foreground">“{question.question}”</p>
        <span className={cn('shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold', KIND_BADGE[question.kind])}>
          {COACH_KIND_LABELS[question.kind]}
        </span>
      </div>
      <StarAnswer question={question} />
      {question.tip && (
        <p className="mt-2 flex items-start gap-1.5 text-[12px] leading-relaxed text-amber-800 dark:text-amber-300">
          <ShieldAlertIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>
            <span className="font-semibold">Hóa giải:</span> {question.tip}
          </span>
        </p>
      )}
    </div>
  );
}

export default function CoachPlaybook({ prep }: { prep: InterviewCoachPrep }) {
  const [stageIdx, setStageIdx] = useState(0);
  const [openBlueprint, setOpenBlueprint] = useState(false);
  const [openReverse, setOpenReverse] = useState(false);
  const stage = prep.stages[Math.min(stageIdx, prep.stages.length - 1)];
  const multi = prep.stages.length > 1;
  const atFirst = stageIdx === 0;
  const atLast = stageIdx >= prep.stages.length - 1;

  return (
    <div className="flex flex-col gap-4">
      {/* Bản đồ quy trình — văn thuần, tự nói rõ "theo JD" hay "dự kiến" */}
      <p className="text-[13px] leading-relaxed text-foreground/90">{prep.processOverview}</p>

      {/* Chọn tầng/vòng — chip ngang cuộn được (ngôn ngữ chip của board) */}
      {multi && (
        <div className="flex gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="Chọn vòng phỏng vấn">
          {prep.stages.map((s, i) => (
            <button
              key={i}
              type="button"
              role="tab"
              aria-selected={i === stageIdx}
              onClick={() => setStageIdx(i)}
              className={cn(
                'flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12.5px] transition-colors',
                i === stageIdx
                  ? 'border-foreground bg-foreground font-semibold text-background'
                  : 'border-border bg-card text-muted-foreground hover:text-foreground'
              )}
            >
              <span
                className={cn(
                  'font-mono text-[10.5px] font-bold',
                  i === stageIdx ? 'text-background/70' : 'text-muted-foreground/70'
                )}
              >
                {i + 1}
              </span>
              <span className="max-w-[160px] truncate">{s.label}</span>
            </button>
          ))}
        </div>
      )}

      {/* Nội dung của MỘT vòng — toàn bộ thứ cần để thắng tầng này */}
      <div className="rounded-lg border border-border bg-card px-4 py-3.5">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="min-w-0 text-[14.5px] font-bold leading-snug text-foreground">
            {multi && <span className="mr-1.5 font-mono text-[12px] font-bold text-muted-foreground">V{stageIdx + 1}</span>}
            {stage.label}
          </h3>
          {multi && (
            <span className="shrink-0 font-mono text-[10.5px] font-semibold tabular-nums text-muted-foreground">
              {stageIdx + 1}/{prep.stages.length}
            </span>
          )}
        </div>
        <p className="mt-0.5 font-mono text-[10px] uppercase tracking-wide text-muted-foreground">⏱ {stage.timelineHint}</p>

        <p className="mt-3 text-[13px] leading-relaxed text-foreground/85">
          <span className="font-semibold text-foreground">Vòng này kiểm tra: </span>
          {stage.goal}
        </p>
        <p className="mt-2.5 border-l-2 border-emerald-500/70 pl-3 text-[13px] leading-relaxed text-foreground">
          <span className="font-semibold">Tiêu chí thắng: </span>
          {stage.winStrategy}
        </p>

        <ul className="mt-3 flex flex-col gap-1.5">
          {stage.prep.map((item, j) => (
            <li key={j} className="flex items-start gap-2 text-[12.5px] leading-relaxed text-muted-foreground">
              <CircleIcon className="mt-1 size-2.5 shrink-0 text-border" aria-hidden="true" />
              <span>{item}</span>
            </li>
          ))}
        </ul>

        <div className="mt-3 flex flex-col divide-y divide-border border-t border-border">
          {stage.questions.map((q, j) => (
            <QuestionBlock key={j} question={q} />
          ))}
        </div>
      </div>

      {/* Điều hướng walkthrough các tầng */}
      {multi && (
        <div className="flex items-center justify-between">
          <Button
            variant="outline"
            size="sm"
            className="h-8 gap-1 px-3 text-xs"
            disabled={atFirst}
            onClick={() => setStageIdx((i) => Math.max(0, i - 1))}
          >
            <ChevronLeftIcon className="size-3.5" /> Vòng trước
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-8 gap-1 px-3 text-xs"
            disabled={atLast}
            onClick={() => setStageIdx((i) => Math.min(prep.stages.length - 1, i + 1))}
          >
            Vòng sau <ChevronRightIcon className="size-3.5" />
          </Button>
        </div>
      )}

      {/* Thu gọn: chiến lược xuyên suốt — collapsed hiện sẵn 3 nhãn USP để quét nhanh */}
      <div className="rounded-lg border border-border/70">
        <button
          type="button"
          onClick={() => setOpenBlueprint((v) => !v)}
          aria-expanded={openBlueprint}
          className="flex w-full items-center gap-2 px-3.5 py-2.5 text-left"
        >
          <ChevronDownIcon
            className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', openBlueprint && 'rotate-180')}
            aria-hidden="true"
          />
          <span className="min-w-0 flex-1">
            <span className="text-[12.5px] font-semibold text-foreground">
              Chiến lược xuyên suốt — 3 điểm mạnh nên đánh ở mọi vòng
            </span>
            {!openBlueprint && (
              <span className="mt-0.5 block truncate text-[11.5px] text-muted-foreground">
                {prep.blueprint.valueProps.map((v) => v.label).join(' · ')}
              </span>
            )}
          </span>
        </button>
        {openBlueprint && (
          <div className="flex flex-col gap-2.5 border-t border-border px-3.5 py-3">
            <p className="text-[12.5px] leading-relaxed text-muted-foreground">
              <span className="font-semibold text-foreground">Nhà tuyển dụng tìm: </span>
              {prep.blueprint.hiringManagerProfile}
            </p>
            <ol className="flex flex-col gap-2">
              {prep.blueprint.valueProps.map((prop, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="mt-px font-mono text-[11px] font-bold text-primary">{i + 1}.</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-semibold leading-snug text-foreground">{prop.label}</p>
                    <p className="mt-0.5 text-[12px] leading-relaxed text-muted-foreground">{prop.detail}</p>
                    {prop.evidenceSkills.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {prop.evidenceSkills.map((skill) => (
                          <span key={skill} className="rounded bg-primary/10 px-1.5 py-0.5 text-[10.5px] font-medium text-primary">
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

      {/* Thu gọn: câu hỏi phản phỏng vấn — dành cho vòng cuối */}
      <div className="rounded-lg border border-border/70">
        <button
          type="button"
          onClick={() => setOpenReverse((v) => !v)}
          aria-expanded={openReverse}
          className="flex w-full items-center gap-2 px-3.5 py-2.5 text-left"
        >
          <ChevronDownIcon
            className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', openReverse && 'rotate-180')}
            aria-hidden="true"
          />
          <span className="text-[12.5px] font-semibold text-foreground">
            3 câu hỏi nên hỏi lại nhà tuyển dụng (dùng ở vòng cuối)
          </span>
        </button>
        {openReverse && (
          <ol className="flex flex-col gap-2 border-t border-border px-3.5 py-3">
            {prep.reverseQuestions.map((item, i) => (
              <li key={i} className="flex items-start gap-2">
                <span className="mt-px font-mono text-[11px] font-bold text-muted-foreground">{i + 1}.</span>
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-medium leading-snug text-foreground">{item.question}</p>
                  <p className="mt-0.5 text-[12px] leading-relaxed text-muted-foreground">{item.why}</p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>

      <p className="text-[10.5px] leading-relaxed text-muted-foreground">
        Khung thời gian chỉ là ước lượng tương đối — mốc thật do bạn đặt vào lịch ứng tuyển. Mẫu trả lời STAR là minh họa:
        thay bằng kết quả thật của bạn trước khi dùng.
      </p>
    </div>
  );
}
