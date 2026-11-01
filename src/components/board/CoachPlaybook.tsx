import { useEffect, useState } from 'react';
import { ChevronDownIcon, ChevronRightIcon, Loader2Icon, ShieldAlertIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { COACH_KIND_LABELS, type CoachQuestion, type InterviewCoachPrep } from '@/lib/schemas/application';

// Playbook "Chiến lược phỏng vấn" (ADR-163, trình bày ADR-168) — STEPPER DỌC
// theo từng tầng/vòng: node tròn đánh số + đường nối như stepper Lộ trình
// (một ngôn ngữ thị giác duy nhất cho "chuỗi vòng"), một vòng mở tại một thời
// điểm, bấm node/tên vòng để chuyển. Ngồi trong pane chung của trang nên không
// tự vẽ khung lồng — phân tách bằng spacing + hairline divide. Thang chữ cả
// trang 11/13/15/22. Khối nhấn dùng nền tint toàn phần (impeccable BAN 1 —
// cấm sọc viền trái).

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
 * Skeleton trạng thái sinh playbook (ADR-169, refine ADR-170): KHÔNG khối
 * heading/mô tả riêng phía trên — chính skeleton là loading indicator:
 * node vòng 1 mang spinner (đúng hình node active thật) + dòng trạng thái
 * tiến trình tự chạy theo thời gian, đặt ngay vị trí tên vòng; phần
 * còn lại shimmer đúng hình stepper kết quả để user thấy trước hình dạng
 * sắp hiện (pattern progressive-loading cho thao tác 10–30s).
 */
const COACH_PHASES = [
  'Đang đọc JD của vị trí này…',
  'Đang đối chiếu với hồ sơ của bạn…',
  'Đang viết chiến lược từng vòng…',
];

export function CoachSkeleton() {
  const labelWidths = ['w-44', 'w-36', 'w-40', 'w-32'];
  const [phase, setPhase] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setPhase((p) => Math.min(p + 1, COACH_PHASES.length - 1)), 9000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="flex flex-col gap-6">
      <div aria-hidden="true" className="h-3.5 w-3/4 animate-pulse rounded bg-muted" />
      <ol className="flex flex-col">
        {[0, 1, 2, 3].map((i) => (
          <li key={i} className="flex gap-3">
            <div className="flex flex-col items-center pt-0.5">
              {i === 0 ? (
                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-foreground">
                  <Loader2Icon className="size-3.5 animate-spin text-background" aria-hidden="true" />
                </span>
              ) : (
                <span className="size-7 shrink-0 animate-pulse rounded-full bg-muted" />
              )}
              {i < 3 && <span className="w-px min-h-5 flex-1 bg-border" />}
            </div>
            <div className={cn('min-w-0 flex-1', i < 3 && 'pb-6')}>
              {i === 0 ? (
                <>
                  <p role="status" aria-live="polite" className="text-[13px] font-medium text-foreground">
                    {COACH_PHASES[phase]}
                  </p>
                  <div className="mt-2 h-2.5 w-24 animate-pulse rounded bg-muted/70" />
                </>
              ) : (
                <>
                  <div className={cn('h-3.5 animate-pulse rounded bg-muted', labelWidths[i])} />
                  <div className="mt-2 h-2.5 w-24 animate-pulse rounded bg-muted/70" />
                </>
              )}
              {i === 0 && (
                <div className="mt-4 flex flex-col gap-2.5">
                  <div className="h-3 w-full animate-pulse rounded bg-muted/70" />
                  <div className="h-12 animate-pulse rounded-md bg-emerald-50/90 dark:bg-emerald-400/10" />
                  <div className="h-3 w-5/6 animate-pulse rounded bg-muted/70" />
                  <div className="h-3 w-2/3 animate-pulse rounded bg-muted/70" />
                  <div className="h-24 animate-pulse rounded-md bg-muted/60" />
                </div>
              )}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

export default function CoachPlaybook({ prep }: { prep: InterviewCoachPrep }) {
  const [stageIdx, setStageIdx] = useState(0);
  const [openBlueprint, setOpenBlueprint] = useState(false);
  const [openReverse, setOpenReverse] = useState(false);
  const last = prep.stages.length - 1;

  return (
    <div className="flex flex-col gap-6">
      {/* Bản đồ quy trình — văn thuần, tự nói rõ "theo JD" hay "dự kiến" */}
      <p className="text-[13px] leading-relaxed text-foreground/80">{prep.processOverview}</p>

      {/* Stepper các tầng/vòng — node + connector như Lộ trình, một vòng mở */}
      <ol className="flex flex-col">
        {prep.stages.map((stage, i) => {
          const active = i === stageIdx;
          const isLast = i === last;
          return (
            <li key={i} className="flex gap-3">
              {/* Cột node + connector dọc */}
              <div className="flex flex-col items-center pt-0.5">
                <button
                  type="button"
                  onClick={() => setStageIdx(i)}
                  aria-current={active ? 'step' : undefined}
                  aria-label={`Vòng ${i + 1}: ${stage.label}`}
                  className={cn(
                    'grid size-7 shrink-0 place-items-center rounded-full font-mono text-[12px] font-bold transition-colors',
                    active
                      ? 'bg-foreground text-background'
                      : 'border-2 border-border bg-card text-foreground/60 hover:border-foreground/40 hover:text-foreground'
                  )}
                >
                  {i + 1}
                </button>
                {!isLast && <span className="w-px min-h-5 flex-1 bg-border" aria-hidden="true" />}
              </div>

              {/* Cột nội dung vòng */}
              <div className={cn('min-w-0 flex-1', !isLast && 'pb-6')}>
                <button type="button" onClick={() => setStageIdx(i)} className="block w-full text-left">
                  <p
                    className={cn(
                      'leading-snug transition-colors',
                      active
                        ? 'text-[15px] font-bold text-foreground'
                        : 'text-[13px] font-semibold text-foreground/75 hover:text-foreground'
                    )}
                  >
                    {stage.label}
                  </p>
                  <p className="mt-0.5 font-mono text-[11px] uppercase tracking-wide text-foreground/60">
                    ⏱ {stage.timelineHint}
                  </p>
                </button>

                {active && (
                  <div className="mt-3 flex flex-col">
                    <p className="text-[13px] leading-relaxed text-foreground/85">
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
                        <li key={j} className="flex items-start gap-2 text-[13px] leading-relaxed text-foreground/75">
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

                    {!isLast && (
                      <div className="mt-4">
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-8 gap-1 px-4 text-[13px] font-semibold"
                          onClick={() => setStageIdx(i + 1)}
                        >
                          Vòng sau: {prep.stages[i + 1].label.length > 26 ? 'tiếp theo' : prep.stages[i + 1].label}
                          <ChevronRightIcon className="size-4" />
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>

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
      </div>

      <p className="text-[11px] leading-relaxed text-foreground/60">
        Khung thời gian chỉ là ước lượng tương đối — mốc thật do bạn đặt vào lịch ứng tuyển. Mẫu trả lời STAR là minh họa:
        thay bằng kết quả thật của bạn trước khi dùng.
      </p>
    </div>
  );
}
