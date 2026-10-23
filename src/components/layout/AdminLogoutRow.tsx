import { useState } from 'react';
import LogoutConfirmDialog from '@/components/layout/LogoutConfirmDialog';
import { LogOutIcon, ShieldCheckIcon } from 'lucide-react';

// Hàng "Quản trị viên" ở đáy sidebar console (ADR-045/046) khi đăng nhập bằng cookie
// quản trị mà không có user session — tách thành island để dùng popup xác nhận
// đăng xuất chung (LogoutConfirmDialog, 2026-10-23) thay cho window.confirm.
export default function AdminLogoutRow() {
  const [logoutOpen, setLogoutOpen] = useState(false);

  return (
    <>
      <div className="mt-4 flex items-center gap-3 rounded-lg px-2 py-2.5 transition-colors hover:bg-sidebar-accent/70">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-foreground text-background">
          <ShieldCheckIcon className="size-4" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xs font-semibold text-sidebar-foreground">Quản trị viên</span>
          <span className="mt-0.5 block truncate text-[10px] text-sidebar-foreground/55">Phiên đăng nhập riêng</span>
        </span>
        <button
          type="button"
          aria-label="Đăng xuất quản trị"
          title="Đăng xuất quản trị"
          onClick={() => setLogoutOpen(true)}
          className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-md text-destructive transition-colors hover:bg-destructive/10"
        >
          <LogOutIcon className="size-4" />
        </button>
      </div>
      <LogoutConfirmDialog open={logoutOpen} onOpenChange={setLogoutOpen} action="/api/admin/logout" />
    </>
  );
}
