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
        className="flex cursor-pointer items-center gap-1.5 rounded p-1 text-left font-mono text-[11px] text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
      >
        <LogOutIcon className="size-3.5" />
        <span>Đăng xuất</span>
      </button>
      <LogoutConfirmDialog open={open} onOpenChange={setOpen} />
    </>
  );
}
