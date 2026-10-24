import { useState } from 'react';
import LogoutConfirmDialog from '@/components/layout/LogoutConfirmDialog';
import { LogOutIcon } from 'lucide-react';

// Nút đăng xuất dạng icon cho header mobile của AdminLayout (ADR-057) —
// console admin tách riêng khỏi UI user nên không tái dùng MobileNav (có block tài khoản user).
export default function AdminLogoutButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-label="Đăng xuất quản trị"
        title="Đăng xuất quản trị"
        onClick={() => setOpen(true)}
        className="grid size-9 cursor-pointer place-items-center rounded-lg border border-border/70 text-destructive transition-colors hover:bg-destructive/10"
      >
        <LogOutIcon className="size-4" />
      </button>
      <LogoutConfirmDialog open={open} onOpenChange={setOpen} action="/api/admin/logout" />
    </>
  );
}
