// ADR-129 (audit G3): account panel DÙNG CHUNG giữa trang /settings (SSR,
// không hydrate) và modal SettingsDialog (truyền onNavigate để đóng modal khi
// điều hướng) — thay vì nhân bản markup avatar + rows ở 2 nơi (drift F-02).

import { ChevronRightIcon, SettingsIcon, WalletIcon } from 'lucide-react';

interface AccountPanelProps {
  name: string;
  email: string;
  avatarUrl?: string | null;
  initials: string;
  userId: string;
  /** Modal truyền để đóng khi bấm link điều hướng; trang /settings không truyền. */
  onNavigate?: () => void;
}

export default function AccountPanel({ name, email, avatarUrl, initials, userId, onNavigate }: AccountPanelProps) {
  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center gap-4">
        <span className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-full bg-primary font-mono text-lg font-bold text-primary-foreground ring-1 ring-border">
          {avatarUrl ? (
            <img src={avatarUrl} alt={name} referrerPolicy="no-referrer" className="size-full object-cover" />
          ) : (
            initials || 'U'
          )}
        </span>
        <div className="flex min-w-0 flex-col leading-tight">
          <div className="flex flex-wrap items-center gap-2">
            <p className="truncate text-[17px] font-semibold tracking-[-0.01em]">{name}</p>
            <span className="folio-stamp stamp-success">Đã xác thực</span>
          </div>
          <p className="truncate pt-0.5 font-mono text-[12px] text-muted-foreground">{email}</p>
        </div>
      </div>
      <div className="flex flex-col">
        <a
          href="/wallet"
          onClick={onNavigate}
          className="flex min-h-14 items-center justify-between gap-3 border-b border-border/70 py-3 transition-colors hover:text-foreground"
        >
          <span className="flex items-start gap-3">
            <WalletIcon className="mt-0.5 size-4 text-muted-foreground/70" aria-hidden="true" />
            <span className="flex flex-col">
              <span className="text-[14px] font-semibold tracking-[-0.01em]">Hồ sơ &amp; ví giấy tờ</span>
              <span className="text-[13px] text-muted-foreground">Sửa tên, liên hệ, kỹ năng, kinh nghiệm…</span>
            </span>
          </span>
          <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground/50" aria-hidden="true" />
        </a>
        <div className="flex min-h-14 items-center justify-between gap-3 py-3">
          <span className="flex items-start gap-3">
            <SettingsIcon className="mt-0.5 size-4 text-muted-foreground/70" aria-hidden="true" />
            <span className="flex flex-col">
              <span className="text-[14px] font-semibold tracking-[-0.01em]">Mã tài khoản</span>
              <span className="font-mono text-[12px] text-muted-foreground">{userId.slice(0, 8).toUpperCase()}…</span>
            </span>
          </span>
        </div>
      </div>
    </div>
  );
}
