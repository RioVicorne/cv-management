import { useEffect, useState } from 'react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { CheckIcon } from 'lucide-react';

type SidebarMode = 'expanded' | 'collapsed';

// Droplist Giao diện trong /settings: trạng thái mặc định của sidebar (khóa
// localStorage 'sidebar', áp dụng luôn cho phiên hiện tại). ADR-223: app chỉ
// có light — lựa chọn màu giao diện đã gỡ.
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
  const [sidebar, setSidebar] = useState<SidebarMode>('expanded');

  useEffect(() => {
    try { setSidebar(localStorage.getItem('sidebar') === 'collapsed' ? 'collapsed' : 'expanded'); } catch {}
  }, []);

  return (
    <div className="flex flex-col">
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
