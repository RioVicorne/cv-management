// Xoá tài khoản tự phục vụ (ADR-206 — finding ĐỎ #2 audit vn-law-check 10/11).
// Render ở 2 nơi: /settings mobile (island client:load) và SettingsDialog
// desktop (con của island đã hydrate). Row style khớp AccountPanel (ADR-129).

import { useState } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Loader2Icon, Trash2Icon } from 'lucide-react';

export default function DeleteAccountSection() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleDelete = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/account', {
        method: 'DELETE',
        headers: { accept: 'application/json' },
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        setError(body?.message ?? 'Không xoá được tài khoản — thử lại sau ít phút.');
        return;
      }
      // Account + session đã chết; về landing, middleware không còn nhận diện mình.
      window.location.href = '/';
    } catch {
      setError('Lỗi mạng — kiểm tra kết nối rồi thử lại.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-5 rounded-xl border border-destructive/25 p-4">
      <button
        type="button"
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
        className="flex min-h-11 w-full items-center justify-between gap-3 text-left"
      >
        <span className="flex items-start gap-3">
          <Trash2Icon className="mt-0.5 size-4 text-destructive/70" aria-hidden="true" />
          <span className="flex flex-col">
            <span className="text-[14px] font-semibold tracking-[-0.01em] text-destructive">Xoá tài khoản</span>
            <span className="text-[13px] text-muted-foreground">
              Vĩnh viễn xoá tài khoản, hồ sơ, CV và toàn bộ dữ liệu của bạn
            </span>
          </span>
        </span>
      </button>

      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent className="max-w-md gap-6 rounded-2xl p-6 shadow-xl">
          <AlertDialogHeader className="items-center gap-3 text-center">
            <AlertDialogTitle className="text-lg tracking-tight">Xoá vĩnh viễn tài khoản?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="max-w-[42ch] text-sm leading-relaxed">
                Toàn bộ dữ liệu bị xoá <strong className="font-semibold text-foreground">không thể khôi phục</strong>:
                hồ sơ &amp; ví, tệp CV, lịch sử đối chiếu việc làm, lộ trình học, phỏng vấn, tài khoản đăng nhập và
                mọi phiên đang mở.
                <br />
                Nếu bạn đã mua gói việc: đơn mua chỉ còn mã đơn + số tiền làm chứng từ kế toán — không kèm bất kỳ
                dữ liệu cá nhân nào.
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          {error ? (
            <p className="rounded-lg bg-destructive/10 px-3 py-2 text-center text-[13px] text-destructive">{error}</p>
          ) : null}
          <AlertDialogFooter className="grid grid-cols-2 gap-3 sm:grid-cols-2 sm:justify-stretch">
            <AlertDialogCancel className="w-full" disabled={busy}>
              Huỷ
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault(); // giữ dialog mở đến khi fetch xong
                void handleDelete();
              }}
              disabled={busy}
              className="w-full gap-2 bg-destructive text-white shadow-none hover:bg-destructive/90"
            >
              {busy ? <Loader2Icon className="size-4 animate-spin" aria-hidden="true" /> : null}
              Xoá vĩnh viễn
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
