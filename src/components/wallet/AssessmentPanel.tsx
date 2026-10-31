import { useCallback, useState } from 'react';
import { GaugeIcon, Loader2Icon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { CurrentRunDto } from '@/lib/assessment/runs';

// ADR-138 Phase 2 — panel "Trình độ" trong ví: hiển thị kết quả assessment
// hiện hành theo ngữ cảnh nghề chính; nút chạy (idempotent theo fingerprint).

export interface AssessmentPanelProps {
  occupationId: string;
  occupationLabel: string;
  trackId: string;
  initialRun: CurrentRunDto | null;
}

const STATUS_LABELS: Record<string, string> = {
  assessed: 'Đã đánh giá',
  provisional: 'Tạm thời — bằng chứng còn mỏng',
  insufficient_data: 'Chưa đủ dữ liệu',
  needs_review: 'Cần xem lại',
  needs_reassessment: 'Cần đánh giá lại (dữ liệu đã đổi)',
};

const SKILL_STATUS_LABELS: Record<string, string> = {
  assessed: 'đã có bằng chứng',
  provisional: 'tự khai (chưa kiểm chứng)',
  insufficient_evidence: 'chưa đủ dữ liệu',
};

function confidenceLabel(c: number | null): string {
  if (c === null) return '—';
  if (c >= 0.75) return 'cao';
  if (c >= 0.5) return 'trung bình';
  return 'thấp';
}

export default function AssessmentPanel({ occupationId, occupationLabel, trackId, initialRun }: AssessmentPanelProps) {
  const [run, setRun] = useState(initialRun);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const execute = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/assessments/runs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ occupationId, trackId }),
      });
      const data = (await res.json()) as { run?: CurrentRunDto; message?: string };
      if (!res.ok) throw new Error(data.message ?? 'Đánh giá thất bại.');
      setRun(data.run ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Lỗi không xác định.');
    } finally {
      setBusy(false);
    }
  }, [occupationId, trackId]);

  return (
    <div className="flex flex-col gap-3">
      {run ? (
        <>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
              <GaugeIcon className="size-4 text-muted-foreground" aria-hidden="true" />
              {run.levelCode ? run.levelCode.toUpperCase() : 'Chưa xác định'}
            </span>
            <span className="text-xs text-muted-foreground">{STATUS_LABELS[run.needsReassessment ? 'needs_reassessment' : run.status] ?? run.status}</span>
            {run.confidence !== null && (
              <span className="text-xs text-muted-foreground">
                Độ tin cậy: <span className="font-medium text-foreground">{confidenceLabel(run.confidence)}</span>
              </span>
            )}
            {run.evidenceCoverage !== null && (
              <span className="text-xs text-muted-foreground">
                Phủ bằng chứng: <span className="font-medium tabular-nums text-foreground">{Math.round(run.evidenceCoverage * 100)}%</span>
              </span>
            )}
          </div>
          {run.nextGaps.length > 0 && (
            <p className="text-xs text-muted-foreground">Bổ sung để lên cấp: {run.nextGaps.join(', ')}</p>
          )}
          {run.skills.length > 0 && (
            <ul className="flex flex-wrap gap-1.5">
              {run.skills.slice(0, 12).map((s) => (
                <li
                  key={s.name}
                  title={SKILL_STATUS_LABELS[s.status] ?? s.status}
                  className={`rounded border px-2 py-1 text-[11px] ${
                    s.status === 'assessed'
                      ? 'border-border bg-muted/40 text-foreground'
                      : 'border-dashed border-border bg-transparent text-muted-foreground'
                  }`}
                >
                  {s.name}
                  {s.proficiency !== null && <span className="ml-1 font-mono text-[10px]">{s.proficiency}/5</span>}
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <p className="text-[13px] text-muted-foreground">
          Chưa có đánh giá trình độ cho {occupationLabel} — bấm chạy để hệ thống chấm theo khung năng lực (dựa bằng chứng, không theo số năm).
        </p>
      )}
      <div className="flex items-center gap-3">
        <Button type="button" size="sm" variant="outline" onClick={execute} disabled={busy} className="h-9 gap-1.5 text-xs">
          {busy ? <Loader2Icon className="size-3.5 animate-spin" aria-hidden="true" /> : <GaugeIcon className="size-3.5" aria-hidden="true" />}
          {run ? 'Chạy lại đánh giá' : 'Chạy đánh giá trình độ'}
        </Button>
        <span className="text-[11px] text-muted-foreground">Ví chưa đổi thì chạy lại không tốn tính toán mới.</span>
      </div>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
