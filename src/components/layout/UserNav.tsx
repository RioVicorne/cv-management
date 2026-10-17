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
import { LayoutDashboardIcon, FileTextIcon, UploadIcon, LogOutIcon, BriefcaseIcon } from 'lucide-react';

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

  const firstName = user.name?.split(' ')[0] ?? user.email.split('@')[0];

  const handleLogout = () => {
    const form = document.createElement('form');
    form.method = 'POST';
    form.action = '/api/auth/logout';
    document.body.appendChild(form);
    form.submit();
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="relative h-9 gap-2 rounded-full px-2 py-1 text-sm font-medium hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
          <Avatar className="size-7 ring-1 ring-border shadow-2xs">
            {user.avatarUrl && <AvatarImage src={user.avatarUrl} alt={user.name ?? user.email} referrerPolicy="no-referrer" />}
            <AvatarFallback className="bg-muted text-foreground border border-border text-xs font-semibold">{initials || 'U'}</AvatarFallback>
          </Avatar>
          <span className="hidden max-w-28 truncate font-medium sm:inline-block">{firstName}</span>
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
            <a href="/dashboard" className="flex w-full cursor-pointer items-center gap-2.5">
              <LayoutDashboardIcon className="size-4 opacity-75" />
              <span>Dashboard</span>
            </a>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <a href="/profiles" className="flex w-full cursor-pointer items-center gap-2.5">
              <FileTextIcon className="size-4 opacity-75" />
              <span>CV của tôi</span>
            </a>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <a href="/upload" className="flex w-full cursor-pointer items-center gap-2.5">
              <UploadIcon className="size-4 opacity-75" />
              <span>Tải CV mới</span>
            </a>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <a href="/jobs" className="flex w-full cursor-pointer items-center gap-2.5">
              <BriefcaseIcon className="size-4 opacity-75" />
              <span>Việc làm freelance</span>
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
