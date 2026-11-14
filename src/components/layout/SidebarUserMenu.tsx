import { useEffect, useState } from 'react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import LogoutConfirmDialog from '@/components/layout/LogoutConfirmDialog';
import SettingsDialog, { type SectionId } from '@/components/settings/SettingsDialog';
import { cn, displayName } from '@/lib/utils';
import {
  ChevronsUpDownIcon,
  LogOutIcon,
  PlugIcon,
  SettingsIcon,
} from 'lucide-react';

interface SidebarUserMenuProps {
  user: {
    id?: string;
    name?: string | null;
    email: string;
    avatarUrl?: string | null;
    matchCredits: number;
    followupCredits: number;
    matchCreditsMax: number;
  };
  /** Trong drawer mobile: menu rộng gần bằng drawer */
  mobile?: boolean;
}

// Thẻ user đáy sidebar kiểu SaaS (ADR-070, ADR-130):
// - Fit khít chiều rộng sidebar (224px trong expanded, w-[--radix-dropdown-menu-trigger-width])
// - UI/UX chuẩn SaaS: Header định danh có avatar + badge trạng thái + ID/gói, icon boxed size-7, phím tắt ⌘,
// - Drawer mobile và rail thu gọn 64px tự động thích ứng mượt mà.
// Deep-link ?popup=<section> (ADR-183): URL có param này → popup Cài đặt mở
// sẵn ở mục đó (dùng bởi redirect /security ở desktop). Mobile không mở modal
// (ADR-127) và param bị xoá sau khi đọc để refresh không tự mở lại.
function readPopupSection(): SectionId | null {
  if (typeof window === 'undefined') return null;
  const p = new URLSearchParams(window.location.search).get('popup');
  return p === 'account' || p === 'appearance' || p === 'security' || p === 'integrations'
    ? (p as SectionId)
    : null;
}

export default function SidebarUserMenu({ user, mobile = false }: SidebarUserMenuProps) {
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [popupSection, setPopupSection] = useState<SectionId | null>(() => (mobile ? null : readPopupSection()));
  const [settingsOpen, setSettingsOpen] = useState(popupSection !== null);
  const [collapsed, setCollapsed] = useState(false);

  // Mở popup ở một mục cụ thể (ADR-184): đổi popupSection → key dialog đổi →
  // remount với initialSection mới (chỉ xảy ra khi popup đang đóng).
  const openSettings = (section: SectionId | null) => {
    setPopupSection(section);
    setSettingsOpen(true);
  };

  useEffect(() => {
    if (!popupSection) return;
    const url = new URL(window.location.href);
    url.searchParams.delete('popup');
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  }, [popupSection]);

  useEffect(() => {
    const root = document.documentElement;
    const sync = () => setCollapsed(root.getAttribute('data-sidebar') === 'collapsed');
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(root, { attributes: true, attributeFilter: ['data-sidebar'] });
    return () => obs.disconnect();
  }, []);

  // Phím tắt ⌘, / Ctrl+, mở modal cài đặt trên desktop
  useEffect(() => {
    if (mobile) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === ',') {
        e.preventDefault();
        setSettingsOpen(true);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobile]);

  const name = displayName(user.name, user.email);
  const initials = name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0].toUpperCase())
    .join('');

  const isMac = typeof navigator !== 'undefined' && /Mac|iPod|iPhone|iPad/.test(navigator.userAgent);
  const matchPct = Math.max(0, Math.min(100, Math.round((user.matchCredits / user.matchCreditsMax) * 100)));
  const matchProgressCls = user.matchCredits <= 3 ? 'bg-amber-500' : 'bg-primary';

  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger
          className="group flex min-h-12 w-full cursor-pointer items-center gap-2.5 rounded-xl border border-sidebar-border bg-sidebar p-2 text-left transition-all hover:bg-sidebar-accent/80 hover:border-sidebar-border/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring data-open:bg-sidebar-accent data-open:border-sidebar-ring/40 data-[state=open]:bg-sidebar-accent data-[state=open]:border-sidebar-ring/40 shadow-xs"
          aria-label={`Tài khoản ${user.email}`}
        >
          <div className="relative size-8.5 shrink-0">
            <span
              className="grid size-8.5 place-items-center overflow-hidden rounded-full bg-primary text-[12px] font-bold text-primary-foreground ring-1 ring-sidebar-border"
              title={name}
            >
              {user.avatarUrl ? (
                <img src={user.avatarUrl} alt={name} referrerPolicy="no-referrer" className="size-full object-cover" />
              ) : (
                initials || 'U'
              )}
            </span>
            <span
              className="absolute -bottom-0.5 -right-0.5 size-2 rounded-full bg-emerald-500 ring-2 ring-sidebar"
              title="Đang hoạt động"
            />
          </div>
          <div className="sidebar-hide flex min-w-0 flex-1 flex-col leading-tight">
            <span className="truncate text-[13px] font-semibold text-sidebar-foreground">{name}</span>
            <span className="truncate text-[11px] text-sidebar-foreground/60">{user.email}</span>
          </div>
          <ChevronsUpDownIcon
            className="sidebar-hide size-3.5 shrink-0 text-sidebar-foreground/40 transition-transform duration-200 group-hover:text-sidebar-foreground/70 group-data-open:rotate-180 group-data-[state=open]:rotate-180"
            aria-hidden="true"
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align={collapsed ? 'end' : 'start'}
          side={collapsed ? 'right' : 'top'}
          sideOffset={8}
          className={cn(
            "rounded-xl border border-border/80 bg-popover/95 backdrop-blur-md shadow-xl shadow-black/8 p-1.5 duration-150 ring-1 ring-black/5",
            collapsed
              ? "w-64"
              : "w-[var(--radix-dropdown-menu-trigger-width,224px)] min-w-[220px]"
          )}
        >
          {/* Header tài khoản kiểu SaaS */}
          <div className="flex items-center gap-2.5 rounded-lg bg-muted/40 p-2 border border-border/40 mb-1">
            <div className="relative size-8 shrink-0">
              <span className="grid size-8 place-items-center overflow-hidden rounded-full bg-primary text-[11px] font-bold text-primary-foreground ring-1 ring-border">
                {user.avatarUrl ? (
                  <img src={user.avatarUrl} alt={name} referrerPolicy="no-referrer" className="size-full object-cover" />
                ) : (
                  initials || 'U'
                )}
              </span>
              <span className="absolute -bottom-0.5 -right-0.5 size-2 rounded-full bg-emerald-500 ring-2 ring-popover" />
            </div>
            <div className="flex min-w-0 flex-1 flex-col">
              <div className="flex items-center justify-between gap-1">
                <span className="truncate text-[13px] font-semibold text-foreground leading-tight">{name}</span>
                <span className="shrink-0 rounded bg-primary/10 px-1.5 py-0.5 text-[9px] font-mono font-medium text-primary">
                  {user.id ? `#${user.id.slice(0, 4).toUpperCase()}` : 'FREE'}
                </span>
              </div>
              <span className="truncate text-[11px] text-muted-foreground leading-tight mt-0.5">{user.email}</span>
            </div>
          </div>

          <DropdownMenuGroup className="flex flex-col gap-0.5">
            <div className="my-1 rounded-lg border border-border/60 bg-muted/30 px-2.5 py-2.5" role="group" aria-label="Credit còn lại">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">Lượt AI tìm việc</span>
                <span className="font-mono text-xs font-semibold tabular-nums text-foreground">
                  {user.matchCredits}/{user.matchCreditsMax}
                </span>
              </div>
              <div
                className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted"
                role="progressbar"
                aria-label="Lượt AI tìm việc còn lại"
                aria-valuemin={0}
                aria-valuemax={user.matchCreditsMax}
                aria-valuenow={Math.min(user.matchCredits, user.matchCreditsMax)}
              >
                <div className={cn('h-full rounded-full', matchProgressCls)} style={{ width: `${matchPct}%` }} />
              </div>
              <div className="mt-2 flex items-center justify-between border-t border-border/60 pt-2">
                <span className="text-xs text-muted-foreground">Vé việc</span>
                <span className="font-mono text-xs font-semibold tabular-nums text-foreground">{user.followupCredits}</span>
              </div>
            </div>

            {/* ADR-127: mobile KHÔNG mở modal — điều hướng sang route /settings; desktop mở modal 2 cột. */}
            {mobile ? (
              <DropdownMenuItem asChild>
                <a
                  href="/settings"
                  className="group flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium text-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
                >
                  <div className="grid size-7 shrink-0 place-items-center rounded-md bg-muted/60 text-muted-foreground transition-colors group-hover:bg-primary/10 group-hover:text-primary">
                    <SettingsIcon className="size-3.5" />
                  </div>
                  <span>Cài đặt</span>
                </a>
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem
                onSelect={() => openSettings(null)}
                className="group cursor-pointer gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium text-foreground transition-colors"
              >
                <div className="grid size-7 shrink-0 place-items-center rounded-md bg-muted/60 text-muted-foreground transition-colors group-hover:bg-primary/10 group-hover:text-primary">
                  <SettingsIcon className="size-3.5" />
                </div>
                <span className="flex-1">Cài đặt</span>
                <DropdownMenuShortcut className="font-mono text-[10px] text-muted-foreground/70 bg-muted/50 px-1.5 py-0.5 rounded border border-border/40">
                  {isMac ? '⌘,' : 'Ctrl+,'}
                </DropdownMenuShortcut>
              </DropdownMenuItem>
            )}

            {/* ADR-184: mobile điều hướng trang /mcp; desktop mở popup ở mục
                "Kết nối AI" — trang page không tồn tại trên desktop nữa. */}
            {mobile ? (
              <DropdownMenuItem asChild>
                <a
                  href="/mcp"
                  className="group flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium text-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
                >
                  <div className="grid size-7 shrink-0 place-items-center rounded-md bg-muted/60 text-muted-foreground transition-colors group-hover:bg-primary/10 group-hover:text-primary">
                    <PlugIcon className="size-3.5" />
                  </div>
                  <span className="flex-1">Kết nối MCP</span>
                  <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[9px] font-mono font-semibold text-primary">
                    AI
                  </span>
                </a>
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem
                onSelect={() => openSettings('integrations')}
                className="group cursor-pointer gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium text-foreground transition-colors"
              >
                <div className="grid size-7 shrink-0 place-items-center rounded-md bg-muted/60 text-muted-foreground transition-colors group-hover:bg-primary/10 group-hover:text-primary">
                  <PlugIcon className="size-3.5" />
                </div>
                <span className="flex-1">Kết nối MCP</span>
                <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[9px] font-mono font-semibold text-primary">
                  AI
                </span>
              </DropdownMenuItem>
            )}
          </DropdownMenuGroup>

          <DropdownMenuSeparator className="-mx-1 my-1 bg-border/60" />

          <DropdownMenuItem
            variant="destructive"
            onSelect={() => setLogoutOpen(true)}
            className="group cursor-pointer gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium text-destructive transition-colors hover:bg-destructive/10 hover:text-destructive"
          >
            <div className="grid size-7 shrink-0 place-items-center rounded-md bg-destructive/10 text-destructive transition-colors group-hover:bg-destructive/20">
              <LogOutIcon className="size-3.5" />
            </div>
            <span>Đăng xuất</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <SettingsDialog
        key={popupSection ?? 'root'}
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        initialSection={popupSection ?? undefined}
        user={user}
      />
      <LogoutConfirmDialog open={logoutOpen} onOpenChange={setLogoutOpen} />
    </>
  );
}
