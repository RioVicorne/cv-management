import { useState } from 'react';
import {
  MenuIcon,
  WalletIcon,
  LayoutDashboardIcon,
  FileTextIcon,
  LogOutIcon,
  LogInIcon,
  GaugeIcon,
  UsersIcon,
  BriefcaseIcon,
  RefreshCcwIcon,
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
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import LogoutConfirmDialog from '@/components/layout/LogoutConfirmDialog';
import ThemeToggle from '@/components/layout/ThemeToggle';
import { displayName } from '@/lib/utils';

export interface NavUser {
  name?: string | null;
  email: string;
  avatarUrl?: string | null;
}

interface MobileNavProps {
  user: NavUser | null;
  /** ADR-045: menu quản trị trên trang /admin* thay cho menu user-space */
  variant?: 'user' | 'admin';
}

export default function MobileNav({ user, variant = 'user' }: MobileNavProps) {
  const [logoutOpen, setLogoutOpen] = useState(false);
  const name = user ? displayName(user.name, user.email) : '';
  const initials = name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0].toUpperCase())
    .join('');

  return (
    <div className="flex items-center gap-1.5">
      <ThemeToggle />
      <Sheet>
        <SheetTrigger asChild>
          <Button variant="outline" size="icon" className="size-8.5 rounded-lg border-border/70 shadow-2xs" aria-label="Mở menu">
            <MenuIcon className="size-4" />
          </Button>
        </SheetTrigger>
        <SheetContent side="right" className="flex w-[85vw] max-w-xs flex-col gap-0 p-0">
          <SheetHeader className="border-b border-border/70 p-4 pr-14 text-left">
            <SheetTitle className="flex items-center gap-2 text-sm font-semibold tracking-tight">
              <div className="flex size-7 items-center justify-center rounded-lg bg-foreground text-background font-mono text-xs font-black tracking-tighter shadow-xs">
                RF
              </div>
              <span className="font-black tracking-tight text-foreground">RESU<span className="font-light text-muted-foreground">FORGE</span></span>
            </SheetTitle>
            <SheetDescription className="text-xs leading-relaxed text-muted-foreground">
              {variant === 'admin' ? 'Console quản trị · Tổng quan nền tảng' : 'Ví hồ sơ · Đối chiếu · CV theo từng cơ hội'}
            </SheetDescription>
          </SheetHeader>

          {user && (
            <nav aria-label="Menu chính" className="p-3">
              {(variant === 'admin'
                ? [
                    { href: '/admin', label: 'Tổng quan', icon: GaugeIcon },
                    { href: '/admin/users', label: 'Người dùng', icon: UsersIcon },
                    { href: '/admin/jobs', label: 'Kho việc làm', icon: BriefcaseIcon },
                    { href: '/admin/matches', label: 'Lượt đối chiếu', icon: LayoutDashboardIcon },
                    { href: '/admin/sync', label: 'Đồng bộ nguồn', icon: RefreshCcwIcon },
                  ]
                : [
                    { href: '/wallet', label: 'Ví hồ sơ', icon: WalletIcon },
                    { href: '/dashboard', label: 'Đối chiếu', icon: LayoutDashboardIcon },
                    { href: '/profiles', label: 'CV đã lưu', icon: FileTextIcon },
                  ]
              ).map(({ href, label, icon: Icon }) => (
                <SheetClose asChild key={href}>
                  <a
                    href={href}
                    className="flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
                  >
                    <Icon className="size-4 shrink-0" />
                    <span>{label}</span>
                  </a>
                </SheetClose>
              ))}
            </nav>
          )}

          <div className="flex-1" />

          <div className="border-t border-border/70 p-3">
            {user ? (
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-3 rounded-xl border border-border/70 bg-muted/30 p-3">
                  <Avatar className="size-9 ring-1 ring-border">
                    {user.avatarUrl && (
                      <AvatarImage src={user.avatarUrl} alt={name} referrerPolicy="no-referrer" />
                    )}
                    <AvatarFallback className="bg-primary/10 text-xs font-semibold text-primary">
                      {initials}
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-foreground">{name}</p>
                    <p className="truncate text-xs text-muted-foreground">{user.email}</p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Đăng xuất"
                    title="Đăng xuất"
                    onClick={() => setLogoutOpen(true)}
                    className="size-9 text-destructive hover:bg-destructive/10 hover:text-destructive"
                  >
                    <LogOutIcon className="size-4" />
                  </Button>
                </div>
                <p className="pt-1 text-center font-mono text-[10px] uppercase tracking-widest text-muted-foreground/60">
                  RESUFORGE
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                <SheetClose asChild>
                  <Button href="/login" size="lg" className="w-full gap-2.5">
                    <LogInIcon className="size-4" />
                    Đăng nhập
                  </Button>
                </SheetClose>
                <p className="pt-1 text-center font-mono text-[10px] uppercase tracking-widest text-muted-foreground/60">
                  RESUFORGE
                </p>
              </div>
            )}
          </div>
        </SheetContent>
      </Sheet>
      <LogoutConfirmDialog open={logoutOpen} onOpenChange={setLogoutOpen} />
    </div>
  );
}
