import { useEffect, useState } from 'react';
import { Loader2Icon, XIcon, ZapIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { MAX_BATCH_TAILOR } from '@/lib/wallet-readiness';
import { isSafeHttpUrl } from '@/lib/url';
import { TOPUP_EXHAUSTED_CODE, apiErrorWithCode } from '@/lib/topup';

// ADR-044 (batch tailor, không "apply hộ"): checkbox trên từng match card phát
// SelectionEvent; thanh nổi này gom lựa chọn, chạy tuần tự POST /api/tailor
// (endpoint cũ, cap MAX_BATCH_TAILOR) rồi mở dialog tổng hợp link CV + link tin
// gốc để user tự nộp. Không có endpoint mới, không tự submit hồ sơ.

export interface BatchSelectionEvent extends CustomEvent {
  detail: { jobId: string; title: string; applyUrl: string | null; checked: boolean };
}

interface BatchItem {
  jobId: string;
  title: string;
  applyUrl: string | null;
}

type BatchResult =
  | { jobId: string; title: string; applyUrl: string | null; cvId: string; error?: undefined; creditsOut?: undefined }
  | { jobId: string; title: string; applyUrl: string | null; cvId?: undefined; error: string; creditsOut?: boolean };

export default function BatchApplyBar() {
  const [selected, setSelected] = useState<BatchItem[]>([]);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [results, setResults] = useState<BatchResult[] | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const onSelect = (event: Event) => {
      const { jobId, title, applyUrl, checked } = (event as BatchSelectionEvent).detail;
      setSelected((prev) => {
        const rest = prev.filter((item) => item.jobId !== jobId);
        return checked ? [...rest, { jobId, title, applyUrl }] : rest;
      });
    };
    window.addEventListener('batch-select', onSelect);
    return () => window.removeEventListener('batch-select', onSelect);
  }, []);

  const clearSelection = () => {
    window.dispatchEvent(new CustomEvent('batch-clear'));
    setSelected([]);
  };

  const selectAllReady = () => {
    window.dispatchEvent(new CustomEvent('batch-select-ready'));
    const rows = document.querySelectorAll<HTMLElement>('[data-batch-row][data-ready="1"]');
    setSelected(
      [...rows].map((row) => ({
        jobId: row.dataset.jobId ?? '',
        title: row.dataset.title ?? '',
        applyUrl: row.dataset.applyUrl || null,
      })).filter((item) => item.jobId)
    );
  };

  const run = async () => {
    if (running || selected.length === 0) return;
    setRunning(true);
    setError('');
    setResults(null);
    const batch = selected.slice(0, MAX_BATCH_TAILOR);
    setProgress({ done: 0, total: batch.length });
    const collected: BatchResult[] = [];
    for (let i = 0; i < batch.length; i++) {
      const item = batch[i];
      try {
        const res = await fetch('/api/tailor', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jobId: item.jobId }),
        });
        const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string; error?: string };
        if (!res.ok || !body.id) throw apiErrorWithCode(body.message ?? body.error ?? `Lỗi ${res.status}`, body.error);
        collected.push({ jobId: item.jobId, title: item.title, applyUrl: item.applyUrl, cvId: body.id });
      } catch (caught) {
        collected.push({
          jobId: item.jobId,
          title: item.title,
          applyUrl: item.applyUrl,
          error: caught instanceof Error ? caught.message : 'Lỗi không xác định',
          // Hết credit AI — dialog hiện nút "Nâng cấp" (ADR-223/274)
          creditsOut: (caught as Error & { code?: string }).code === TOPUP_EXHAUSTED_CODE,
        });
      }
      setProgress({ done: i + 1, total: batch.length });
    }
    setResults(collected);
    setRunning(false);
    setDialogOpen(true);
  };

  if (selected.length === 0 && !running) return null;

  const okCount = results?.filter((r) => r.cvId).length ?? 0;
  const failCount = results?.filter((r) => r.error).length ?? 0;

  return (
    <>
      <div className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+5.5rem)] z-40 lg:bottom-6 lg:left-[268px] lg:right-6">
        <div className="mx-auto flex max-w-2xl flex-col gap-3 rounded-xl border border-border bg-card p-3 shadow-xl sm:flex-row sm:items-center sm:gap-4">
          {running ? (
            <>
              <Loader2Icon className="size-4 shrink-0 animate-spin text-muted-foreground" aria-hidden="true" />
              <p className="flex-1 text-sm font-medium text-foreground">
                Đang tạo CV (<span className="font-mono font-bold tabular-nums">{progress.done}/{progress.total}</span>)… mỗi CV mất khoảng 30 giây.
              </p>
              <div className="h-2 w-full overflow-hidden rounded-full bg-muted sm:max-w-48" role="progressbar" aria-valuenow={progress.done} aria-valuemin={0} aria-valuemax={progress.total}>
                <div className="h-full rounded-full bg-foreground transition-[width]" style={{ width: `${progress.total > 0 ? (progress.done / progress.total) * 100 : 0}%` }} />
              </div>
            </>
          ) : (
            <>
              <p className="flex flex-1 items-center gap-2.5 text-sm font-semibold text-foreground">
                <span className="size-2.5 shrink-0 rounded-full bg-emerald-600" aria-hidden="true" />
                <span className="font-mono font-bold tabular-nums">{selected.length}</span> việc làm đã chọn
                {selected.length > MAX_BATCH_TAILOR && <span className="font-normal text-muted-foreground">(tối đa {MAX_BATCH_TAILOR} CV/lượt)</span>}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" size="sm" variant="ghost" onClick={selectAllReady} className="h-8 gap-1.5 px-2.5 text-xs text-muted-foreground hover:text-foreground">
                  Chọn tất cả đủ điều kiện
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={clearSelection} className="h-8 gap-1 px-2.5 text-xs text-muted-foreground hover:text-foreground">
                  <XIcon className="size-3.5" />
                  Bỏ chọn
                </Button>
                <Button type="button" size="sm" onClick={run} className="h-8 gap-1.5 px-3 text-xs font-semibold">
                  <ZapIcon className="size-3.5" />
                  Tạo CV hàng loạt ({selected.length})
                </Button>
              </div>
            </>
          )}
        </div>
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Kết quả tạo bộ CV</DialogTitle>
            <DialogDescription>
              {results && okCount > 0 && `${okCount} CV đã lưu trong Ví hồ sơ.`}
              {failCount > 0 && ` ${failCount} vị trí bị lỗi — có thể thử lại sau.`}
              {' '}Mở tin gốc để tự nộp đơn (hệ thống không gửi hồ sơ hộ bạn).
            </DialogDescription>
          </DialogHeader>
          {results?.some((r) => r.creditsOut) && (
            <Button type="button" size="sm" href="/upgrade" className="h-9 gap-1.5 self-start font-semibold">
              <ZapIcon className="size-3.5" />
              Nâng cấp để tạo tiếp các vị trí còn lại
            </Button>
          )}
          <ul className="divide-y divide-border rounded-lg border border-border">
            {(results ?? []).map((r) => (
              <li key={r.jobId} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 p-3">
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{r.title}</span>
                {r.cvId ? (
                  <>
                    <Button size="sm" variant="outline" href={`/cv/${r.cvId}`} className="h-8 gap-1 text-xs">
                      Bản CV riêng
                    </Button>
                    {isSafeHttpUrl(r.applyUrl) && (
                      <Button size="sm" variant="ghost" href={r.applyUrl ?? undefined} target="_blank" rel="noopener noreferrer" className="h-8 gap-1 text-xs text-muted-foreground">
                        Mở tin gốc
                      </Button>
                    )}
                  </>
                ) : (
                  <span className="text-xs text-destructive">{r.error}</span>
                )}
              </li>
            ))}
          </ul>
          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
          <DialogFooter>
            <Button size="sm" variant="outline" onClick={() => { setDialogOpen(false); clearSelection(); }} className="h-9">
              Đóng
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
