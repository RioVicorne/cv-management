import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { FileTextIcon, UserRoundIcon, LogOutIcon, ChevronDownIcon } from 'lucide-react';

interface UserNavProps {
  user: {
    name?: string | null;
    email: string;
    avatarUrl?: string | null;
  };
}

export default function UserNav({ user }: UserNavProps) {
  const initials = (user.name || user.email)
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
        <Button
          variant="outline"
          aria-label={`Tài khoản ${user.email}`}
          className="group h-10 max-w-60 gap-2 rounded-xl border-border/70 bg-background px-2 shadow-2xs hover:bg-muted"
        >
          <Avatar className="size-8 shrink-0 ring-1 ring-border/80">
            {user.avatarUrl && <AvatarImage src={user.avatarUrl} alt={user.name ?? user.email} referrerPolicy="no-referrer" />}
            <AvatarFallback className="bg-muted text-foreground border border-border text-[11px] font-bold">{initials || 'U'}</AvatarFallback>
          </Avatar>
          <span className="flex min-w-0 flex-col text-left leading-tight">
            <span className="max-w-32 truncate text-xs font-semibold">{user.name ?? 'Người dùng'}</span>
            <span className="max-w-36 truncate font-mono text-[10px] font-normal text-muted-foreground">{user.email}</span>
          </span>
          <ChevronDownIcon className="size-3 text-muted-foreground transition-transform duration-200 group-data-[state=open]:rotate-180" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-56 p-1.5 shadow-xl" align="end" sideOffset={6}>
        <DropdownMenuLabel className="font-normal px-2.5 py-2">
          <div className="flex flex-col space-y-0.5">
            <p className="truncate text-sm font-semibold text-foreground">{user.name ?? 'Người dùng'}</p>
            <p className="truncate text-xs text-muted-foreground">{user.email}</p>
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuGroup className="space-y-0.5">
          <DropdownMenuItem asChild>
            <a href="/profile" className="flex w-full cursor-pointer items-center gap-2.5">
              <UserRoundIcon className="size-4 opacity-75" />
              <span>Thông tin cá nhân</span>
            </a>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <a href="/profiles" className="flex w-full cursor-pointer items-center gap-2.5">
              <FileTextIcon className="size-4 opacity-75" />
              <span>CV của tôi</span>
            </a>
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          onClick={handleLogout}
          className="cursor-pointer gap-2.5"
        >
          <LogOutIcon className="size-4" />
          <span>Đăng xuất</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
