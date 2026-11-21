// Nút hoàn tiền đơn đã paid (ADR-299) cho /admin/payments: AlertDialog xác nhận
// + lý do BẮT BUỘC (owner rule: điều chỉnh admin phải ghi rõ lý do) + tuỳ chọn
// "trừ tối đa phần credit còn lại" cho nghiệp vụ ngoại lệ (user đã dùng hết
// credit) → POST /api/admin/orders/:id/refund (guard cookie cvm_admin +
// same-origin + audit backend) → reload để SSR làm mới. Pattern theo
// ConfirmOrderButton.tsx.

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
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Undo2Icon } from 'lucide-react';

interface RefundOrderButtonProps {
  orderId: string;
  code: string;
  credits: number;
}

export default function RefundOrderButton({ orderId, code, credits }: RefundOrderButtonProps) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  const [force, setForce] = useState(false);

  const refund = async () => {
    if (busy) return;
    if (reason.trim().length < 3) {
      toast.error('Nhập lý do hoàn tiền (tối thiểu 3 ký tự) — ghi vào nhật ký quản trị.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/refund`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ reason: reason.trim(), force }),
      });
      const body = (await res.json().catch(() => ({}))) as { deducted?: number; requested?: number; deductFailed?: boolean; message?: string };
      if (!res.ok) {
        toast.error(body.message ?? `Không thực hiện được (HTTP ${res.status}).`);
        return;
      }
      if (body.deductFailed) {
        toast.error(`Đơn ${code} đã chuyển refunded nhưng TRỪ CREDIT THẤT BẠI — xử lý lại thủ công.`);
      } else {
        toast.success(`Đã hoàn đơn ${code} — trừ ${body.deducted ?? 0}/${body.requested ?? credits} credit.`);
      }
      setTimeout(() => window.location.reload(), 650);
    } catch {
      toast.error('Lỗi mạng — không kết nối được máy chủ.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button variant="outline" size="sm" className="h-8 gap-1.5 px-2.5 text-[12px] text-red-700 hover:text-red-800" onClick={() => setOpen(true)}>
        <Undo2Icon className="size-3.5" />
        Hoàn tiền
      </Button>

      <AlertDialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <AlertDialogContent className="max-w-md gap-5 rounded-2xl p-6 shadow-xl">
          <AlertDialogHeader className="items-center gap-3 text-center">
            <AlertDialogTitle className="text-lg tracking-tight">Hoàn tiền đơn {code}?</AlertDialogTitle>
            <AlertDialogDescription className="max-w-[42ch] text-sm leading-relaxed">
              Đơn chuyển sang <span className="font-medium text-foreground">đã hoàn tiền</span> và trừ lại
              <span className="font-medium text-foreground"> −{credits} credit</span> của người mua. Chỉ hoàn khi đã
              chuyển tiền thật về cho người mua — thao tác ghi nhật ký quản trị.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="grid gap-2 text-left">
            <label className="text-xs font-medium text-muted-foreground" htmlFor={`refund-reason-${orderId}`}>
              Lý do hoàn tiền (bắt buộc)
            </label>
            <Input
              id={`refund-reason-${orderId}`}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="VD: người mua yêu cầu hoàn theo chính sách 7 ngày"
              maxLength={280}
              disabled={busy}
              autoFocus
            />
            <label className="mt-1 flex items-center gap-2 text-xs text-muted-foreground" htmlFor={`refund-force-${orderId}`}>
              <Checkbox
                id={`refund-force-${orderId}`}
                checked={force}
                onCheckedChange={(v) => setForce(v === true)}
                disabled={busy}
              />
              Trừ tối đa phần credit còn lại (người mua đã dùng bớt — nghiệp vụ ngoại lệ)
            </label>
          </div>
          <AlertDialogFooter className="grid grid-cols-2 gap-3 sm:grid-cols-2 sm:justify-stretch">
            <AlertDialogCancel className="w-full" disabled={busy}>
              Đóng
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void refund();
              }}
              disabled={busy}
              className="w-full gap-2 bg-red-600 text-white hover:bg-red-700"
            >
              <Undo2Icon className="size-4" />
              {busy ? 'Đang hoàn…' : 'Hoàn tiền'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
