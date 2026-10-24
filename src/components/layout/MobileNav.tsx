import { useEffect, useState } from 'react';
import { MenuIcon, LogInIcon } from 'lucide-react';
import type { IconType } from 'react-icons';
import {
  TiArrowShuffle,
  TiDocumentText,
  TiFlowSwitch,
  TiFolderOpen,
  TiThLarge,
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
import SidebarUserMenu from '@/components/layout/SidebarUserMenu';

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
  { items: [{ href: '/overview', label: 'Tổng quan', icon: TiThLarge, color: '#10b981' }] },
  {
    label: 'Ví & hồ sơ',
    items: [
      { href: '/wallet', label: 'Ví hồ sơ', icon: TiFolderOpen, color: '#f59e0b', badge: '07', badgeClass: 'stamp-outline' },
      { href: '/profiles', label: 'CV đã lưu', icon: TiDocumentText, color: '#8b5cf6' },
    ],
  },
  {
    label: 'Đối chiếu',
    items: [
      { href: '/dashboard', label: 'Đối chiếu', icon: TiArrowShuffle, color: '#0ea5e9', badge: 'MATCH', badgeClass: 'stamp-success' },
      { href: '/pipeline', label: 'Phân tích', icon: TiFlowSwitch, color: '#f43f5e' },
    ],
  },
  {
    label: 'Tích hợp',
    items: [{ href: '/mcp', label: 'Kết nối AI', icon: TiPlug, color: '#f43f5e' }],
  },
];

export default function MobileNav({ user }: MobileNavProps) {
  // Path lấy sau mount để tránh hydration mismatch (island được SSR trước)
  const [path, setPath] = useState('');
  useEffect(() => {
    setPath(window.location.pathname);
  }, []);
  const isActive = (href: string) =>
    href === '/' ? path === '/' : path.startsWith(href);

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
              <span className="folio-stamp stamp-outline ml-auto">V1.0.0</span>
            </SheetTitle>
            <SheetDescription className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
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
              <div className="rounded-xl border border-border bg-card p-1.5">
                <SidebarUserMenu mobile user={{ id: user.id, name: user.name, email: user.email, avatarUrl: user.avatarUrl }} />
              </div>
            ) : (
              <div className="flex flex-col gap-2 p-1">
                <SheetClose asChild>
                  <Button href="/login" size="lg" className="w-full gap-2.5">
                    <LogInIcon className="size-4" />
                    Đăng nhập
                  </Button>
                </SheetClose>
                <p className="pt-1 text-center text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground/60">
                  RESUFORGE · Ví hồ sơ nghề nghiệp
                </p>
              </div>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
