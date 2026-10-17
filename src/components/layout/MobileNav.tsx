import {
  MenuIcon,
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
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import ThemeToggle from '@/components/layout/ThemeToggle';

export interface NavUser {
  name?: string | null;
  email: string;
  avatarUrl?: string | null;
}

interface MobileNavProps {
  user: NavUser | null;
}

export default function MobileNav({ user }: MobileNavProps) {
  const initials = (user?.name || user?.email || 'U')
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
            <SheetTitle className="flex items-center gap-2 text-sm font-bold tracking-tight">
              <div className="flex size-7 items-center justify-center rounded-lg bg-foreground text-background font-mono text-xs font-black tracking-tighter shadow-xs">
                RF
              </div>
              <div className="flex items-center gap-1.5">
                <span className="font-black tracking-tight text-foreground">RESU<span className="font-light text-muted-foreground">FORGE</span></span>
                <span className="rounded border border-border/50 bg-muted/80 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-muted-foreground">CORE</span>
              </div>
            </SheetTitle>
            <SheetDescription className="text-xs leading-relaxed text-muted-foreground">
              Hệ thống tôi luyện & may đo CV theo việc làm freelance
            </SheetDescription>
          </SheetHeader>

          <div className="flex-1 p-3">
            {user && (
              <div className="flex flex-col gap-1">
                <p className="px-3 pb-2 pt-1 font-mono text-[10px] font-bold uppercase tracking-widest text-muted-foreground/70">
                  Thao tác
                </p>
                <SheetClose asChild>
                  <a href="/upload" className="flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground">
                    <UploadIcon className="size-4 shrink-0" />
                    <span>Tải CV lên</span>
                  </a>
                </SheetClose>
              </div>
            )}
          </div>

          <div className="border-t border-border/70 p-3">
            {user ? (
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-3 rounded-xl border border-border/70 bg-muted/30 p-3">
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
                  <form method="post" action="/api/auth/logout" data-confirm-logout>
                    <Button
                      type="submit"
                      variant="ghost"
                      size="icon"
                      aria-label="Đăng xuất"
                      title="Đăng xuất"
                      className="size-9 text-destructive hover:bg-destructive/10 hover:text-destructive"
                    >
                      <LogOutIcon className="size-4" />
                    </Button>
                  </form>
                </div>
                <p className="pt-1 text-center font-mono text-[10px] uppercase tracking-widest text-muted-foreground/60">
                  RESUFORGE · CORE
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                <SheetClose asChild>
                  <Button href="/api/auth/login" size="lg" className="w-full gap-2.5">
                    <LogInIcon className="size-4" />
                    Đăng nhập Google
                  </Button>
                </SheetClose>
                <p className="pt-1 text-center font-mono text-[10px] uppercase tracking-widest text-muted-foreground/60">
                  RESUFORGE · CORE
                </p>
              </div>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
