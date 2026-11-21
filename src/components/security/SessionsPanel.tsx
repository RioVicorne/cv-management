import { useState } from 'react';
import { KeyIcon, LaptopIcon, Loader2Icon, MonitorSmartphoneIcon } from 'lucide-react';
import type { SessionItem } from '@/components/security/types';

// Panel chi tiết Phiên đăng nhập dùng chung (ADR-115): trang /security bọc trong
// section card riêng; modal Cài đặt render thẳng. Ngày giờ định dạng từ chuỗi
// UTC của D1 (created_at/expires_at) như frontmatter /security cũ.
// ADR-290: nút "Đăng xuất mọi thiết bị khác" (POST /api/auth/logout-others) thế
// chân đường "Thu hồi mọi phiên khác" vốn đi qua đổi mật khẩu (ADR-034).
interface SessionsPanelProps {
  sessions: SessionItem[];
  /** false = trang /security tự có header + đếm ở dòng phụ (ADR-130); modal giữ true. */
  showHeader?: boolean;
}

function fmtDay(value: string): string {
  const day = value.slice(0, 10);
  return `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;
}
function fmtTime(value: string): string {
  return value.slice(11, 16) || '';
}

export default function SessionsPanel({ sessions, showHeader = true }: SessionsPanelProps) {
  const [items, setItems] = useState(sessions);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const otherCount = items.filter((s) => !s.current).length;

  const logoutOthers = async () => {
    if (busy || otherCount === 0) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/auth/logout-others', { method: 'POST', credentials: 'same-origin' });
      if (!res.ok) {
        throw new Error(((await res.json().catch(() => ({}))) as { message?: string }).message ?? 'Không xoá được phiên.');
      }
      setItems((current) => current.filter((s) => s.current));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Không xoá được phiên. Hãy thử lại.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {showHeader && (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
            <MonitorSmartphoneIcon className="size-5" aria-hidden="true" />
          </span>
          <div className="flex flex-col">
            <h2 id="sessions-heading" className="text-lg leading-tight font-semibold">
              Phiên đăng nhập
            </h2>
            <p className="text-[13px] text-muted-foreground">Tự hết hạn sau 30 ngày.</p>
          </div>
        </div>
        <span className="inline-flex shrink-0 items-center rounded-full bg-muted px-2.5 py-1 text-[11px] font-medium text-muted-foreground">{items.length} phiên</span>
      </div>
      )}


      <ul className="flex flex-col gap-2">
        {items.map((s) => (
          <li
            key={s.id}
            className={
              s.current
                ? 'flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-600/30 bg-emerald-50/40 p-3'
                : 'flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 p-3'
            }
          >
            <div className="flex min-w-0 items-center gap-3">
              <span
                className={
                  s.current
                    ? 'grid size-9 shrink-0 place-items-center rounded-lg bg-card text-emerald-700 shadow-sm'
                    : 'grid size-9 shrink-0 place-items-center rounded-lg bg-card text-muted-foreground shadow-sm'
                }
              >
                {s.current ? (
                  <LaptopIcon className="size-4.5" aria-hidden="true" />
                ) : (
                  <MonitorSmartphoneIcon className="size-4.5" aria-hidden="true" />
                )}
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[13px] font-semibold">#{s.id.slice(0, 8)}</span>
                  {s.current && <span className="folio-stamp stamp-success px-1.5 py-px">Hiện tại</span>}
                </span>
                <span className="mt-0.5 text-[11px] tabular-nums text-muted-foreground">
                  Tạo {fmtDay(s.createdAt)}{fmtTime(s.createdAt) ? ` ${fmtTime(s.createdAt)} UTC` : ''} · Hết hạn {fmtDay(s.expiresAt)}
                </span>
              </span>
            </div>
            <div className="flex h-1.5 w-24 shrink-0 overflow-hidden rounded-full bg-muted" title="Thời gian còn lại của phiên" aria-hidden="true">
              <span className="h-full rounded-full bg-foreground/70"></span>
            </div>
          </li>
        ))}
        {items.length === 0 && (
          <li className="rounded-lg border border-dashed border-border p-3 text-[13px] text-muted-foreground">Không có phiên nào còn hiệu lực.</li>
        )}
      </ul>

      {otherCount > 0 && (
        <button
          type="button"
          onClick={logoutOthers}
          disabled={busy}
          className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 p-3 transition-colors hover:bg-muted/60 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <span className="flex items-center gap-2.5">
            {busy ? <Loader2Icon className="size-4 animate-spin text-muted-foreground" aria-hidden="true" /> : <KeyIcon className="size-4 text-muted-foreground" aria-hidden="true" />}
            <span className="text-[13px] font-medium">Đăng xuất mọi thiết bị khác</span>
          </span>
          <span className="folio-stamp stamp-neutral">{busy ? 'Đang xoá…' : `${otherCount} phiên →`}</span>
        </button>
      )}
      {error && <p className="px-1 text-[12px] text-destructive">{error}</p>}
    </>
  );
}
