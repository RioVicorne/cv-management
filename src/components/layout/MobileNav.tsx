import { useEffect, useState } from 'react';
import { MenuIcon, LockIcon, LogOutIcon, LogInIcon, SettingsIcon } from 'lucide-react';
import type { IconType } from 'react-icons';
import {
  TiArrowShuffle,
  TiDocumentText,
  TiFlowSwitch,
  TiFolderOpen,
  TiHomeOutline,
  TiPlug,
} from 'react-icons/ti';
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
import { displayName } from '@/lib/utils';

export interface NavUser {
  id?: string;
  name?: string | null;
  email: string;
  avatarUrl?: string | null;
}

// Menu mobile user-space (ADR-057: console admin có AdminLayout riêng). Drawer
// trượt từ TRÁI (2026-10-24, theo yêu cầu chủ project) — cùng cấu trúc sidebar
// desktop: Trang chủ lẻ trên cùng + nhóm có label, icon Typicons màu riêng.
interface MobileNavProps {
  user: NavUser | null;
}

type MobileNavItem = {
  href: string;
  label: string;
  icon: IconType;
  /** Màu icon riêng (mục chưa active) — trùng bộ màu sidebar desktop */
  color?: string;
  badge?: string;
  badgeClass?: string;
};

const NAV_SECTIONS: Array<{ label?: string; items: MobileNavItem[] }> = [
  { items: [{ href: '/', label: 'Trang chủ', icon: TiHomeOutline, color: '#10b981' }] },
  {
    label: 'Career Studio',
    items: [
      { href: '/wallet', label: '1. Dữ liệu chuẩn xác', icon: TiFolderOpen, color: '#f59e0b', badge: '07', badgeClass: 'stamp-outline' },
      { href: '/dashboard', label: '2. Quyết định & Scenarios', icon: TiArrowShuffle, color: '#0ea5e9' },
      { href: '/pipeline', label: '3. Analysis Pipeline', icon: TiFlowSwitch, color: '#f43f5e' },
    ],
  },
  {
    label: 'Hồ sơ',
    items: [{ href: '/profiles', label: 'CV đã lưu', icon: TiDocumentText, color: '#8b5cf6' }],
  },
  {
    label: 'Tích hợp',
    items: [{ href: '/mcp', label: 'Kết nối AI', icon: TiPlug, color: '#f43f5e' }],
  },
];

export default function MobileNav({ user }: MobileNavProps) {
  const [logoutOpen, setLogoutOpen] = useState(false);
  // Path lấy sau mount để tránh hydration mismatch (island được SSR trước)
  const [path, setPath] = useState('');
  useEffect(() => {
    setPath(window.location.pathname);
  }, []);
  const isActive = (href: string) =>
    href === '/' ? path === '/' : path.startsWith(href);

  const name = user ? displayName(user.name, user.email) : '';
  const initials = name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0].toUpperCase())
    .join('');
  const userRef = user?.id ? `#RF-${user.id.slice(0, 4).toUpperCase()}` : '';

  return (
    <>
      <Sheet>
        <SheetTrigger asChild>
          <Button variant="ghost" size="icon" className="size-8.5 rounded-lg text-muted-foreground hover:bg-muted/60 hover:text-foreground" aria-label="Mở menu">
            <MenuIcon className="size-4" />
          </Button>
        </SheetTrigger>
        <SheetContent side="left" className="flex w-[85vw] max-w-xs flex-col gap-0 p-0">
          <SheetHeader className="border-b border-border/70 p-4 pr-14 text-left">
            <SheetTitle className="flex items-center gap-2 text-sm font-semibold tracking-tight">
              <div className="flex size-7 items-center justify-center rounded-lg bg-primary font-mono text-[13px] font-bold text-primary-foreground shadow-xs">
                RF
              </div>
              <span className="font-semibold tracking-[-.02em] text-foreground">RESUFORGE</span>
              <span className="folio-stamp stamp-outline ml-auto">v1.0</span>
            </SheetTitle>
            <SheetDescription className="text-xs text-muted-foreground">
              Ví hồ sơ nghề nghiệp
            </SheetDescription>
          </SheetHeader>

          <div className="flex-1 overflow-y-auto p-2">
            {NAV_SECTIONS.map((section, sIdx) => (
              <div key={section.label ?? `sec-${sIdx}`} className="mb-4 flex flex-col gap-1">
                {section.label && (
                  <p className="px-2.5 py-1 text-[12px] font-semibold tracking-tight text-muted-foreground/70">
                    {section.label}
                  </p>
                )}
                {section.items.map(({ href, label, icon: Icon, color, badge, badgeClass }) => {
                  const active = isActive(href);
                  const link = (
                    <a
                      href={href}
                      aria-current={active ? 'page' : undefined}
                      className={`flex min-h-11 items-center gap-2 rounded-lg px-2.5 text-sm transition-colors ${
                        active
                          ? 'bg-primary font-medium text-primary-foreground'
                          : 'font-medium text-muted-foreground hover:bg-muted/50 hover:text-foreground'
                      }`}
                    >
                      <Icon
                        className="size-[18px] shrink-0"
                        style={active ? undefined : { color }}
                        aria-hidden="true"
                      />
                      <span>{label}</span>
                      {badge && (
                        <span className={`folio-stamp ml-auto ${badgeClass ?? 'stamp-outline'}`}>{badge}</span>
                      )}
                    </a>
                  );
                  return (
                    <SheetClose asChild key={href}>
                      {link}
                    </SheetClose>
                  );
                })}
              </div>
            ))}
          </div>

          <div className="border-t border-border/70 p-2">
            {user ? (
              <div className="flex flex-col gap-1 rounded-lg border border-border bg-muted/40 p-2">
                <div className="flex items-center gap-2">
                  <Avatar className="size-8 ring-1 ring-border">
                    {user.avatarUrl && (
                      <AvatarImage src={user.avatarUrl} alt={name} referrerPolicy="no-referrer" />
                    )}
                    <AvatarFallback className="bg-primary font-mono text-[13px] font-bold text-primary-foreground">
                      {initials}
                    </AvatarFallback>
                  </Avatar>
                  <div className="flex min-w-0 flex-col leading-tight">
                    <p className="truncate text-[13px] font-semibold text-foreground">{name}</p>
                    <p className="truncate font-mono text-[11px] text-muted-foreground">{user.email}</p>
                  </div>
                </div>
                <div className="flex items-center justify-between pt-1">
                  <span className="folio-stamp stamp-success">Đã xác thực</span>
                  {userRef && (
                    <span className="font-mono text-[11px] text-muted-foreground">{userRef}</span>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-1 border-t border-border pt-1">
                  <SheetClose asChild>
                    <a
                      href="/security"
                      className="flex items-center gap-1.5 rounded p-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      <LockIcon className="size-3.5" />
                      <span>Bảo mật</span>
                    </a>
                  </SheetClose>
                  <SheetClose asChild>
                    <a
                      href="/settings"
                      className="flex items-center justify-center gap-1.5 rounded p-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      <SettingsIcon className="size-3.5" />
                      <span>Cài đặt</span>
                    </a>
                  </SheetClose>
                  <button
                    type="button"
                    onClick={() => setLogoutOpen(true)}
                    className="flex items-center justify-end gap-1.5 rounded p-1 text-right text-[11px] font-medium text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                  >
                    <LogOutIcon className="size-3.5" />
                    <span>Đăng xuất</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-2 p-1">
                <SheetClose asChild>
                  <Button href="/login" size="lg" className="w-full gap-2.5">
                    <LogInIcon className="size-4" />
                    Đăng nhập
                  </Button>
                </SheetClose>
                <p className="pt-1 text-center text-[11px] text-muted-foreground/70">
                  RESUFORGE · Ví hồ sơ nghề nghiệp
                </p>
              </div>
            )}
          </div>
        </SheetContent>
      </Sheet>
      <LogoutConfirmDialog open={logoutOpen} onOpenChange={setLogoutOpen} />
    </>
  );
}
