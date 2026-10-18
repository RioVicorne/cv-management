import { useState } from 'react';
import { toast } from 'sonner';
import { RefreshCwIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';

// Nút "Làm mới" dữ liệu job trên /jobs (US-05, ADR-031): gọi POST /api/jobs/refresh
// (session + cooldown 5 phút toàn cục). Trang danh sách là server-render thuần nên
// island chỉ render nút + khối skeleton khi đang sync; xong thì reload để render lại
// danh sách mới nhất từ D1.

interface RefreshResult {
  source: string;
  status: 'ok' | 'error';
  fetched: number;
  inserted: number;
  error?: string;
}

interface RefreshResponse {
  skipped: boolean;
  lastSyncAt?: string | null;
  results?: RefreshResult[];
  error?: string;
}

interface SyncJobsButtonProps {
  isLoggedIn: boolean;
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

export default function SyncJobsButton({ isLoggedIn, lastSyncAt }: SyncJobsButtonProps) {
  const [syncing, setSyncing] = useState(false);
  const label = lastSyncAt ? formatLastSync(lastSyncAt) : '';

  async function handleClick(): Promise<void> {
    if (syncing) return;
    if (!isLoggedIn) {
      toast.info('Đăng nhập để làm mới dữ liệu việc làm.');
      window.location.href = `/login?redirect=${encodeURIComponent('/jobs')}`;
      return;
    }
    setSyncing(true);
    try {
      const res = await fetch('/api/jobs/refresh', { method: 'POST' });
      const data = (await res.json().catch(() => ({}))) as RefreshResponse;
      if (!res.ok) {
        toast.error(data.error ?? 'Không làm mới được dữ liệu, thử lại sau.');
        setSyncing(false);
        return;
      }
      if (data.skipped) {
        toast.info(`Dữ liệu vừa cập nhật lúc ${formatLastSync(data.lastSyncAt ?? '')} (UTC) — chưa cần làm mới.`);
        setSyncing(false);
        return;
      }
      const results = data.results ?? [];
      const inserted = results.reduce((sum, r) => sum + r.inserted, 0);
      const okSources = results.filter((r) => r.status === 'ok').length;
      if (okSources === 0) {
        toast.error(`Không thu thập được việc làm từ nguồn nào. ${results[0]?.error ?? ''}`.trim());
        setSyncing(false);
        return;
      }
      toast.success(`Đã thu thập ${inserted} việc làm mới từ ${okSources} nguồn — đang tải danh sách…`);
      // skeleton giữ nguyên tới khi trang render lại từ D1
      window.setTimeout(() => window.location.reload(), 1500);
    } catch {
      toast.error('Có lỗi mạng khi gọi sync — kiểm tra kết nối rồi thử lại.');
      setSyncing(false);
    }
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
          disabled={syncing}
          size="sm"
          className="gap-1.5 rounded-xl border-black/15 bg-white font-mono text-[10px] uppercase tracking-wider shadow-sm hover:bg-neutral-100 dark:border-white/15 dark:bg-neutral-900 dark:hover:bg-neutral-800"
        >
          <RefreshCwIcon className={`size-3.5${syncing ? ' animate-spin' : ''}`} />
          {syncing ? 'Đang thu thập…' : 'Làm mới'}
        </Button>
      </div>
      {syncing && (
        <div className="grid gap-3" aria-live="polite" aria-busy="true">
          <ol className="grid gap-3">
            {[0, 1, 2].map((i) => (
              <SkeletonJobCard key={i} />
            ))}
          </ol>
          <p className="text-center font-mono text-[10px] uppercase tracking-[0.16em] text-neutral-500">
            Đang thu thập việc làm mới từ freelancer · vlance · remoteok · remotive…
          </p>
        </div>
      )}
    </div>
  );
}
