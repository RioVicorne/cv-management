import { useState } from 'react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import LogoutConfirmDialog from '@/components/layout/LogoutConfirmDialog';
import { displayName } from '@/lib/utils';
import { LogOutIcon, PlugIcon, SettingsIcon, ShieldIcon } from 'lucide-react';

interface UserNavProps {
  user: {
    name?: string | null;
    email: string;
    avatarUrl?: string | null;
  };
}

// Avatar menu trên navbar (ADR-066, mẫu Stitch "Career Studio"): avatar tròn
// bấm mở dropdown — Cài đặt / Bảo mật / Kết nối AI / Đăng xuất (có xác nhận).
export default function UserNav({ user }: UserNavProps) {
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
      <DropdownMenu>
        <DropdownMenuTrigger
          className="cursor-pointer rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          aria-label={`Tài khoản ${user.email}`}
        >
          <Avatar className="size-8.5 ring-1 ring-border transition-shadow hover:ring-primary/50">
            {user.avatarUrl && <AvatarImage src={user.avatarUrl} alt={name} referrerPolicy="no-referrer" />}
            <AvatarFallback className="bg-primary text-[13px] font-bold text-primary-foreground">
              {initials || 'U'}
            </AvatarFallback>
          </Avatar>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60 p-1.5">
          <DropdownMenuLabel className="px-2.5 py-2 font-normal">
            <div className="flex flex-col space-y-0.5">
              <p className="truncate text-sm font-semibold text-foreground">{name}</p>
              <p className="truncate text-xs text-muted-foreground">{user.email}</p>
            </div>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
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
