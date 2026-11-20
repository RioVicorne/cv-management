import { Fragment, useCallback, useEffect, useState } from 'react';
import { RouteIcon, SparklesIcon, CircleCheckIcon, BookOpenIcon, ClockIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Progress } from '@/components/ui/progress';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';

// Gán nhãn tiếng Việt cho enum (đồng bộ src/lib/schemas/roadmap.ts)
const PRIORITY_LABELS: Record<string, string> = { bat_buoc: 'Bắt buộc', nen_co: 'Nên có' };
const RESOURCE_LABELS: Record<string, string> = {
  khoa_hoc: 'Khóa học',
  tai_lieu: 'Tài liệu',
  video: 'Video',
  sach: 'Sách',
  thuc_hanh: 'Thực hành',
};

interface RoadmapStep {
  order: number;
  skill: string;
  priority: string;
  title: string;
  why: string;
  resourceType: string;
  resourceHint: string;
  estimatedHours: number;
}
interface Roadmap {
  summary: string;
  totalHours: number;
  steps: RoadmapStep[];
}

// Tick hoàn thành từng bước lưu localStorage theo matchId (US-09)
function doneKey(matchId: string): string {
  return `cvm_roadmap_done_${matchId}`;
}
function getDone(matchId: string): Set<number> {
  try {
    const raw = localStorage.getItem(doneKey(matchId));
    return new Set(raw ? (JSON.parse(raw) as number[]) : []);
  } catch {
    return new Set();
  }
}
function saveDone(matchId: string, done: Set<number>): void {
  try {
    localStorage.setItem(doneKey(matchId), JSON.stringify([...done]));
  } catch {
    // localStorage đầy/bị chặn — bỏ qua, tick chỉ là tiện ích local
  }
}

// Lộ trình học bù kỹ năng thiếu (US-09): nút sinh + checklist tick tiến độ.
export default function Roadmap({ matchId }: { matchId: string }) {
  const [roadmap, setRoadmap] = useState<Roadmap | null>(null);
  const [phase, setPhase] = useState<'idle' | 'generating'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Set<number>>(new Set());

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/roadmap/${matchId}`);
        if (!res.ok) return; // 404/401 → chưa có roadmap, giữ nguyên nút tạo
        const data = (await res.json()) as { roadmap: Roadmap };
        if (!cancelled) {
          setRoadmap(data.roadmap);
          setDone(getDone(matchId));
        }
      } catch {
        // lỗi mạng
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [matchId]);

  const toggle = useCallback(
    (order: number, checked: boolean) => {
      setDone((prev) => {
        const next = new Set(prev);
        if (checked) next.add(order);
        else next.delete(order);
        saveDone(matchId, next);
        return next;
      });
    },
    [matchId]
  );

  const generate = useCallback(async () => {
    setPhase('generating');
    setError(null);
    try {
      const res = await fetch(`/api/roadmap/${matchId}`, { method: 'POST' });
      const data = (await res.json().catch(() => ({}))) as { roadmap?: Roadmap; error?: string; message?: string };
      if (!res.ok || !data.roadmap) {
        throw new Error(data.message ?? data.error ?? `Lỗi ${res.status}`);
      }
      setRoadmap(data.roadmap);
      setDone(getDone(matchId));
    } catch (err) {
      setError(`Không tạo được lộ trình: ${(err as Error).message}`);
    } finally {
      setPhase('idle');
    }
  }, [matchId]);

  const total = roadmap?.steps.length ?? 0;
  const percent = total > 0 ? Math.round((done.size / total) * 100) : 0;

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="flex size-6 items-center justify-center rounded-md bg-foreground text-background font-mono text-xs font-bold">
            <RouteIcon className="size-3.5" />
          </span>
          <div>
            <h3 className="text-sm font-semibold text-foreground">
              Lộ trình học bù kỹ năng
            </h3>
            <p className="text-[11px] text-muted-foreground">
              Thứ tự ưu tiên học và tài nguyên gợi ý từ AI
            </p>
          </div>
        </div>

        {!roadmap && (
          <Fragment>
            <Button
              type="button"
              size="sm"
              onClick={generate}
              disabled={phase === 'generating'}
              className="gap-2 font-semibold shadow-none"
            >
              {phase === 'generating' ? (
                <>
                  <Spinner className="size-3.5" />
                  <span>Đang phân tích lộ trình…</span>
                </>
              ) : (
                <span>Tạo lộ trình học với AI</span>
              )}
            </Button>
            <span className="text-[11px] text-muted-foreground">1 credit / lần tạo</span>
          </Fragment>
        )}
      </div>

      {phase === 'generating' && (
        <div className="rounded-lg border border-border bg-muted/30 p-3.5 text-xs text-muted-foreground font-mono">
          <p className="flex items-center gap-2 font-semibold text-foreground">
            <Spinner className="size-3.5" />
            Đang phân tích khoảng trống kỹ năng và tổng hợp tài nguyên học…
          </p>
          <p className="mt-1 text-[11px]">
            Quá trình này mất khoảng 15–30 giây tùy tốc độ phản hồi của AI model.
          </p>
        </div>
      )}

      {error && (
        <Alert variant="destructive">
          <AlertTitle>Đã có lỗi</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {roadmap && (
        roadmap.steps.length === 0 ? (
          <Alert className="border-border bg-muted/20">
            <CircleCheckIcon className="size-4" />
            <AlertTitle className="text-foreground font-semibold">
              Bạn đã đáp ứng đủ kỹ năng yêu cầu!
            </AlertTitle>
            <AlertDescription className="text-xs text-muted-foreground">
              {roadmap.summary || 'Hồ sơ của bạn phù hợp tuyệt vời với vị trí này mà không có khoảng trống kỹ năng đáng kể.'}
            </AlertDescription>
          </Alert>
        ) : (
          <div className="flex flex-col gap-3.5">
            {roadmap.summary && (
              <p className="rounded-md border border-border bg-muted/20 p-3 font-mono text-xs leading-relaxed text-muted-foreground">
                [Tổng quan] {roadmap.summary}
              </p>
            )}

            {/* Progress Tracker */}
            <div className="rounded-lg border border-border bg-card p-3 space-y-2">
              <div className="flex items-center justify-between font-mono text-xs">
                <span className="font-semibold text-foreground">
                  Tiến độ: {done.size}/{total} bước ({percent}%)
                </span>
                <span className="flex items-center gap-1 text-muted-foreground">
                  <ClockIcon className="size-3" />
                  ~{roadmap.totalHours} giờ
                </span>
              </div>
              <Progress value={percent} className="h-1.5" aria-label={`Tiến độ lộ trình ${percent}%`} />
            </div>

            {/* Steps List */}
            <ol className="flex flex-col gap-2.5">
              {roadmap.steps.map((step) => {
                const isCompleted = done.has(step.order);
                return (
                  <li
                    key={step.order}
                    className={cn(
                      'flex items-start gap-2.5 rounded-lg border border-border p-2.5 transition-colors',
                      isCompleted ? 'bg-muted/30' : 'bg-card hover:border-foreground/30'
                    )}
                  >
                    <Checkbox
                      checked={isCompleted}
                      onCheckedChange={(checked) => toggle(step.order, checked === true)}
                      aria-label={`Hoàn thành bước ${step.order}`}
                      className="mt-0.5"
                    />

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                        <span
                          className={cn(
                            'text-[13px] font-semibold transition-colors',
                            isCompleted ? 'text-muted-foreground line-through' : 'text-foreground'
                          )}
                        >
                          Bước {step.order}: {step.title || step.skill}
                        </span>
                        {isCompleted ? (
                          <span className="folio-stamp stamp-success px-1.5 py-0.5">Hoàn thành</span>
                        ) : (
                          <span className={cn('folio-stamp px-1.5 py-0.5', step.priority === 'bat_buoc' ? 'badge-danger' : 'badge-warning')}>
                            {PRIORITY_LABELS[step.priority] ?? step.priority}
                          </span>
                        )}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
                        <span>Thời lượng: ~{step.estimatedHours} giờ</span>
                        <span aria-hidden="true">·</span>
                        <span>{RESOURCE_LABELS[step.resourceType] ?? step.resourceType}</span>
                      </div>

                      {step.why && (
                        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                          {step.why}
                        </p>
                      )}

                      {step.resourceHint && (
                        <p className="mt-1 flex items-start gap-1 text-[11px] text-muted-foreground">
                          <BookOpenIcon className="mt-0.5 size-3 shrink-0 text-foreground" />
                          <span>
                            <strong className="text-foreground">Tài nguyên gợi ý: </strong>
                            {step.resourceHint}
                          </span>
                        </p>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>

            <div className="flex items-start gap-2 border-t border-border pt-3 text-[11px] text-muted-foreground">
              <ClockIcon className="mt-0.5 size-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
              <span>
                Tiến độ được lưu cục bộ trên thiết bị này — tổng thời lượng ước tính{' '}
                <strong className="font-bold text-foreground">~{roadmap.totalHours} giờ</strong>.
              </span>
            </div>
          </div>
        )
      )}
    </div>
  );
}
