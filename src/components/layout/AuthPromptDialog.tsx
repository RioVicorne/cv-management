import { useEffect, useState } from 'react';
import { LockIcon } from 'lucide-react';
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
      const anchor = (event.target as Element | null)?.closest?.('a[data-requires-auth]');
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
      <DialogContent showCloseButton={false} className="gap-0 p-0 sm:max-w-[22rem]">
        <div className="flex flex-col items-center px-6 pt-7 pb-6 text-center">
          <div className="mb-4 flex size-11 items-center justify-center rounded-xl border border-border/70 bg-muted/40">
            <LockIcon className="size-4 text-foreground/70" aria-hidden="true" />
          </div>

          <DialogHeader className="items-center gap-2 sm:text-center">
            <DialogTitle className="text-base font-semibold tracking-tight">
              Cần đăng nhập để tiếp tục
            </DialogTitle>
            <DialogDescription className="max-w-[18rem] text-pretty text-[13px] leading-relaxed text-muted-foreground">
              Trang <span className="font-medium text-foreground">{label}</span> chỉ dành cho thành viên đã
              đăng nhập. Chọn Google, GitHub hoặc email để tiếp tục.
            </DialogDescription>
          </DialogHeader>

          <DialogFooter className="mt-6 w-full flex-col gap-2 sm:flex-col sm:justify-center">
            <Button
              href={`/login?redirect=${encodeURIComponent(href ?? '/')}`}
              size="lg"
              className="h-10 w-full gap-2 text-sm font-semibold"
            >
              <LockIcon className="size-4 shrink-0" aria-hidden="true" />
              Chọn cách đăng nhập
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="h-9 w-full text-sm text-muted-foreground hover:text-foreground"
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
