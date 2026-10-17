import {
  MenuIcon,
  LayoutDashboardIcon,
  BriefcaseIcon,
  FileTextIcon,
  LogOutIcon,
  LogInIcon,
  UploadIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
  SheetClose,
} from '@/components/ui/sheet';
import { Separator } from '@/components/ui/separator';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import ThemeToggle from '@/components/layout/ThemeToggle';
import { cn } from '@/lib/utils';

export interface NavUser {
  name?: string | null;
  email: string;
  avatarUrl?: string | null;
}

interface MobileNavProps {
  user: NavUser | null;
  currentPath: string;
}

const NAV_ITEMS = [
  { href: '/jobs', label: 'Việc làm freelance', icon: BriefcaseIcon },
  { href: '/dashboard', label: 'Dashboard matching', icon: LayoutDashboardIcon },
  { href: '/profiles', label: 'CV của tôi', icon: FileTextIcon },
  { href: '/upload', label: 'Tải CV lên', icon: UploadIcon },
];

function isActive(currentPath: string, href: string): boolean {
  return href === '/' ? currentPath === '/' : currentPath.startsWith(href);
}

export default function MobileNav({ user, currentPath }: MobileNavProps) {
  const initials = (user?.name || user?.email || 'U')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0].toUpperCase())
    .join('');

  return (
    <div className="flex items-center gap-1.5 md:hidden">
      <ThemeToggle />
      <Sheet>
        <SheetTrigger asChild>
          <Button variant="outline" size="icon" className="size-8.5 rounded-lg border-border/70 shadow-2xs" aria-label="Mở menu">
            <MenuIcon className="size-4" />
          </Button>
        </SheetTrigger>
        <SheetContent side="right" className="flex w-72 flex-col justify-between p-0">
          <div>
            <SheetHeader className="border-b border-border/70 p-4 text-left">
              <SheetTitle className="flex items-center gap-2 text-sm font-bold tracking-tight">
                <div className="flex size-7 items-center justify-center rounded-lg bg-foreground text-background font-mono text-xs font-black tracking-tighter shadow-xs">
                  RF
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="font-black tracking-tight text-foreground">RESU<span class="font-light text-muted-foreground">FORGE</span></span>
                  <span className="rounded bg-muted/80 px-1.5 py-0.5 text-[9px] font-mono font-bold text-muted-foreground uppercase border border-border/50">CORE</span>
                </div>
              </SheetTitle>
              <SheetDescription className="text-xs text-muted-foreground">
                Hệ thống tôi luyện & may đo CV theo việc làm freelance
              </SheetDescription>
            </SheetHeader>

            <nav className="flex flex-col gap-1 p-3" aria-label="Menu chính">
              {NAV_ITEMS.map((item) => (
                <SheetClose asChild key={item.href}>
                  <a
                    href={item.href}
                    aria-current={isActive(currentPath, item.href) ? 'page' : undefined}
                    className={cn(
                      'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                      isActive(currentPath, item.href)
                        ? 'bg-muted text-foreground font-semibold border border-border/70 shadow-2xs'
                        : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground'
                    )}
                  >
                    <item.icon className="size-4 shrink-0 text-muted-foreground" />
                    <span>{item.label}</span>
                  </a>
                </SheetClose>
              ))}
            </nav>
          </div>

          <div className="border-t p-4">
            {user ? (
              <div className="flex flex-col gap-3">
                <div className="flex items-center gap-3 rounded-lg bg-muted/50 p-2">
                  <Avatar className="size-9 ring-1 ring-border">
                    {user.avatarUrl && (
                      <AvatarImage src={user.avatarUrl} alt={user.name ?? user.email} referrerPolicy="no-referrer" />
                    )}
                    <AvatarFallback className="bg-primary/10 text-xs font-semibold text-primary">
                      {initials}
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-foreground">{user.name ?? user.email}</p>
                    <p className="truncate text-xs text-muted-foreground">{user.email}</p>
                  </div>
                </div>
                <form method="post" action="/api/auth/logout">
                  <SheetClose asChild>
                    <Button variant="outline" size="sm" className="w-full text-destructive hover:bg-destructive/10">
                      <LogOutIcon className="size-3.5" />
                      Đăng xuất
                    </Button>
                  </SheetClose>
                </form>
              </div>
            ) : (
              <SheetClose asChild>
                <Button href="/api/auth/login" size="sm" className="w-full gap-2">
                  <LogInIcon className="size-3.5" />
                  Đăng nhập Google
                </Button>
              </SheetClose>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
