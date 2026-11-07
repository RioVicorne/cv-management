import { useEffect, useState } from 'react';
import {
  BriefcaseIcon,
  CpuIcon,
  GaugeIcon,
  MenuIcon,
  RefreshCcwIcon,
  RssIcon,
  ScrollTextIcon,
  TargetIcon,
  UsersIcon,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';

// Drawer nav mobile cho console admin (ADR-153): hamburger ở mobile header mở
// Sheet trượt từ trái — full nav (kể cả "Nguồn việc làm" từng thiếu ở bottom
// nav). Danh sách mục truyền từ AdminLayout (SSR, một nguồn duy nhất) qua props
// serializable: icon là TÊN, map sang component ở đây vì component không qua
// được ranh giới island.

export interface AdminNavItem {
  href: string;
  label: string;
  icon: string;
}

export interface AdminNavSection {
  label: string;
  items: AdminNavItem[];
}

const ICONS: Record<string, LucideIcon> = {
  gauge: GaugeIcon,
  users: UsersIcon,
  rss: RssIcon,
  briefcase: BriefcaseIcon,
  target: TargetIcon,
  cpu: CpuIcon,
  refresh: RefreshCcwIcon,
  'scroll-text': ScrollTextIcon,
};

export default function AdminMobileNav({ sections }: { sections: AdminNavSection[] }) {
  // Path lấy sau mount để tránh hydration mismatch (island được SSR trước)
  const [path, setPath] = useState('');
  useEffect(() => {
    setPath(window.location.pathname);
  }, []);
  const isActive = (href: string) => (href === '/admin' ? path === href : path.startsWith(href));

  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="size-8.5 shrink-0 rounded-lg text-muted-foreground hover:bg-muted/60 hover:text-foreground"
          aria-label="Mở menu quản trị"
        >
          <MenuIcon className="size-4" />
        </Button>
      </SheetTrigger>
      <SheetContent side="left" className="flex w-[85vw] max-w-xs flex-col gap-0 p-0">
        <SheetHeader className="border-b border-border/70 p-4 pr-14 text-left">
          <SheetTitle className="flex items-center gap-2 text-sm font-semibold tracking-tight">
            <span className="font-mono text-[13px] font-bold tracking-tight text-foreground">Việc Nhanh<span className="ml-[0.12em] text-[1.25em] font-extrabold leading-none text-primary">AI</span></span>
            <span className="folio-stamp stamp-solid">Admin</span>
          </SheetTitle>
          <SheetDescription className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            Console quản trị
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto p-2">
          {sections.map((section, sIdx) => (
            <div
              key={section.label ?? `sec-${sIdx}`}
              className={sIdx === 0 ? 'mb-4 mt-1 flex flex-col gap-1' : 'mb-4 flex flex-col gap-1 border-t border-border/60 pt-3'}
            >
              <p className="px-2.5 py-1 font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground/60">
                {section.label}
              </p>
              {section.items.map(({ href, label, icon }) => {
                const Icon = ICONS[icon] ?? GaugeIcon;
                const active = isActive(href);
                return (
                  <SheetClose asChild key={href}>
                    <a
                      href={href}
                      aria-current={active ? 'page' : undefined}
                      className={`flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm transition-colors ${
                        active
                          ? 'bg-foreground font-medium text-background'
                          : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                      }`}
                    >
                      <Icon className="size-[18px] shrink-0" aria-hidden="true" />
                      <span>{label}</span>
                    </a>
                  </SheetClose>
                );
              })}
            </div>
          ))}
        </div>

        <div className="border-t border-border/70 p-3">
          <p className="text-center text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground/60">
            Phiên quản trị riêng biệt · TTL 8h
          </p>
        </div>
      </SheetContent>
    </Sheet>
  );
}
