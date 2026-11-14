import { useEffect, useState } from 'react';
import { MenuIcon, LogInIcon } from 'lucide-react';
import type { IconType } from 'react-icons';
import {
  TiArrowShuffle,
  TiCalendar,
  TiDocumentText,
  TiFlowSwitch,
  TiFolderOpen,
  TiThLarge,
  TiTicket,
} from 'react-icons/ti';
import { Button } from '@/components/ui/button';
import { LogoMarkIcon } from '@/components/LogoMarkIcon';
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
  matchCredits: number;
  followupCredits: number;
  matchCreditsMax: number;
}

// Menu mobile user-space (ADR-057: console admin có AdminLayout riêng). Drawer
// trượt từ TRÁI (2026-10-24, theo yêu cầu chủ project) — cùng cấu trúc sidebar
// desktop: Trang chủ lẻ trên cùng + nhóm có label, icon Typicons màu riêng.
// ADR-080: nhóm Ứng tuyển 3 trang con; badge số liệu truyền từ Base (SSR).
interface MobileNavProps {
  user: NavUser | null;
  badges?: { pending?: number; tracking?: number; upcoming?: number };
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
      { href: '/wallet/cv', label: 'CV đã tạo', icon: TiDocumentText, color: '#8b5cf6' },
      { href: '/credits', label: 'Credits', icon: TiTicket, color: '#ec4899' },
    ],
  },
  {
    label: 'Ứng tuyển',
    items: [
      { href: '/dashboard', label: 'Việc làm', icon: TiArrowShuffle, color: '#0ea5e9' },
      { href: '/dashboard/board', label: 'Theo dõi', icon: TiFlowSwitch, color: '#6366f1' },
      { href: '/dashboard/calendar', label: 'Lịch', icon: TiCalendar, color: '#14b8a6' },
    ],
  },
];

export default function MobileNav({ user, badges }: MobileNavProps) {
  // Path lấy sau mount để tránh hydration mismatch (island được SSR trước)
  const [path, setPath] = useState('');
  useEffect(() => {
    setPath(window.location.pathname);
  }, []);
  // Active: mục dài nhất thắng — /dashboard và /dashboard/board không cùng sáng.
  const allHrefs = NAV_SECTIONS.flatMap((s) => s.items.map((i) => i.href));
  const hrefMatches = (h: string) => path === h || path.startsWith(`${h}/`);
  const isActive = (href: string) =>
    hrefMatches(href) && !allHrefs.some((other) => other !== href && other.length > href.length && hrefMatches(other));
  // Badge động theo href (ADR-080) — ưu tiên badge tĩnh của mục (như "07" của ví).
  const dynBadges: Record<string, { badge: string; badgeClass: string }> = {};
  if (badges?.pending && badges.pending > 0) dynBadges['/dashboard'] = { badge: String(badges.pending), badgeClass: 'stamp-warning' };
  if (badges?.tracking && badges.tracking > 0) dynBadges['/dashboard/board'] = { badge: String(badges.tracking), badgeClass: 'stamp-outline' };
  if (badges?.upcoming && badges.upcoming > 0) dynBadges['/dashboard/calendar'] = { badge: String(badges.upcoming), badgeClass: 'stamp-warning' };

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
              <LogoMarkIcon className="size-7 shrink-0" />
              <span className="font-semibold tracking-[-.02em] text-foreground">Việc Nhanh<span className="ml-[0.12em] text-[1.25em] font-extrabold leading-none text-primary">AI</span></span>
              <span className="folio-stamp stamp-outline ml-auto">V1.0.0</span>
            </SheetTitle>
            <SheetDescription className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              Ví hồ sơ nghề nghiệp
            </SheetDescription>
          </SheetHeader>

          <div className="flex-1 overflow-y-auto p-2">
            {NAV_SECTIONS.map((section, sIdx) => (
              <div
                key={section.label ?? `sec-${sIdx}`}
                className={
                  section.label
                    ? 'mb-4 mt-1 flex flex-col gap-1 border-t border-border/60 pt-3'
                    : 'mb-4 flex flex-col gap-1'
                }
              >
                {section.label && (
                  <p className="px-2.5 py-1 text-[12px] font-semibold tracking-tight text-muted-foreground/60">
                    {section.label}
                  </p>
                )}
                {section.items.map(({ href, label, icon: Icon, badge, badgeClass }) => {
                  const active = isActive(href);
                  const dyn = dynBadges[href];
                  const shownBadge = dyn?.badge ?? badge;
                  const shownBadgeClass = dyn?.badgeClass ?? badgeClass;
                  const link = (
                    <a
                      href={href}
                      aria-current={active ? 'page' : undefined}
                      className={`flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm transition-colors ${
                        active
                          ? 'bg-primary font-medium text-primary-foreground'
                          : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                      }`}
                    >
                      {/* Icon đồng bộ sidebar: idle không tô màu brand — màu chỉ
                          là hiệu ứng hover của sidebar, drawer giữ trung tính */}
                      <Icon className="size-[18px] shrink-0" aria-hidden="true" />
                      <span>{label}</span>
                      {shownBadge && (
                        <span className={`folio-stamp ml-auto ${shownBadgeClass ?? 'stamp-outline'}`}>{shownBadge}</span>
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
              <div className="sidebar-user-card w-full">
                <SidebarUserMenu mobile user={{ id: user.id, name: user.name, email: user.email, avatarUrl: user.avatarUrl, matchCredits: user.matchCredits, followupCredits: user.followupCredits, matchCreditsMax: user.matchCreditsMax }} />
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
                  Việc Nhanh AI · Ví hồ sơ nghề nghiệp
                </p>
              </div>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
