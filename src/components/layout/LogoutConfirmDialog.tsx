import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { LogOutIcon, ShieldCheckIcon } from 'lucide-react';

interface LogoutConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Endpoint nhận POST khi xác nhận — /api/auth/logout (user) hoặc /api/admin/logout (ADR-046 cookie admin) */
  action?: string;
}

// Popup xác nhận đăng xuất (AlertDialog) thay cho window.confirm — yêu cầu chủ project 2026-10-23.
// Dùng chung cho NavUser (desktop), MobileNav (mobile) và AdminLogoutRow (console quản trị).
// Thiết kế theo cùng ngôn ngữ dialog "Tìm việc mới" (ADR-281/292): hero minh họa
// nhiều màu + eyebrow chip + dòng meta an toàn; focus mở dialog đã do ADR-289 lo.
export default function LogoutConfirmDialog({ open, onOpenChange, action = '/api/auth/logout' }: LogoutConfirmDialogProps) {
  const handleConfirm = () => {
    const form = document.createElement('form');
    form.method = 'POST';
    form.action = action;
    document.body.appendChild(form);
    form.submit();
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="gap-0 overflow-hidden rounded-2xl p-0 shadow-xl">
        {/* Hero minh họa: phiên (chấm xanh) bước ra khỏi khung, nền gradient + blob màu */}
        <div className="relative overflow-hidden bg-gradient-to-br from-rose-50 via-amber-50 to-indigo-50 px-5 pt-5 sm:px-6">
          <span className="pointer-events-none absolute -left-8 -top-10 size-28 rounded-full bg-destructive/10 blur-2xl" aria-hidden="true" />
          <span className="pointer-events-none absolute -top-6 right-10 size-20 rounded-full bg-amber-200/50 blur-xl" aria-hidden="true" />
          <span className="pointer-events-none absolute -bottom-10 right-24 size-24 rounded-full bg-primary/10 blur-xl" aria-hidden="true" />
          <svg viewBox="0 0 520 150" className="relative mx-auto block h-32 w-full sm:h-36" fill="none" aria-hidden="true">
            <defs>
              <pattern id="lc-dots" width="12" height="12" patternUnits="userSpaceOnUse">
                <circle cx="1.5" cy="1.5" r="1.1" className="fill-primary/25" />
              </pattern>
              <clipPath id="lc-avatar">
                <circle cx="388" cy="64" r="21" />
              </clipPath>
            </defs>

            {/* Trang trí rải: lưới chấm, dấu cộng, vòng, tam giác */}
            <rect x="430" y="14" width="58" height="38" rx="6" fill="url(#lc-dots)" />
            <path d="M312 22v10M307 27h10" className="stroke-sky-400/60" strokeWidth="1.5" strokeLinecap="round" />
            <circle cx="34" cy="128" r="7" className="stroke-amber-400/70" strokeWidth="1.5" />
            <path d="M500 108l7.5 13h-15Z" className="fill-rose-400/50" />
            <circle cx="28" cy="72" r="2" className="fill-emerald-400/60" />
            <circle cx="262" cy="30" r="2" className="fill-amber-400/70" />

            {/* Khung "phiên" bên trong cửa (trái): thẻ phiên + chấm online */}
            <rect x="80" y="22" width="132" height="106" rx="10" className="stroke-foreground/20" strokeWidth="2.5" />
            <rect x="96" y="40" width="94" height="50" rx="10" className="fill-card stroke-border" />
            <circle cx="115" cy="65" r="9.5" className="fill-primary/10 stroke-primary/30" />
            <circle cx="115" cy="62.5" r="3.2" className="fill-primary/60" />
            <path d="M109.5 72c1-2.6 3-3.8 5.5-3.8s4.5 1.2 5.5 3.8v2.8h-11Z" className="fill-primary/60" />
            <rect x="132" y="56.5" width="44" height="5" rx="2.5" className="fill-foreground/20" />
            <rect x="132" y="66.5" width="28" height="4" rx="2" className="fill-foreground/10" />
            <g className="motion-safe:animate-[match-pulse_2.2s_ease-in-out_infinite]" style={{ transformOrigin: '178px 48px' }}>
              <circle cx="178" cy="48" r="3.5" className="fill-emerald-500" />
            </g>

            {/* Cánh cửa mở (bản lề trên, hé ra) */}
            <g style={{ transform: 'rotate(-10deg)', transformOrigin: '76px 22px' }}>
              <rect x="50" y="22" width="30" height="106" rx="6" className="fill-card stroke-border" />
              <circle cx="74" cy="78" r="2.5" className="fill-foreground/30" />
            </g>

            {/* Mũi tên đứt chạy ra (nét đứt "chạy" như ADR-281) */}
            <path d="M224 75h88" className="stroke-foreground/30 motion-safe:animate-[match-dash_1.1s_linear_infinite]" strokeWidth="2.5" strokeDasharray="4 6" strokeLinecap="round" />
            <path d="m306 67 12 8-12 8" className="stroke-foreground/30" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />

            {/* Avatar bước ra ngoài (phải), nổi nhẹ */}
            <g className="motion-safe:animate-[match-float_3.4s_ease-in-out_infinite]">
              <circle cx="388" cy="64" r="30" className="stroke-primary/15" />
              <circle cx="388" cy="64" r="21" className="fill-primary" />
              <g clipPath="url(#lc-avatar)">
                <circle cx="388" cy="58.5" r="6.5" className="fill-white/90" />
                <path d="M374.5 76c2.5-6.5 7-9 13.5-9s11 2.5 13.5 9v5h-27Z" className="fill-white/90" />
              </g>
            </g>
            <path d="M426 40c.9 4.7 2.1 5.9 6.8 6.8-4.7.9-5.9 2.1-6.8 6.8-.9-4.7-2.1-5.9-6.8-6.8 4.7-.9 5.9-2.1 6.8-6.8Z" className="fill-amber-400 motion-safe:animate-[match-pulse_2.4s_ease-in-out_infinite]" style={{ transformOrigin: '426px 47px' }} />
          </svg>
        </div>

        <div className="px-5 pt-4 sm:px-6">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-destructive/10 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-destructive">
            <LogOutIcon className="size-3" aria-hidden="true" />
            Phiên đăng nhập
          </span>
          <AlertDialogTitle className="mt-2.5 text-lg leading-tight font-bold tracking-tight">Đăng xuất khỏi Việc Nhanh AI?</AlertDialogTitle>
          <AlertDialogDescription className="mt-1.5 text-[13px] leading-relaxed text-foreground/75">
            Phiên đăng nhập hiện tại sẽ kết thúc trên thiết bị này.
          </AlertDialogDescription>
        </div>

        <p className="mx-5 mt-3 flex items-start gap-2.5 rounded-xl border border-border/70 bg-muted/30 px-3.5 py-3 text-xs leading-relaxed text-muted-foreground sm:mx-6">
          <ShieldCheckIcon className="mt-px size-4 shrink-0 text-emerald-600" aria-hidden="true" />
          <span>
            Tài khoản, credit và mọi dữ liệu được <strong className="font-semibold text-foreground">giữ nguyên</strong> — bạn có thể đăng nhập lại bất
            cứ lúc nào.
          </span>
        </p>

        <AlertDialogFooter className="mt-4 gap-2 border-t border-border px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
          <AlertDialogCancel className="h-10 w-full sm:w-auto">Hủy</AlertDialogCancel>
          <AlertDialogAction
            onClick={(event) => {
              event.preventDefault();
              handleConfirm();
            }}
            className="h-10 w-full gap-2 border border-destructive/25 bg-destructive/10 text-destructive shadow-none hover:bg-destructive/20 sm:w-auto"
          >
            <LogOutIcon className="size-4" />
            Đăng xuất
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
