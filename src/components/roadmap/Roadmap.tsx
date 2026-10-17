import { useCallback, useEffect, useState } from 'react';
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
      const data = (await res.json().catch(() => ({}))) as { roadmap?: Roadmap; error?: string };
      if (!res.ok || !data.roadmap) {
        throw new Error(data.error ?? `Lỗi ${res.status}`);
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
          <span className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <RouteIcon className="size-4" />
          </span>
          <div>
            <h3 className="text-base font-bold text-foreground">
              Lộ trình học bù kỹ năng còn thiếu
            </h3>
            <p className="text-xs text-muted-foreground">
              AI phân tích thứ tự ưu tiên học và tài nguyên gợi ý
            </p>
          </div>
        </div>

        {!roadmap && (
          <Button
            type="button"
            size="sm"
            onClick={generate}
            disabled={phase === 'generating'}
            className="gap-2 shadow-xs"
          >
            {phase === 'generating' ? (
              <>
                <Spinner className="size-3.5" />
                <span>Đang phân tích lộ trình…</span>
              </>
            ) : (
              <>
                <SparklesIcon className="size-3.5" />
                <span>Tạo lộ trình học với AI</span>
              </>
            )}
          </Button>
        )}
      </div>

      {phase === 'generating' && (
        <div className="rounded-xl border border-primary/20 bg-primary/5 p-4 text-xs text-muted-foreground">
          <p className="flex items-center gap-2 text-foreground font-medium">
            <SparklesIcon className="size-4 text-primary animate-pulse" />
            Đang phân tích khoảng trống kỹ năng và tổng hợp tài nguyên học…
          </p>
          <p className="mt-1">
            Quá trình này mất khoảng 20–40 giây tùy tốc độ phản hồi của AI model.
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
          <Alert className="border-emerald-200 bg-emerald-50/50 dark:border-emerald-900/50 dark:bg-emerald-950/20">
            <CircleCheckIcon className="size-4 text-emerald-600 dark:text-emerald-400" />
            <AlertTitle className="text-emerald-800 dark:text-emerald-300">
              Bạn đã đáp ứng đủ kỹ năng yêu cầu!
            </AlertTitle>
            <AlertDescription className="text-xs text-emerald-700 dark:text-emerald-400">
              {roadmap.summary || 'Hồ sơ của bạn phù hợp tuyệt vời với vị trí này mà không có khoảng trống kỹ năng đáng kể.'}
            </AlertDescription>
          </Alert>
        ) : (
          <div className="flex flex-col gap-4">
            {roadmap.summary && (
              <p className="rounded-lg bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground">
                💡 <strong className="text-foreground">Tổng quan: </strong>
                {roadmap.summary}
              </p>
            )}

            {/* Progress Tracker */}
            <div className="rounded-xl border border-border/60 bg-card p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-foreground">
                  Tiến độ hoàn thành: {done.size}/{total} bước ({percent}%)
                </span>
                <span className="flex items-center gap-1 text-muted-foreground">
                  <ClockIcon className="size-3" />
                  Tổng ước tính: ~{roadmap.totalHours} giờ
                </span>
              </div>
              <Progress value={percent} className="h-2" aria-label={`Tiến độ lộ trình ${percent}%`} />
            </div>

            {/* Steps List */}
            <ol className="flex flex-col gap-2.5">
              {roadmap.steps.map((step) => {
                const isCompleted = done.has(step.order);
                return (
                  <li
                    key={step.order}
                    className={cn(
                      'flex items-start gap-3 rounded-xl border p-3.5 transition-all duration-150',
                      isCompleted
                        ? 'border-emerald-500/30 bg-emerald-50/30 dark:bg-emerald-950/20'
                        : 'border-border/70 bg-card hover:border-primary/40'
                    )}
                  >
                    <Checkbox
                      checked={isCompleted}
                      onCheckedChange={(checked) => toggle(step.order, checked === true)}
                      aria-label={`Hoàn thành bước ${step.order}`}
                      className="mt-1"
                    />

                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-bold tabular-nums text-muted-foreground">
                          {step.order}.
                        </span>
                        <h4
                          className={cn(
                            'text-sm font-semibold transition-colors',
                            isCompleted ? 'text-muted-foreground line-through' : 'text-foreground'
                          )}
                        >
                          {step.title || step.skill}
                        </h4>

                        <Badge
                          variant="outline"
                          className={cn(
                            'text-[10px]',
                            step.priority === 'bat_buoc' ? 'badge-danger' : 'badge-warning'
                          )}
                        >
                          {PRIORITY_LABELS[step.priority] ?? step.priority}
                        </Badge>

                        <Badge variant="secondary" class="text-[10px]">
                          {RESOURCE_LABELS[step.resourceType] ?? step.resourceType}
                        </Badge>

                        <Badge variant="outline" class="text-[10px]">
                          ~{step.estimatedHours}h
                        </Badge>
                      </div>

                      {step.why && (
                        <p className="text-xs leading-relaxed text-muted-foreground">
                          {step.why}
                        </p>
                      )}

                      {step.resourceHint && (
                        <p className="flex items-start gap-1 text-[11px] text-muted-foreground">
                          <BookOpenIcon className="mt-0.5 size-3 shrink-0 text-primary" />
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
          </div>
        )
      )}
    </div>
  );
}
