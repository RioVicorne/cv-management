import { useMemo, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import AppearanceSettings from '@/components/settings/AppearanceSettings';
import { cn, displayName } from '@/lib/utils';
import {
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
} from 'lucide-react';

type Icon = React.ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' }>;
type SectionId = 'account' | 'appearance' | 'security' | 'integrations';

interface SettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  user: {
    id?: string;
    name?: string | null;
    email: string;
    avatarUrl?: string | null;
  };
}

// Popup Cài đặt (ADR-071): modal 2 cột lớn mở từ menu user (sidebar/drawer)
// theo pattern mẫu chủ project — nav danh mục trái (tìm kiếm + nhóm) và panel
// phải tái dùng nội dung thật của trang /settings; mục cần trang riêng vẫn là
// lối tắt (đóng popup rồi điều hướng). Trang /settings giữ làm deep-link.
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
  appearance: { title: 'Giao diện', desc: 'Chủ đề màu và trạng thái thanh bên.' },
  security: { title: 'Bảo mật', desc: 'Passkey, mật khẩu và phiên đăng nhập.' },
  integrations: { title: 'Kết nối AI', desc: 'Kết nối AI agent với dữ liệu của bạn.' },
};

const SECURITY_ROWS = [
  { href: '/security?tab=passkey', label: 'Passkey', desc: 'Khóa đăng nhập sinh trắc học / thiết bị', icon: KeyRoundIcon },
  { href: '/security?tab=password', label: 'Mật khẩu', desc: 'Đổi mật khẩu đăng nhập email', icon: LockIcon },
  { href: '/security?tab=sessions', label: 'Phiên đăng nhập', desc: 'Xem và thu hồi các phiên đang hoạt động', icon: LaptopIcon },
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

export default function SettingsDialog({ open, onOpenChange, user }: SettingsDialogProps) {
  const [section, setSection] = useState<SectionId>('account');
  const [query, setQuery] = useState('');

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

  const close = () => onOpenChange(false);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="grid h-[min(680px,88vh)] w-[min(1292px,94vw)] max-w-none sm:max-w-none grid-rows-[auto_1fr] gap-0 overflow-hidden rounded-xl p-0 md:grid-cols-[240px_1fr] md:grid-rows-1"
      >
        <DialogTitle className="sr-only">Cài đặt</DialogTitle>
        <DialogDescription className="sr-only">
          Cài đặt tài khoản, giao diện, bảo mật và kết nối AI.
        </DialogDescription>

        <aside className="flex flex-col gap-2 border-b border-border bg-muted/30 md:border-b-0 md:border-r md:p-3">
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
            className="flex gap-1 overflow-x-auto p-2 md:flex-col md:overflow-visible md:p-0"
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
                      onClick={() => setSection(item.id)}
                      aria-current={active ? 'true' : undefined}
                      className={cn(
                        'flex shrink-0 cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-[13px] font-medium whitespace-nowrap transition-colors',
                        active
                          ? 'bg-primary text-primary-foreground'
                          : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                      )}
                    >
                      <Icon className="size-4 shrink-0" aria-hidden="true" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>
        </aside>

        <section className="min-h-0 overflow-y-auto">
          <header className="px-5 pt-5 pb-3 md:px-7 md:pt-6">
            <h2 className="text-xl font-semibold tracking-[-0.01em]">{SECTIONS[section].title}</h2>
            <p className="pt-1 text-[13px] text-muted-foreground">{SECTIONS[section].desc}</p>
          </header>
          <div className="px-5 pb-6 md:px-7">
            {section === 'account' && (
              <div className="flex flex-col gap-5">
                <div className="flex items-center gap-4">
                  <span className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-full bg-primary font-mono text-lg font-bold text-primary-foreground ring-1 ring-border">
                    {user.avatarUrl ? (
                      <img
                        src={user.avatarUrl}
                        alt={name}
                        referrerPolicy="no-referrer"
                        className="size-full object-cover"
                      />
                    ) : (
                      initials || 'U'
                    )}
                  </span>
                  <div className="flex min-w-0 flex-col leading-tight">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-[17px] font-semibold tracking-[-0.01em]">{name}</p>
                      <span className="folio-stamp stamp-success">Đã xác thực</span>
                    </div>
                    <p className="truncate pt-0.5 font-mono text-[12px] text-muted-foreground">
                      {user.email}
                    </p>
                  </div>
                </div>
                <div className="flex flex-col">
                  <RowLink
                    href="/wallet"
                    onClose={close}
                    icon={WalletIcon}
                    label="Hồ sơ & ví giấy tờ"
                    desc="Sửa tên, liên hệ, kỹ năng, kinh nghiệm…"
                  />
                  {user.id && (
                    <div className="flex min-h-14 items-center justify-between gap-3 border-b border-border/70 py-3 last:border-b-0">
                      <span className="flex items-start gap-3">
                        <SettingsIcon
                          className="mt-0.5 size-4 text-muted-foreground/70"
                          aria-hidden="true"
                        />
                        <span className="flex flex-col">
                          <span className="text-[14px] font-semibold tracking-[-0.01em]">
                            Mã tài khoản
                          </span>
                          <span className="font-mono text-[12px] text-muted-foreground">
                            {user.id.slice(0, 8).toUpperCase()}…
                          </span>
                        </span>
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {section === 'appearance' && <AppearanceSettings />}

            {section === 'security' && (
              <div className="flex flex-col">
                {SECURITY_ROWS.map((row) => (
                  <RowLink key={row.href} onClose={close} {...row} />
                ))}
              </div>
            )}

            {section === 'integrations' && (
              <div className="flex flex-col">
                <RowLink
                  href="/mcp"
                  onClose={close}
                  icon={PlugZapIcon}
                  label="Máy chủ MCP"
                  desc="Token kết nối AI agent với dữ liệu của bạn (chỉ đọc)"
                />
              </div>
            )}
          </div>
        </section>
      </DialogContent>
    </Dialog>
  );
}
