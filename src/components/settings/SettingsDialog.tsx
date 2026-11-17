import { Component, Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import type { SecurityOverview } from '@/components/security/types';
import { cn, displayName } from '@/lib/utils';

// ADR-184: mục "Kết nối AI" render đủ UI MCP ngay trong popup (thay RowLink
// sang trang /mcp — desktop đã redirect /mcp về popup). Lazy import để 3 island
// này KHÔNG vào bundle khởi đầu của dialog (dialog client:load trên mọi trang).
//
// ADR-185 (bắt từ bug thật): lazy chunk fail (504 "Outdated Optimize Dep" của
// Vite dev khi thêm dynamic import mới lúc server đang chạy, hoặc 404 chunk sau
// deploy mới trong khi user đang mở app) từng làm SỤP TOÀN BỘ island — popup
// mở xong tự biến mất (~1s sau click). Error boundary chặn lỗi render; "Thử
// lại" load lại tài liệu với ?popup=integrations (deep-link ADR-185) để popup
// tự mở lại đúng mục — vì browser module-map ghi vĩnh viễn module fetch fail
// theo URL, tạo lazy mới/chạy lại import() trong cùng tài liệu đều vô hiệu
// (verify playwright: retry sinh 0 network request), chỉ có reload mới sạch.
class ChunkErrorBoundary extends Component<
  { children: ReactNode; onRetry: () => void },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (this.state.failed) {
      return (
        <p className="px-1 text-[13px] text-muted-foreground">
          Không tải được khu vực này.{' '}
          <button
            type="button"
            onClick={this.props.onRetry}
            className="font-medium text-foreground underline underline-offset-2"
          >
            Thử lại
          </button>
        </p>
      );
    }
    return this.props.children;
  }
}

const ConnectPanel = lazy(() => import('@/components/mcp/ConnectPanel'));
const CustomEndpoint = lazy(() => import('@/components/mcp/CustomEndpoint'));
const TokenManager = lazy(() => import('@/components/mcp/TokenManager'));

// PERF-01 (audit run-4): 6 panel Tài khoản/Giao diện/Bảo mật cũng lazy như bộ 3
// MCP ở trên — dialog được client:load trên mọi trang app qua chuỗi
// Base.astro → SidebarUserMenu → SettingsDialog, trước đây 6 panel tĩnh này kéo
// ~112 KB gz vào sàn JS của mọi trang dù user không bao giờ mở popup.
// Chỉ tải khi user mở đúng mục; ChunkErrorBoundary + reload deep-link ?popup=
// theo mục đang mở (cùng cơ chế ADR-185).
const AccountPanel = lazy(() => import('@/components/settings/AccountPanel'));
const DeleteAccountSection = lazy(() => import('@/components/settings/DeleteAccountSection'));
const AppearanceSettings = lazy(() => import('@/components/settings/AppearanceSettings'));
const PasskeyPanel = lazy(() => import('@/components/security/PasskeyPanel'));
const PasswordPanel = lazy(() => import('@/components/security/PasswordPanel'));
const SessionsPanel = lazy(() => import('@/components/security/SessionsPanel'));

// Chunk fail → reload tài liệu với deep-link ?popup=<mục đang mở> để popup tự
// mở lại đúng chỗ (module-map của browser đã đầu độc URL chunk — xem ADR-185).
const reloadWithPopup = (sectionId: SectionId) => () => {
  const url = new URL(window.location.href);
  url.searchParams.set('popup', sectionId);
  window.location.replace(url.pathname + url.search + url.hash);
};

interface McpOverview {
  enabled: boolean;
  endpoint?: string;
  envNote?: string;
  envNoteUrl?: string;
  oauthClientNames?: string[];
  userId?: string;
}
type IntegrationTab = 'connect' | 'custom' | 'tokens';
const INTEGRATION_TABS: { id: IntegrationTab; label: string }[] = [
  { id: 'connect', label: 'Kết nối nhanh' },
  { id: 'custom', label: 'Custom endpoint' },
  { id: 'tokens', label: 'Access tokens' },
];
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  KeyRoundIcon,
  LaptopIcon,
  LockIcon,
  PaletteIcon,
  PlugZapIcon,
  SearchIcon,
  SettingsIcon,
  ShieldCheckIcon,
  UserIcon,
  WalletIcon,
  XIcon,
} from 'lucide-react';

type Icon = React.ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' }>;
export type SectionId = 'account' | 'appearance' | 'security' | 'integrations';
// ADR-115: điều hướng cấp 2 trong mục Bảo mật — mọi thao tác giữ ngữ cảnh modal.
type SecurityView = 'list' | 'passkey' | 'password' | 'sessions';

interface SettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Mục mở sẵn khi popup vừa mở (deep-link ?popup=<section> từ SidebarUserMenu) */
  initialSection?: SectionId;
  user: {
    id?: string;
    name?: string | null;
    email: string;
    avatarUrl?: string | null;
  };
}

// Popup Cài đặt (ADR-071): modal 2 cột lớn mở từ menu user (sidebar/drawer).
// ADR-115: mục Bảo mật có điều hướng cấp 2 (danh sách → Passkey/Mật khẩu/Phiên
// + nút quay lại) ngay trong panel phải, tải dữ liệu on-demand từ
// GET /api/security — không còn đóng popup rồi sang trang /security.
// ADR-117: MOBILE (< md) = trải nghiệm full-screen (app-bar Cài đặt + nút
// đóng, nav chip, safe-area, nút quay lại trong app-bar) — KHÔNG còn cửa sổ
// modal nhỏ + backdrop giữa màn hình; desktop (md+) giữ nguyên modal 2 cột.
// /settings và /security giữ làm deep-link.
const NAV_GROUPS: { label: string; items: { id: SectionId; label: string; icon: Icon }[] }[] = [
  {
    label: 'Tài khoản',
    items: [
      { id: 'account', label: 'Tài khoản', icon: UserIcon },
      { id: 'appearance', label: 'Giao diện', icon: PaletteIcon },
    ],
  },
  {
    label: 'Bảo mật & tích hợp',
    items: [
      { id: 'security', label: 'Bảo mật', icon: ShieldCheckIcon },
      { id: 'integrations', label: 'Kết nối AI', icon: PlugZapIcon },
    ],
  },
];

const SECTIONS: Record<SectionId, { title: string; desc: string }> = {
  account: { title: 'Tài khoản', desc: 'Thông tin đăng nhập và danh tính của bạn.' },
  appearance: { title: 'Giao diện', desc: 'Trạng thái thanh bên.' },
  security: { title: 'Bảo mật', desc: 'Passkey, mật khẩu và phiên đăng nhập.' },
  integrations: { title: 'Kết nối AI', desc: 'Kết nối AI agent với dữ liệu của bạn.' },
};

const SECURITY_ITEMS: { view: Exclude<SecurityView, 'list'>; label: string; desc: string; icon: Icon }[] = [
  { view: 'passkey', label: 'Passkey', desc: 'Khóa đăng nhập sinh trắc học / thiết bị', icon: KeyRoundIcon },
  { view: 'password', label: 'Mật khẩu', desc: 'Đổi mật khẩu đăng nhập email', icon: LockIcon },
  { view: 'sessions', label: 'Phiên đăng nhập', desc: 'Xem và thu hồi các phiên đang hoạt động', icon: LaptopIcon },
];

function RowLink({
  href,
  onClose,
  icon: Icon,
  label,
  desc,
}: {
  href: string;
  onClose: () => void;
  icon: Icon;
  label: string;
  desc: string;
}) {
  return (
    <a
      href={href}
      onClick={onClose}
      className="flex min-h-14 items-center justify-between gap-3 border-b border-border/70 py-3 transition-colors last:border-b-0 hover:text-foreground"
    >
      <span className="flex items-start gap-3">
        <Icon className="mt-0.5 size-4 text-muted-foreground/70" aria-hidden="true" />
        <span className="flex flex-col">
          <span className="text-[14px] font-semibold tracking-[-0.01em]">{label}</span>
          <span className="text-[13px] text-muted-foreground">{desc}</span>
        </span>
      </span>
      <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground/50" aria-hidden="true" />
    </a>
  );
}

// Hàng danh sách Bảo mật dạng nút (điều hướng cấp 2 trong modal — không link ra trang).
function RowButton({
  onClick,
  icon: Icon,
  label,
  desc,
  buttonRef,
}: {
  onClick: () => void;
  icon: Icon;
  label: string;
  desc: string;
  buttonRef?: (el: HTMLButtonElement | null) => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      ref={buttonRef}
      className="flex min-h-14 w-full cursor-pointer items-center justify-between gap-3 border-b border-border/70 py-3 text-left transition-colors last:border-b-0 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <span className="flex items-start gap-3">
        <Icon className="mt-0.5 size-4 text-muted-foreground/70" aria-hidden="true" />
        <span className="flex flex-col">
          <span className="text-[14px] font-semibold tracking-[-0.01em]">{label}</span>
          <span className="text-[13px] text-muted-foreground">{desc}</span>
        </span>
      </span>
      <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground/50" aria-hidden="true" />
    </button>
  );
}

export default function SettingsDialog({ open, onOpenChange, initialSection, user }: SettingsDialogProps) {
  const [section, setSection] = useState<SectionId>(initialSection ?? 'account');
  const [query, setQuery] = useState('');
  const [securityView, setSecurityView] = useState<SecurityView>('list');
  const [secData, setSecData] = useState<SecurityOverview | null>(null);
  const [secLoading, setSecLoading] = useState(false);
  const [secError, setSecError] = useState(false);

  const backRef = useRef<HTMLButtonElement | null>(null);
  const backRefMobile = useRef<HTMLButtonElement | null>(null);
  const rowRefs = useRef<Partial<Record<SecurityView, HTMLButtonElement | null>>>({});

  const loadSecurity = useCallback(async () => {
    setSecLoading(true);
    setSecError(false);
    try {
      const res = await fetch('/api/security', { headers: { accept: 'application/json' } });
      if (!res.ok) throw new Error(String(res.status));
      setSecData((await res.json()) as SecurityOverview);
    } catch {
      setSecError(true);
    } finally {
      setSecLoading(false);
    }
  }, []);

  // Dữ liệu Bảo mật lấy on-demand lần đầu vào mục (không query D1 trên mọi trang).
  useEffect(() => {
    if (open && section === 'security' && !secData && !secLoading && !secError) void loadSecurity();
  }, [open, section, secData, secLoading, secError, loadSecurity]);

  // ADR-184: dữ liệu "Kết nối AI" (GET /api/mcp/overview) cũng on-demand —
  // cùng pattern với loadSecurity. TokenManager tự fetch token riêng khi mount.
  const [integData, setIntegData] = useState<McpOverview | null>(null);
  const [integLoading, setIntegLoading] = useState(false);
  const [integError, setIntegError] = useState(false);
  const [integTab, setIntegTab] = useState<IntegrationTab>('connect');

  // Chunk fail → module-map của browser đầu độc URL vĩnh viễn trong tài liệu
  // hiện tại — chỉ reload tài liệu mới import lại được. Reload kèm deep-link
 // ?popup=integrations để SidebarUserMenu tự mở lại popup đúng mục này.
  const retryIntegrationsChunk = () => {
    const url = new URL(window.location.href);
    url.searchParams.set('popup', 'integrations');
    window.location.replace(url.pathname + url.search + url.hash);
  };

  const loadIntegrations = useCallback(async () => {
    setIntegLoading(true);
    setIntegError(false);
    try {
      const res = await fetch('/api/mcp/overview', { headers: { accept: 'application/json' } });
      if (!res.ok) throw new Error(String(res.status));
      setIntegData((await res.json()) as McpOverview);
    } catch {
      setIntegError(true);
    } finally {
      setIntegLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open && section === 'integrations' && !integData && !integLoading && !integError) void loadIntegrations();
  }, [open, section, integData, integLoading, integError, loadIntegrations]);

  // Focus nút quay lại khi vào màn chi tiết (điều hướng bàn phím) — mobile quay
  // lại bằng nút trong app-bar, desktop bằng nút đầu nội dung.
  useEffect(() => {
    if (!open || section !== 'security' || securityView === 'list') return;
    const desktop = window.matchMedia('(min-width: 768px)').matches;
    (desktop ? backRef.current : backRefMobile.current)?.focus();
  }, [open, section, securityView]);

  const handleOpenChange = (next: boolean) => {
    onOpenChange(next);
    if (!next) setSecurityView('list');
  };

  const selectSection = (id: SectionId) => {
    setSection(id);
    setSecurityView('list');
  };

  const backToSecurityList = (from: SecurityView) => {
    setSecurityView('list');
    requestAnimationFrame(() => rowRefs.current[from]?.focus());
  };

  const handleClose = () => handleOpenChange(false);

  const name = displayName(user.name, user.email);
  const initials = name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0].toUpperCase())
    .join('');

  const q = query.trim().toLowerCase();
  const groups = useMemo(
    () =>
      NAV_GROUPS.map((g) => ({
        ...g,
        items: q ? g.items.filter((i) => i.label.toLowerCase().includes(q)) : g.items,
      })).filter((g) => g.items.length > 0),
    [q],
  );

  const inSecurityDetail = section === 'security' && securityView !== 'list';

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        showCloseButton={false}
        className={cn(
          'top-0 left-0 grid h-dvh w-full max-w-none translate-x-0 translate-y-0',
          'grid-rows-[auto_auto_minmax(0,1fr)] gap-0 overflow-hidden rounded-none border-0 p-0 sm:max-w-none',
          'md:top-1/2 md:left-1/2 md:h-[min(680px,88vh)] md:w-[min(1292px,94vw)] md:max-w-none',
          'md:-translate-x-1/2 md:-translate-y-1/2 md:grid-cols-[240px_1fr] md:grid-rows-1',
          'md:rounded-xl md:border md:border-border',
        )}
      >
        {/* App-bar mobile (ADR-117): full-screen, tiêu đề + quay lại đúng cấp + đóng */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border bg-card px-2 md:hidden">
          <div className="flex min-w-0 items-center gap-1">
            {inSecurityDetail && (
              <button
                ref={backRefMobile}
                type="button"
                onClick={() => backToSecurityList(securityView)}
                className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-1 rounded-lg px-2.5 text-[14px] font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <ChevronLeftIcon className="size-5" aria-hidden="true" />
                Bảo mật
              </button>
            )}
            <DialogTitle className="truncate pl-2 text-[16px] font-semibold md:sr-only">Cài đặt</DialogTitle>
          </div>
          <DialogClose className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
            <XIcon className="size-5" aria-hidden="true" />
            <span className="sr-only">Đóng</span>
          </DialogClose>
        </header>

        {/* Đóng desktop — góc trên phải của modal như trước (ADR-071) */}
        <DialogClose className="absolute top-4 right-4 z-10 hidden cursor-pointer rounded-lg p-1.5 text-muted-foreground opacity-80 transition-all hover:bg-muted hover:text-foreground hover:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:grid">
          <XIcon className="size-4" aria-hidden="true" />
          <span className="sr-only">Đóng</span>
        </DialogClose>

        <DialogDescription className="sr-only">
          Cài đặt tài khoản, giao diện, bảo mật và kết nối AI.
        </DialogDescription>

        {/* ADR-126: mobile = tab-bar ngang STICKY (dễ nhận biết mục đang chọn khi
            cuộn), desktop = sidebar cột chuẩn settings; item có ô icon để quét nhanh */}
        <aside className="flex shrink-0 flex-col gap-2 border-b border-border bg-card md:border-b-0 md:border-r md:bg-muted/30 md:p-3">
          <div className="relative hidden md:block">
            <SearchIcon
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground/60"
              aria-hidden="true"
            />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm mục cài đặt…"
              className="h-9 w-full rounded-lg border border-border/70 bg-background pr-2.5 pl-8 text-[13px] outline-none placeholder:text-muted-foreground/60 focus-visible:border-input focus-visible:ring-2 focus-visible:ring-ring/40"
            />
          </div>
          <nav
            aria-label="Danh mục cài đặt"
            className="sticky top-0 z-10 flex gap-1 overflow-x-auto bg-card/95 p-2 backdrop-blur-md md:static md:flex-col md:overflow-visible md:bg-transparent md:p-0 md:backdrop-blur-none"
          >
            {groups.length === 0 && (
              <p className="hidden px-3 py-2 text-[13px] text-muted-foreground md:block">
                Không có mục nào.
              </p>
            )}
            {groups.map((group) => (
              <div key={group.label} className="flex flex-col gap-1 md:flex-col">
                <p className="hidden px-3 pt-2 pb-1 text-[11px] font-semibold tracking-wide text-muted-foreground/60 uppercase first:pt-0 md:block">
                  {q ? '' : group.label}
                </p>
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = item.id === section;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => selectSection(item.id)}
                      aria-current={active ? 'true' : undefined}
                      className={cn(
                        'flex shrink-0 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium whitespace-nowrap transition-colors md:px-3',
                        active
                          ? 'bg-primary text-primary-foreground shadow-sm'
                          : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                      )}
                    >
                      <span
                        className={cn(
                          'grid size-7 shrink-0 place-items-center rounded-md transition-colors',
                          active ? 'bg-primary-foreground/15 text-primary-foreground' : 'bg-muted text-muted-foreground',
                        )}
                        aria-hidden="true"
                      >
                        <Icon className="size-4" />
                      </span>
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>
        </aside>

        <section className="min-h-0 overflow-y-auto pb-[env(safe-area-inset-bottom)]">
          {/* Nút quay lại desktop (mobile dùng nút trong app-bar) */}
          {inSecurityDetail ? (
            <div className="hidden px-5 pt-4 md:block md:px-7 md:pt-5">
              <button
                ref={backRef}
                type="button"
                onClick={() => backToSecurityList(securityView)}
                className="-ml-2 inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1.5 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <ChevronLeftIcon className="size-4" aria-hidden="true" />
                Bảo mật
              </button>
            </div>
          ) : (
            <header className="px-5 pt-5 pb-3 md:px-7 md:pt-6">
              <h2 className="text-xl font-semibold tracking-[-0.01em]">{SECTIONS[section].title}</h2>
              <p className="pt-1 text-[13px] text-muted-foreground">{SECTIONS[section].desc}</p>
            </header>
          )}
          <div className="px-5 pb-6 md:px-7">
            <ChunkErrorBoundary onRetry={reloadWithPopup(section)}>
              <Suspense fallback={<p className="px-1 text-[13px] text-muted-foreground">Đang tải…</p>}>
                {section === 'account' && (
                  <AccountPanel
                    name={name}
                    email={user.email}
                    avatarUrl={user.avatarUrl}
                    initials={initials || 'U'}
                    userId={user.id ?? ''}
                    onNavigate={handleClose}
                  />
                )}

                {section === 'account' && <DeleteAccountSection />}

                {section === 'appearance' && <AppearanceSettings />}

                {section === 'security' && securityView === 'list' && (
                  <div className="flex max-w-[880px] flex-col">
                    {SECURITY_ITEMS.map((row) => (
                      <RowButton
                        key={row.view}
                        onClick={() => setSecurityView(row.view)}
                        icon={row.icon}
                        label={row.label}
                        desc={row.desc}
                        buttonRef={(el) => {
                          rowRefs.current[row.view] = el;
                        }}
                      />
                    ))}
                  </div>
                )}

                {inSecurityDetail && (
                  <div className="flex max-w-[880px] flex-col gap-4">
                    {secError && (
                      <p
                        role="alert"
                        className="flex flex-wrap items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs leading-5 text-destructive"
                      >
                        Không tải được dữ liệu bảo mật.
                        <button
                          type="button"
                          onClick={() => void loadSecurity()}
                          className="cursor-pointer font-semibold underline underline-offset-2"
                        >
                          Thử lại
                        </button>
                      </p>
                    )}
                    {!secData && secLoading && !secError && (
                      <p className="px-1 text-[13px] text-muted-foreground">Đang tải…</p>
                    )}
                    {secData && !secError && securityView === 'passkey' && (
                      <PasskeyPanel passkeys={secData.passkeys} onChange={loadSecurity} />
                    )}
                    {secData && !secError && securityView === 'password' && (
                      <PasswordPanel
                        hasPassword={secData.hasPassword}
                        oauthProviders={secData.oauthProviders}
                        onSuccess={loadSecurity}
                      />
                    )}
                    {secData && !secError && securityView === 'sessions' && (
                      <SessionsPanel
                        sessions={secData.sessions}
                        hasPassword={secData.hasPassword}
                        onManagePassword={() => setSecurityView('password')}
                      />
                    )}
                  </div>
                )}

                {section === 'integrations' && (
                  <div className="flex flex-col">
                    {integError && !integLoading && (
                      <p className="px-1 text-[13px] text-muted-foreground">
                        Không tải được cấu hình kết nối.{' '}
                        <button type="button" onClick={() => void loadIntegrations()} className="font-medium text-foreground underline underline-offset-2">
                          Thử lại
                        </button>
                      </p>
                    )}
                    {!integData && integLoading && !integError && (
                      <p className="px-1 text-[13px] text-muted-foreground">Đang tải…</p>
                    )}
                    {integData && !integData.enabled && (
                      <p className="px-1 text-[13px] text-muted-foreground">Máy chủ MCP chưa được bật trên môi trường này.</p>
                    )}
                    {integData?.enabled && (
                      <>
                        <div role="tablist" aria-label="Chọn khu vực Kết nối AI" className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
                          {INTEGRATION_TABS.map((t) => {
                            const active = t.id === integTab;
                            return (
                              <button
                                key={t.id}
                                type="button"
                                role="tab"
                                aria-selected={active ? 'true' : undefined}
                                onClick={() => setIntegTab(t.id)}
                                className={cn(
                                  'min-w-0 rounded-md px-1.5 py-2 text-center text-[12px] leading-tight font-medium transition-colors',
                                  active ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                                )}
                              >
                                {t.label}
                              </button>
                            );
                          })}
                        </div>
                        <div className="mt-4">
                          <ChunkErrorBoundary onRetry={retryIntegrationsChunk}>
                            <Suspense fallback={<p className="px-1 text-[13px] text-muted-foreground">Đang tải…</p>}>
                              {integTab === 'connect' && (
                                <ConnectPanel
                                  endpoint={integData.endpoint ?? ''}
                                  oauthClientNames={integData.oauthClientNames ?? []}
                                  userId={integData.userId ?? ''}
                                  envNote={integData.envNote ?? ''}
                                  envNoteUrl={integData.envNoteUrl ?? ''}
                                />
                              )}
                              {integTab === 'custom' && <CustomEndpoint endpoint={integData.endpoint ?? ''} />}
                              {integTab === 'tokens' && <TokenManager />}
                            </Suspense>
                          </ChunkErrorBoundary>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </Suspense>
            </ChunkErrorBoundary>
          </div>
        </section>
      </DialogContent>
    </Dialog>
  );
}
