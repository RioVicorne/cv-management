import { useState } from 'react';
import LogoutConfirmDialog from '@/components/layout/LogoutConfirmDialog';
import { LogOutIcon } from 'lucide-react';

// Ô "Đăng xuất" trong thẻ user ở đáy sidebar (ADR-061, Stitch design system) —
// mở LogoutConfirmDialog như NavUser/MobileNav, không đổi hành vi.
export default function SidebarLogoutButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1 text-left text-[13px] text-sidebar-foreground/70 transition-colors hover:bg-destructive/10 hover:text-destructive"
      >
        <LogOutIcon className="size-4 shrink-0" />
        <span className="sidebar-hide">Đăng xuất</span>
      </button>
      <LogoutConfirmDialog open={open} onOpenChange={setOpen} />
    </>
  );
}
