import { useEffect, useState } from 'react';
import { ArrowRightIcon, LockKeyholeIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

// Khách bấm link private → hỏi chọn cách đăng nhập trước khi tiếp tục.
// href gốc vẫn giữ trên <a> nên mở tab mới / JS tắt vẫn qua middleware.
const PAGE_LABELS: ReadonlyArray<readonly [string, string]> = [
  ['/dashboard', 'Dashboard'],
  ['/profiles', 'CV của tôi'],
  ['/cv/', 'bản in CV'],
  ['/profile', 'thông tin cá nhân'],
  ['/onboarding', 'hồ sơ'],
];

function labelFor(href: string): string {
  const path = href.split('?')[0];
  return PAGE_LABELS.find(([prefix]) => path.startsWith(prefix))?.[1] ?? 'trang này';
}

export default function AuthPromptDialog() {
  const [href, setHref] = useState<string | null>(null);
  const open = href !== null;

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = (event.target as Element | null)?.closest?.<HTMLAnchorElement>('a[data-requires-auth]');
      if (!anchor || anchor.target === '_blank') return;
      event.preventDefault();
      setHref(anchor.getAttribute('href') ?? '/');
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, []);

  const label = labelFor(href ?? '/');

  return (
    <Dialog open={open} onOpenChange={(next) => !next && setHref(null)}>
      <DialogContent
        showCloseButton={false}
        className="gap-0 overflow-hidden rounded-2xl border-border/60 p-0 shadow-2xl shadow-black/10 sm:max-w-[25rem]"
      >
        <div className="flex flex-col px-6 pb-5 pt-6 sm:px-7 sm:pb-6 sm:pt-7">
          <div className="mb-6 flex items-start justify-between gap-4">
            <div className="flex size-12 items-center justify-center rounded-2xl bg-foreground text-background shadow-sm">
              <LockKeyholeIcon className="size-5" strokeWidth={1.8} aria-hidden="true" />
            </div>
            <span className="rounded-full border border-border/70 bg-muted/35 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
              Thành viên
            </span>
          </div>

          <DialogHeader className="gap-2 text-left">
            <DialogTitle className="max-w-[19rem] text-[1.35rem] font-semibold leading-tight tracking-[-0.025em]">
              Đăng nhập để mở {label}
            </DialogTitle>
            <DialogDescription className="max-w-[21rem] text-pretty text-sm leading-6 text-muted-foreground">
              Khu vực này dành cho thành viên đã đăng nhập. Chọn phương thức phù hợp để tiếp tục.
            </DialogDescription>
          </DialogHeader>

          <div className="mt-5 rounded-xl border border-border/60 bg-muted/25 px-3.5 py-3 text-xs leading-5 text-muted-foreground">
            <span className="border-l-2 border-foreground/20 pl-3">
              Bạn đang truy cập <span className="font-semibold text-foreground">{label}</span>
            </span>
          </div>

          <DialogFooter className="mt-6 w-full flex-col gap-2 sm:flex-col sm:justify-center">
            <Button
              href={`/login?redirect=${encodeURIComponent(href ?? '/')}`}
              size="lg"
              className="h-11 w-full gap-2 rounded-xl text-sm font-semibold shadow-sm transition-transform active:scale-[0.99]"
            >
              <LockKeyholeIcon className="size-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
              Đăng nhập
              <ArrowRightIcon className="ml-auto size-4" strokeWidth={1.8} aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="h-9 w-full rounded-xl text-sm text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
              onClick={() => setHref(null)}
            >
              Để sau
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
