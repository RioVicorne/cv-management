import { useEffect, useState } from 'react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import LogoutConfirmDialog from '@/components/layout/LogoutConfirmDialog';
import SettingsDialog from '@/components/settings/SettingsDialog';
import { displayName } from '@/lib/utils';
import {
  ChevronRightIcon,
  LogOutIcon,
  PlugIcon,
  SettingsIcon,
} from 'lucide-react';

interface SidebarUserMenuProps {
  user: {
    id?: string;
    name?: string | null;
    email: string;
    avatarUrl?: string | null;
  };
  /** Trong drawer mobile: menu rộng gần bằng drawer (w-[85vw] max-w-xs) */
  mobile?: boolean;
}

// Thẻ user đáy sidebar (ADR-070): bấm mở menu nhiều lựa chọn thay vì link
// thẳng /settings. Đồng bộ dùng chung cho drawer mobile; khi sidebar thu gọn
// (rail 64px, html[data-sidebar=collapsed] — theo dõi bằng MutationObserver)
// menu bật sang PHẢI avatar và có thêm header tên/email vì card chỉ còn avatar.
export default function SidebarUserMenu({ user, mobile = false }: SidebarUserMenuProps) {
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    const sync = () => setCollapsed(root.getAttribute('data-sidebar') === 'collapsed');
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(root, { attributes: true, attributeFilter: ['data-sidebar'] });
    return () => obs.disconnect();
  }, []);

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
        <DropdownMenuContent
          align={collapsed ? 'end' : 'start'}
          side={collapsed ? 'right' : 'top'}
          sideOffset={collapsed ? 8 : 6}
          className={mobile ? 'w-[calc(85vw-2rem)] max-w-[288px] p-2' : 'w-64 p-1.5'}
        >
          {collapsed && (
            <>
              <DropdownMenuLabel className="px-2.5 py-2 font-normal">
                <div className="flex flex-col space-y-0.5">
                  <p className="truncate text-sm font-semibold text-foreground">{name}</p>
                  <p className="truncate text-xs text-muted-foreground">{user.email}</p>
                </div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
            </>
          )}
          {/* ADR-127: mobile KHÔNG mở modal — điều hướng sang route /settings
              (danh sách dọc + trang con có back); desktop giữ modal 2 cột. */}
          {mobile ? (
            <DropdownMenuItem asChild>
              <a href="/settings" className="flex w-full cursor-pointer items-center gap-2.5">
                <SettingsIcon className="size-4 opacity-75" />
                <span>Cài đặt</span>
              </a>
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem
              onSelect={() => setSettingsOpen(true)}
              className="cursor-pointer gap-2.5"
            >
              <SettingsIcon className="size-4 opacity-75" />
              <span>Cài đặt</span>
            </DropdownMenuItem>
          )}
          <DropdownMenuItem asChild>
            <a href="/mcp" className="flex w-full cursor-pointer items-center gap-2.5">
              <PlugIcon className="size-4 opacity-75" />
              <span>MCP</span>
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
      <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} user={user} />
      <LogoutConfirmDialog open={logoutOpen} onOpenChange={setLogoutOpen} />
    </>
  );
}
