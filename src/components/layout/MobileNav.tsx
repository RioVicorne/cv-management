import { useEffect, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  BriefcaseIcon,
  CalendarDaysIcon,
  ChevronDownIcon,
  FileTextIcon,
  FolderOpenIcon,
  LayoutDashboardIcon,
  ListChecksIcon,
  LogInIcon,
  MenuIcon,
  TicketIcon,
  ZapIcon,
} from 'lucide-react';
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
  matchCreditsMax: number;
}

// Menu mobile user-space (ADR-057: console admin có AdminLayout riêng). Drawer
// trượt từ TRÁI (2026-10-24, theo yêu cầu chủ project) — cùng cấu trúc sidebar
// desktop: Tổng quan riêng + hai nhóm chức năng, icon outline đồng nhất.
// ADR-080: nhóm Ứng tuyển 3 trang con; badge cần chú ý — từ ADR-345 shell-first
// không còn prop từ Base: script layout fetch GET /api/nav-badges một lần rồi
// phát sự kiện 'cvm:nav-badges' (kèm window.__cvmNavBadges cho island mount
// muộn hơn script).
interface MobileNavProps {
  user: NavUser | null;
}

type MobileNavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  badge?: string;
  badgeClass?: string;
};

const NAV_SECTIONS: Array<{ label?: string; items: MobileNavItem[] }> = [
  { items: [{ href: '/overview', label: 'Tổng quan', icon: LayoutDashboardIcon }] },
  {
    // 2026-11-21 (owner): ỨNG TUYỂN trước HỒ SƠ NGHỀ NGHIỆP — đồng bộ Base.astro
    label: 'ỨNG TUYỂN',
    items: [
      { href: '/dashboard', label: 'Việc làm', icon: BriefcaseIcon },
      { href: '/dashboard/board', label: 'Theo dõi', icon: ListChecksIcon },
      { href: '/dashboard/calendar', label: 'Lịch', icon: CalendarDaysIcon },
    ],
  },
  {
    label: 'HỒ SƠ NGHỀ NGHIỆP',
    items: [
      { href: '/wallet', label: 'Ví hồ sơ', icon: FolderOpenIcon },
      { href: '/wallet/cv', label: 'CV đã lưu', icon: FileTextIcon },
    ],
  },
  {
    // ADR-257: nhóm thương mại đứng cuối — đồng bộ desktop Base.astro
    label: 'GÓI & THANH TOÁN',
    items: [
      { href: '/credits', label: 'Số dư Job', icon: TicketIcon },
      { href: '/upgrade', label: 'Nâng cấp', icon: ZapIcon },
    ],
  },
];

export default function MobileNav({ user }: MobileNavProps) {
  // Path lấy sau mount để tránh hydration mismatch (island được SSR trước)
  const [path, setPath] = useState('');
  useEffect(() => {
    setPath(window.location.pathname);
  }, []);
  // Badge nav (ADR-345): script layout fetch rồi phát 'cvm:nav-badges'; nếu
  // island mount sau script thì đọc thẳng kết quả đã lưu trên window.
  const [badges, setBadges] = useState<{ pending?: number; upcoming?: number } | null>(null);
  useEffect(() => {
    const cached = (window as unknown as { __cvmNavBadges?: { pending?: number; upcoming?: number } }).__cvmNavBadges;
    if (cached) {
      setBadges(cached);
      return;
    }
    const onBadges = (e: Event) => setBadges((e as CustomEvent<{ pending?: number; upcoming?: number }>).detail);
    window.addEventListener('cvm:nav-badges', onBadges);
    return () => window.removeEventListener('cvm:nav-badges', onBadges);
  }, []);
  // Active: mục dài nhất thắng — /dashboard và /dashboard/board không cùng sáng.
  const allHrefs = NAV_SECTIONS.flatMap((s) => s.items.map((i) => i.href));
  const hrefMatches = (h: string) => path === h || path.startsWith(`${h}/`);
  const isActive = (href: string) =>
    hrefMatches(href) && !allHrefs.some((other) => other !== href && other.length > href.length && hrefMatches(other));
  // Chỉ giữ badge điều hướng cần chú ý: việc chờ quyết định và lịch sắp tới.
  const dynBadges: Record<string, { badge: string; badgeClass: string }> = {};
  if (badges?.pending && badges.pending > 0) dynBadges['/dashboard'] = { badge: String(badges.pending), badgeClass: 'stamp-warning' };
  if (badges?.upcoming && badges.upcoming > 0) dynBadges['/dashboard/calendar'] = { badge: String(badges.upcoming), badgeClass: 'stamp-warning' };

  return (
    <>
      <Sheet>
        <SheetTrigger asChild>
          <Button variant="ghost" size="icon" className="size-8.5 rounded-lg text-muted-foreground hover:bg-muted/60 hover:text-foreground" aria-label="Mở menu">
            <MenuIcon className="size-4" />
          </Button>
        </SheetTrigger>
        <SheetContent side="left" className="flex w-[85vw] max-w-xs flex-col gap-0 bg-white p-0">
          <SheetHeader className="border-b border-border/50 p-4 pr-14 text-left">
            <SheetTitle className="flex items-center gap-2 text-sm font-semibold tracking-tight">
              <LogoMarkIcon className="size-7 shrink-0" />
              <span className="font-semibold tracking-[-.02em] text-foreground">Việc Nhanh<span className="ml-[0.12em] text-[1.25em] font-extrabold leading-none text-primary">AI</span></span>
            </SheetTitle>
            <SheetDescription className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              Ví hồ sơ nghề nghiệp
            </SheetDescription>
          </SheetHeader>

          <div className="flex-1 overflow-y-auto p-3 pt-4">
            {NAV_SECTIONS.map((section, sIdx) => {
              const links = section.items.map(({ href, label, icon: Icon, badge, badgeClass }) => {
                  const active = isActive(href);
                  const dyn = dynBadges[href];
                  const shownBadge = dyn?.badge ?? badge;
                  const shownBadgeClass = dyn?.badgeClass ?? badgeClass;
                  const link = (
                    <a
                      href={href}
                      aria-current={active ? 'page' : undefined}
                      className={`flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-[14px] font-medium transition-colors duration-150 ${
                        active
                          ? 'bg-primary/[0.085] text-primary'
                          : 'text-muted-foreground hover:bg-muted/65 hover:text-foreground'
                      }`}
                    >
                      <Icon className="size-[18px] shrink-0" strokeWidth={1.8} aria-hidden="true" />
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
              });

              if (!section.label) {
                return <div key={`sec-${sIdx}`} className="mb-5 flex flex-col gap-1">{links}</div>;
              }

              return (
                <details key={section.label} open className="group mb-5">
                  <summary className="flex min-h-8 cursor-pointer list-none items-center justify-between px-3 py-1 text-[10px] font-semibold tracking-[0.11em] text-muted-foreground/65 marker:hidden">
                    {section.label}
                    <ChevronDownIcon className="size-3.5 transition-transform group-open:rotate-180" aria-hidden="true" />
                  </summary>
                  <div className="mt-1 flex flex-col gap-1">{links}</div>
                </details>
              );
            })}
          </div>

          <div className="border-t border-border/70 p-2">
            {user ? (
              <div className="sidebar-user-card w-full">
                <SidebarUserMenu mobile user={{ id: user.id, name: user.name, email: user.email, avatarUrl: user.avatarUrl, matchCredits: user.matchCredits, matchCreditsMax: user.matchCreditsMax }} />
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
