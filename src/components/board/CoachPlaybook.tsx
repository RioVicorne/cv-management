import { useState } from 'react';
import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, ShieldAlertIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { COACH_KIND_LABELS, type CoachQuestion, type InterviewCoachPrep } from '@/lib/schemas/application';

// Playbook "Chiến lược phỏng vấn" (ADR-163, trình bày ADR-167) — xem TỪNG
// TẦNG (vòng) một: chip chọn vòng + điều hướng, một vòng hiển thị tại một
// thời điểm. Ngồi trong pane chung của trang (bg-card + viền hairline ở
// ApplyBriefPage) nên KHÔNG tự vẽ thêm khung lồng — phân tách bằng spacing
// + hairline divide. Thang chữ thống nhất cả trang: 11 (meta) / 13 (body) /
// 15 (tên vòng). Cấm sọc viền trái (impeccable BAN 1) — khối nhấn dùng nền
// tint toàn phần + viền hairline.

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
            <span className="w-[68px] shrink-0 pt-px text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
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

export default function CoachPlaybook({ prep }: { prep: InterviewCoachPrep }) {
  const [stageIdx, setStageIdx] = useState(0);
  const [openBlueprint, setOpenBlueprint] = useState(false);
  const [openReverse, setOpenReverse] = useState(false);
  const stage = prep.stages[Math.min(stageIdx, prep.stages.length - 1)];
  const multi = prep.stages.length > 1;
  const atFirst = stageIdx === 0;
  const atLast = stageIdx >= prep.stages.length - 1;

  return (
    <div className="flex flex-col gap-6">
      {/* Bản đồ quy trình — văn thuần, tự nói rõ "theo JD" hay "dự kiến" */}
      <p className="text-[13px] leading-relaxed text-muted-foreground">{prep.processOverview}</p>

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
                'flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] transition-colors',
                i === stageIdx
                  ? 'border-foreground bg-foreground font-semibold text-background'
                  : 'border-border bg-background text-muted-foreground hover:text-foreground'
              )}
            >
              <span
                className={cn(
                  'font-mono text-[11px] font-bold',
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

      {/* Nội dung của MỘT vòng — thẳng trên mặt pane, không khung lồng */}
      <div>
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="text-[15px] font-bold leading-snug text-foreground">
            {multi && <span className="mr-1.5 font-mono text-[13px] font-bold text-muted-foreground">V{stageIdx + 1}</span>}
            {stage.label}
          </h3>
          {multi && (
            <span className="shrink-0 font-mono text-[11px] font-semibold tabular-nums text-muted-foreground">
              {stageIdx + 1}/{prep.stages.length}
            </span>
          )}
        </div>
        <p className="mt-0.5 font-mono text-[11px] uppercase tracking-wide text-muted-foreground">⏱ {stage.timelineHint}</p>

        <p className="mt-3 text-[13px] leading-relaxed text-foreground/85">
          <span className="font-semibold text-foreground">Vòng này kiểm tra: </span>
          {stage.goal}
        </p>

        {/* Khối nhấn "tiêu chí thắng": nền tint toàn phần + viền hairline (không sọc trái). */}
        <div className="mt-3 rounded-md border border-emerald-200/70 bg-emerald-50/80 px-3.5 py-2.5 dark:border-emerald-400/20 dark:bg-emerald-400/10">
          <p className="text-[13px] leading-relaxed text-emerald-900 dark:text-emerald-100">
            <span className="font-bold">Tiêu chí thắng: </span>
            <span className="text-emerald-800/90 dark:text-emerald-200/90">{stage.winStrategy}</span>
          </p>
        </div>

        <ul className="mt-3 flex flex-col gap-1.5">
          {stage.prep.map((item, j) => (
            <li key={j} className="flex items-start gap-2 text-[13px] leading-relaxed text-muted-foreground">
              <span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-border" aria-hidden="true" />
              <span>{item}</span>
            </li>
          ))}
        </ul>

        <div className="mt-4 flex flex-col divide-y divide-border border-t border-border">
          {stage.questions.map((q, j) => (
            <QuestionBlock key={j} question={q} />
          ))}
        </div>
      </div>

      {/* Điều hướng walkthrough các tầng */}
      {multi && (
        <div className="flex items-center justify-between border-t border-border pt-4">
          <Button
            variant="ghost"
            size="sm"
            className="h-8 gap-1 px-3 text-[13px] text-muted-foreground"
            disabled={atFirst}
            onClick={() => setStageIdx((i) => Math.max(0, i - 1))}
          >
            <ChevronLeftIcon className="size-4" /> Vòng trước
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-8 gap-1 px-4 text-[13px] font-semibold"
            disabled={atLast}
            onClick={() => setStageIdx((i) => Math.min(prep.stages.length - 1, i + 1))}
          >
            Vòng sau <ChevronRightIcon className="size-4" />
          </Button>
        </div>
      )}

      {/* Tham chiếu phụ: hairline rows, không khung */}
      <div className="divide-y divide-border border-t border-border">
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
                <span className="mt-0.5 block truncate text-[13px] text-muted-foreground">
                  {prep.blueprint.valueProps.map((v) => v.label).join(' · ')}
                </span>
              )}
            </span>
          </button>
          {openBlueprint && (
            <div className="flex flex-col gap-3 pb-4 pl-6">
              <p className="text-[13px] leading-relaxed text-muted-foreground">
                <span className="font-semibold text-foreground">Nhà tuyển dụng tìm: </span>
                {prep.blueprint.hiringManagerProfile}
              </p>
              <ol className="flex flex-col gap-3">
                {prep.blueprint.valueProps.map((prop, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="mt-px font-mono text-[11px] font-bold text-primary">{i + 1}.</span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-semibold leading-snug text-foreground">{prop.label}</p>
                      <p className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">{prop.detail}</p>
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
                  <span className="mt-px font-mono text-[11px] font-bold text-muted-foreground">{i + 1}.</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-medium leading-snug text-foreground">{item.question}</p>
                    <p className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">{item.why}</p>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>

      <p className="text-[11px] leading-relaxed text-muted-foreground">
        Khung thời gian chỉ là ước lượng tương đối — mốc thật do bạn đặt vào lịch ứng tuyển. Mẫu trả lời STAR là minh họa:
        thay bằng kết quả thật của bạn trước khi dùng.
      </p>
    </div>
  );
}
