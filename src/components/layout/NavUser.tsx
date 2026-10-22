import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from '@/components/ui/avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { displayName } from '@/lib/utils';
import {
  ChevronUpIcon,
  FileTextIcon,
  GaugeIcon,
  KeyRoundIcon,
  LogOutIcon,
  UserRoundIcon,
  WalletCardsIcon,
} from 'lucide-react';

// NavUser kiểu sidebar (shadcn): hàng tài khoản ở đáy rail, bấm mở menu HƯỚNG LÊN
// với các mục dẫn tới từng section — "click vào mới ra section khác" (yêu cầu chủ project 2026-10-19).
// variant="admin" (ADR-045): menu chỉ chứa mục quản trị + đăng xuất, không link user-space.
interface NavUserProps {
  user: {
    name?: string | null;
    email: string;
    avatarUrl?: string | null;
  };
  variant?: 'user' | 'admin';
}

export default function NavUser({ user, variant = 'user' }: NavUserProps) {
  const name = displayName(user.name, user.email);
  const initials = name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0].toUpperCase())
    .join('');

  const handleLogout = () => {
    if (!window.confirm('Bạn có chắc chắn muốn đăng xuất?')) return;
    const form = document.createElement('form');
    form.method = 'POST';
    form.action = '/api/auth/logout';
    document.body.appendChild(form);
    form.submit();
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Menu tài khoản ${user.email}`}
          className="group mt-4 flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left transition-colors hover:bg-sidebar-accent/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sidebar-ring data-[state=open]:bg-sidebar-accent/70"
        >
          <Avatar className="size-9 shrink-0 ring-1 ring-sidebar-border">
            {user.avatarUrl && (
              <AvatarImage src={user.avatarUrl} alt={name} referrerPolicy="no-referrer" />
            )}
            <AvatarFallback className="bg-foreground font-mono text-xs font-bold text-background">
              {initials || 'U'}
            </AvatarFallback>
          </Avatar>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-semibold text-sidebar-foreground">{name}</span>
            <span className="mt-0.5 block truncate text-[10px] text-sidebar-foreground/55">
              {variant === 'admin' ? `Quản trị viên · ${user.email}` : user.email}
            </span>
          </span>
          <ChevronUpIcon className="size-3.5 shrink-0 text-sidebar-foreground/60 transition-transform duration-200 group-data-[state=open]:rotate-180" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" sideOffset={6} className="w-60 p-1.5">
        {variant === 'admin' ? (
          <DropdownMenuItem asChild>
            <a href="/admin" className="flex w-full cursor-pointer items-center gap-2.5">
              <GaugeIcon className="size-4 opacity-75" />
              <span>Tổng quan quản trị</span>
            </a>
          </DropdownMenuItem>
        ) : (
          <>
            <DropdownMenuItem asChild>
              <a href="/wallet/basic-info" className="flex w-full cursor-pointer items-center gap-2.5">
                <UserRoundIcon className="size-4 opacity-75" />
                <span>Thông tin cá nhân</span>
              </a>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <a href="/wallet" className="flex w-full cursor-pointer items-center gap-2.5">
                <WalletCardsIcon className="size-4 opacity-75" />
                <span>Ví hồ sơ</span>
              </a>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <a href="/profiles" className="flex w-full cursor-pointer items-center gap-2.5">
                <FileTextIcon className="size-4 opacity-75" />
                <span>CV đã lưu</span>
              </a>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <a href="/wallet#bao-mat" className="flex w-full cursor-pointer items-center gap-2.5">
                <KeyRoundIcon className="size-4 opacity-75" />
                <span>Bảo mật</span>
              </a>
            </DropdownMenuItem>
          </>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={handleLogout} className="cursor-pointer gap-2.5">
          <LogOutIcon className="size-4" />
          <span>Đăng xuất</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
