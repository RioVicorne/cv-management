import { useEffect, useState } from 'react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { SunIcon, MoonIcon, MonitorIcon, CheckIcon } from 'lucide-react';

type ThemeMode = 'light' | 'dark' | 'system';
type SidebarMode = 'expanded' | 'collapsed';

// Droplist Giao diện trong /settings (2026-10-24): theme 3 chế độ (Sáng/Tối/Theo
// hệ thống — 'system' = xóa key localStorage, khớp head script pre-paint của
// Base.astro) + trạng thái mặc định của sidebar (khóa localStorage 'sidebar',
// áp dụng luôn cho phiên hiện tại).
function applyTheme(mode: ThemeMode) {
  const root = document.documentElement;
  const dark =
    mode === 'dark' ||
    (mode === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  root.classList.toggle('dark', dark);
  if (mode === 'system') {
    try { localStorage.removeItem('theme'); } catch {}
  } else {
    try { localStorage.setItem('theme', mode); } catch {}
  }
}

function applySidebar(mode: SidebarMode) {
  const root = document.documentElement;
  if (mode === 'collapsed') root.setAttribute('data-sidebar', 'collapsed');
  else root.removeAttribute('data-sidebar');
  const btn = document.getElementById('sidebar-toggle');
  if (btn) btn.setAttribute('aria-expanded', mode === 'collapsed' ? 'false' : 'true');
  try { localStorage.setItem('sidebar', mode); } catch {}
}

function Row({
  icon,
  label,
  desc,
  children,
}: {
  icon: React.ReactNode;
  label: string;
  desc: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-14 flex-col gap-2 border-b border-border/70 py-3 last:border-b-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-start gap-3">
        <span className="mt-0.5 text-muted-foreground/70">{icon}</span>
        <div className="min-w-0">
          <p className="text-[14px] font-semibold tracking-[-.01em] text-foreground">{label}</p>
          <p className="text-[13px] text-muted-foreground">{desc}</p>
        </div>
      </div>
      <div className="shrink-0 pl-9 sm:pl-0">{children}</div>
    </div>
  );
}

export default function AppearanceSettings() {
  const [theme, setTheme] = useState<ThemeMode>('light');
  const [sidebar, setSidebar] = useState<SidebarMode>('expanded');

  useEffect(() => {
    let stored: string | null = null;
    try { stored = localStorage.getItem('theme'); } catch {}
    setTheme(stored === 'dark' || stored === 'light' ? stored : 'system');
    try { setSidebar(localStorage.getItem('sidebar') === 'collapsed' ? 'collapsed' : 'expanded'); } catch {}
  }, []);

  return (
    <div className="flex flex-col">
      <Row
        icon={<SunIcon className="size-4" aria-hidden="true" />}
        label="Chủ đề màu"
        desc="Sáng, tối hoặc theo hệ điều hành."
      >
        <Select value={theme} onValueChange={(v) => { setTheme(v as ThemeMode); applyTheme(v as ThemeMode); }}>
          <SelectTrigger className="h-9 w-full min-w-40 gap-2 rounded-lg border-border/70 bg-background sm:w-44" aria-label="Chọn chủ đề màu">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="rounded-lg">
            <SelectItem value="light"><span className="flex items-center gap-2"><SunIcon className="size-3.5" /> Sáng</span></SelectItem>
            <SelectItem value="dark"><span className="flex items-center gap-2"><MoonIcon className="size-3.5" /> Tối</span></SelectItem>
            <SelectItem value="system"><span className="flex items-center gap-2"><MonitorIcon className="size-3.5" /> Theo hệ thống</span></SelectItem>
          </SelectContent>
        </Select>
      </Row>

      <Row
        icon={<PanelIcon />}
        label="Thanh bên mặc định"
        desc="Trạng thái sidebar khi mở trang (Ctrl+B để đổi nhanh)."
      >
        <Select value={sidebar} onValueChange={(v) => { setSidebar(v as SidebarMode); applySidebar(v as SidebarMode); }}>
          <SelectTrigger className="h-9 w-full min-w-40 gap-2 rounded-lg border-border/70 bg-background sm:w-44" aria-label="Chọn trạng thái thanh bên">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="rounded-lg">
            <SelectItem value="expanded"><span className="flex items-center gap-2"><CheckIcon className="size-3.5" /> Mở rộng</span></SelectItem>
            <SelectItem value="collapsed"><span className="flex items-center gap-2"><CheckIcon className="size-3.5" /> Thu gọn</span></SelectItem>
          </SelectContent>
        </Select>
      </Row>
    </div>
  );
}

function PanelIcon() {
  // Icon nhỏ tùy trạng thái sidebar hiện tại (đơn giản: dùng icon panel trái)
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4" aria-hidden="true">
      <rect width="18" height="18" x="3" y="3" rx="2" />
      <path d="M9 3v18" />
    </svg>
  );
}
