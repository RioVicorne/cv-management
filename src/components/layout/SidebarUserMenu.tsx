import { useState } from 'react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import LogoutConfirmDialog from '@/components/layout/LogoutConfirmDialog';
import { displayName } from '@/lib/utils';
import {
  ChevronRightIcon,
  LogOutIcon,
  PlugIcon,
  SettingsIcon,
  ShieldIcon,
} from 'lucide-react';

interface SidebarUserMenuProps {
  user: {
    name?: string | null;
    email: string;
    avatarUrl?: string | null;
  };
}

// Thẻ user đáy sidebar (ADR-070): bấm mở menu nhiều lựa chọn thay vì link
// thẳng /settings. Giữ nguyên/classes hàng cũ (sidebar-hide hoạt động với
// rail 64px nhờ CSS global của Base).
export default function SidebarUserMenu({ user }: SidebarUserMenuProps) {
  const [logoutOpen, setLogoutOpen] = useState(false);

  const name = displayName(user.name, user.email);
  const initials = name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0].toUpperCase())
    .join('');

  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger
          className="group flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-lg px-1.5 py-1 text-left transition-colors outline-none hover:bg-sidebar-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sidebar-ring data-open:bg-sidebar-accent"
          aria-label={`Tài khoản ${user.email}`}
        >
          <span
            className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-full bg-primary text-[13px] font-bold text-primary-foreground ring-1 ring-sidebar-border"
            title={name}
          >
            {user.avatarUrl ? (
              <img src={user.avatarUrl} alt={name} referrerPolicy="no-referrer" className="size-full object-cover" />
            ) : (
              initials || 'U'
            )}
          </span>
          <span className="sidebar-hide flex min-w-0 flex-1 flex-col leading-tight">
            <span className="truncate text-[13px] font-semibold text-sidebar-foreground">{name}</span>
            <span className="truncate text-[11px] text-sidebar-foreground/55">{user.email}</span>
          </span>
          <ChevronRightIcon
            className="sidebar-hide size-4 shrink-0 text-sidebar-foreground/35 transition-transform duration-200 group-hover:translate-x-0.5 group-data-open:rotate-90"
            aria-hidden="true"
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" side="top" sideOffset={6} className="w-56 p-1.5">
          <DropdownMenuItem asChild>
            <a href="/settings" className="flex w-full cursor-pointer items-center gap-2.5">
              <SettingsIcon className="size-4 opacity-75" />
              <span>Cài đặt</span>
            </a>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <a href="/security" className="flex w-full cursor-pointer items-center gap-2.5">
              <ShieldIcon className="size-4 opacity-75" />
              <span>Bảo mật</span>
            </a>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <a href="/mcp" className="flex w-full cursor-pointer items-center gap-2.5">
              <PlugIcon className="size-4 opacity-75" />
              <span>Kết nối AI</span>
            </a>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onSelect={() => setLogoutOpen(true)}
            className="cursor-pointer gap-2.5"
          >
            <LogOutIcon className="size-4" />
            <span>Đăng xuất</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <LogoutConfirmDialog open={logoutOpen} onOpenChange={setLogoutOpen} />
    </>
  );
}
