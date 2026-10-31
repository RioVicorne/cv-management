import { CircleIcon, KeyIcon, LaptopIcon, MonitorSmartphoneIcon } from 'lucide-react';
import type { SessionItem } from '@/components/security/types';

// Panel chi tiết Phiên đăng nhập dùng chung (ADR-115): trang /security bọc trong
// section card riêng; modal Cài đặt render thẳng. Ngày giờ định dạng từ chuỗi
// UTC của D1 (created_at/expires_at) như frontmatter /security cũ.
// onManagePassword (tuỳ chọn): modal chuyển sang màn Mật khẩu thay vì link
// /security?tab=password của trang.
interface SessionsPanelProps {
  sessions: SessionItem[];
  hasPassword: boolean;
  onManagePassword?: () => void;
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

export default function SessionsPanel({ sessions, hasPassword, onManagePassword, showHeader = true }: SessionsPanelProps) {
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
        <span className="inline-flex shrink-0 items-center rounded-full bg-muted px-2.5 py-1 text-[11px] font-medium text-muted-foreground">{sessions.length} phiên</span>
      </div>      )}


      <ul className="flex flex-col gap-2">
        {sessions.map((s) => (
          <li
            key={s.id}
            className={
              s.current
                ? 'flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-600/30 bg-emerald-50/40 p-3 dark:border-emerald-400/20 dark:bg-emerald-400/5'
                : 'flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 p-3'
            }
          >
            <div className="flex min-w-0 items-center gap-3">
              <span
                className={
                  s.current
                    ? 'grid size-9 shrink-0 place-items-center rounded-lg bg-card text-emerald-700 shadow-sm dark:text-emerald-400'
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
        {sessions.length === 0 && (
          <li className="rounded-lg border border-dashed border-border p-3 text-[13px] text-muted-foreground">Không có phiên nào còn hiệu lực.</li>
        )}
      </ul>

      {hasPassword ? (
        onManagePassword ? (
          <button
            type="button"
            onClick={onManagePassword}
            className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 p-3 transition-colors hover:bg-muted/60"
          >
            <span className="flex items-center gap-2.5">
              <KeyIcon className="size-4 text-muted-foreground" aria-hidden="true" />
              <span className="text-[13px] font-medium">Thu hồi mọi phiên khác</span>
            </span>
            <span className="folio-stamp stamp-neutral">Đổi mật khẩu →</span>
          </button>
        ) : (
          <a href="/security?tab=password" className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 p-3 transition-colors hover:bg-muted/60">
            <span className="flex items-center gap-2.5">
              <KeyIcon className="size-4 text-muted-foreground" aria-hidden="true" />
              <span className="text-[13px] font-medium">Thu hồi mọi phiên khác</span>
            </span>
            <span className="folio-stamp stamp-neutral">Đổi mật khẩu →</span>
          </a>
        )
      ) : (
        <p className="flex items-center gap-2 px-1 text-[11px] text-muted-foreground">
          <CircleIcon className="size-3.5 shrink-0" aria-hidden="true" />
          Tài khoản OAuth — đăng xuất trên nhà cung cấp nếu nghi ngờ bị truy cập.
        </p>
      )}
    </>
  );
}
