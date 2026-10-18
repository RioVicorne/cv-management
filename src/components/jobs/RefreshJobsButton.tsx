import { useState } from 'react';
import { RefreshCwIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';

// Nút "Làm mới" trên /jobs (ADR-035 supersedes ADR-031): view-refresh thuần —
// chỉ reload trang để render lại danh sách mới nhất từ D1. Ingest là việc của
// hệ thống (cron 6h + POST /api/jobs/sync với INGEST_TOKEN); từ UI không có
// đường nào chạm tới nguồn ngoài. Skeleton hiện trong lúc trang reload.

interface RefreshJobsButtonProps {
  /** 'YYYY-MM-DD HH:MM:SS' UTC từ sync_runs (MAX finished_at của run ok). */
  lastSyncAt: string | null;
}

/** Định dạng bằng UTC để SSR và client hydration ra cùng một chuỗi. */
function formatLastSync(raw: string): string {
  const ms = Date.parse(raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`);
  if (Number.isNaN(ms)) return '';
  const d = new Date(ms);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} ${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}`;
}

function SkeletonJobCard(): React.JSX.Element {
  const line = 'animate-pulse rounded bg-neutral-200 dark:bg-neutral-800';
  return (
    <li className="grid gap-x-4 gap-y-3 rounded-2xl border border-black/10 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-neutral-900 sm:grid-cols-[2rem_minmax(0,1fr)] sm:p-6">
      <div className={`${line} h-4 w-6`} />
      <div className="min-w-0 space-y-3">
        <div className="flex gap-3">
          <div className={`${line} h-3 w-24`} />
          <div className={`${line} h-3 w-16`} />
        </div>
        <div className={`${line} h-5 w-2/3`} />
        <div className={`${line} h-3 w-full`} />
        <div className={`${line} h-3 w-5/6`} />
        <div className="flex gap-2">
          {[0, 1, 2, 3].map((j) => (
            <div key={j} className={`${line} h-6 w-20 rounded-full`} />
          ))}
        </div>
      </div>
    </li>
  );
}

export default function RefreshJobsButton({ lastSyncAt }: RefreshJobsButtonProps) {
  const [reloading, setReloading] = useState(false);
  const label = lastSyncAt ? formatLastSync(lastSyncAt) : '';

  function handleClick(): void {
    if (reloading) return;
    setReloading(true);
    // chừa một nhịp để skeleton kịp hiển thị trước khi điều hướng
    window.setTimeout(() => window.location.reload(), 400);
  }

  return (
    <div>
      <div className="mb-4 flex items-center justify-end gap-3">
        {label && (
          <span className="font-mono text-[11px] text-neutral-500">
            Cập nhật <span className="tabular-nums text-foreground">{label}</span> (UTC)
          </span>
        )}
        <Button
          type="button"
          onClick={handleClick}
          disabled={reloading}
          variant="outline"
          size="sm"
          className="gap-1.5 rounded-xl border-black/15 bg-white font-mono text-[10px] uppercase tracking-wider text-neutral-900 shadow-sm hover:bg-neutral-100 disabled:opacity-100 dark:border-white/15 dark:bg-neutral-900 dark:text-neutral-100 dark:hover:bg-neutral-800"
        >
          <RefreshCwIcon className={`size-3.5${reloading ? ' animate-spin' : ''}`} />
          {reloading ? 'Đang tải…' : 'Làm mới'}
        </Button>
      </div>
      {reloading && (
        <ol className="grid gap-3" aria-live="polite" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <SkeletonJobCard key={i} />
          ))}
        </ol>
      )}
    </div>
  );
}
