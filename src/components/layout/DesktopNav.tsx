import { BriefcaseIcon, FileTextIcon, HomeIcon, LayoutDashboardIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import ThemeToggle from '@/components/layout/ThemeToggle';
import UserNav from '@/components/layout/UserNav';
import { cn } from '@/lib/utils';

interface DesktopNavProps {
  user: {
    name?: string | null;
    email: string;
    avatarUrl?: string | null;
  } | null;
  currentPath: string;
}

const NAV_ITEMS = [
  { href: '/', label: 'Home', icon: HomeIcon },
  { href: '/jobs', label: 'Việc làm', icon: BriefcaseIcon },
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboardIcon, auth: true },
  { href: '/profiles', label: 'CV của tôi', icon: FileTextIcon, auth: true },
];

export default function DesktopNav({ user, currentPath }: DesktopNavProps) {
  return (
    <>
      <nav
        className="absolute left-1/2 top-1/2 hidden -translate-x-1/2 -translate-y-1/2 items-center gap-3 lg:flex"
        aria-label="Điều hướng chính"
      >
        {NAV_ITEMS.map((item) => {
          const active = item.href === '/' ? currentPath === '/' : currentPath.startsWith(item.href);
          return (
            <a
              href={item.href}
              data-requires-auth={!user && item.auth ? '' : undefined}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm transition-colors',
                active
                  ? 'bg-foreground font-semibold text-background shadow-xs'
                  : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
              )}
              key={item.href}
            >
              <item.icon className="size-3.5 opacity-70" />
              <span>{item.label}</span>
            </a>
          );
        })}
      </nav>

      <div className="hidden min-w-0 items-center gap-2.5 lg:flex">
        <ThemeToggle />

        {user ? (
          <UserNav user={user} />
        ) : (
          <Button size="sm" href="/login" className="h-9 gap-2 rounded-xl px-3 text-xs font-semibold">
            <span>Đăng nhập</span>
          </Button>
        )}
      </div>
    </>
  );
}
