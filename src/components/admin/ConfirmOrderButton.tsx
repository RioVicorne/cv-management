// Nút duyệt tay đơn thanh toán (ADR-198) cho /admin/payments: AlertDialog xác
// nhận → POST /api/admin/orders/:id/confirm (guard cookie cvm_admin + same-origin
// + audit backend) → reload để SSR làm mới. Pattern theo UserActions.tsx.

import { useState } from 'react';
import { toast } from 'sonner';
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
import { Button } from '@/components/ui/button';
import { CheckIcon } from 'lucide-react';

interface ConfirmOrderButtonProps {
  orderId: string;
  code: string;
  credits: number;
}

export default function ConfirmOrderButton({ orderId, code, credits }: ConfirmOrderButtonProps) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/confirm`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      });
      const body = (await res.json().catch(() => ({}))) as { credited?: boolean; message?: string };
      if (!res.ok) {
        toast.error(body.message ?? `Không thực hiện được (HTTP ${res.status}).`);
        return;
      }
      toast.success(body.credited ? `Đã duyệt đơn ${code} — +${credits} việc.` : 'Đơn đã được xử lý trước đó.');
      setTimeout(() => window.location.reload(), 650);
    } catch {
      toast.error('Lỗi mạng — không kết nối được máy chủ.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button variant="outline" size="sm" className="h-8 gap-1.5 px-2.5 text-[12px]" onClick={() => setOpen(true)}>
        <CheckIcon className="size-3.5" />
        Duyệt tay
      </Button>

      <AlertDialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <AlertDialogContent className="max-w-md gap-5 rounded-2xl p-6 shadow-xl">
          <AlertDialogHeader className="items-center gap-3 text-center">
            <AlertDialogTitle className="text-lg tracking-tight">Duyệt đơn {code}?</AlertDialogTitle>
            <AlertDialogDescription className="max-w-[42ch] text-sm leading-relaxed">
              Đơn chuyển sang <span className="font-medium text-foreground">đã thanh toán</span> và cộng
              <span className="font-medium text-foreground"> +{credits} việc</span> vào tài khoản người mua. Chỉ duyệt khi
              đã xác nhận tiền về đủ — thao tác ghi nhật ký quản trị.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="grid grid-cols-2 gap-3 sm:grid-cols-2 sm:justify-stretch">
            <AlertDialogCancel className="w-full" disabled={busy}>
              Hủy
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void confirm();
              }}
              disabled={busy}
              className="w-full gap-2"
            >
              <CheckIcon className="size-4" />
              {busy ? 'Đang duyệt…' : 'Duyệt đơn'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
