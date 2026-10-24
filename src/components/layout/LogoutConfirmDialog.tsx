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
import { LogOutIcon } from 'lucide-react';

interface LogoutConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Endpoint nhận POST khi xác nhận — /api/auth/logout (user) hoặc /api/admin/logout (ADR-046 cookie admin) */
  action?: string;
}

// Popup xác nhận đăng xuất (AlertDialog) thay cho window.confirm — yêu cầu chủ project 2026-10-23.
// Dùng chung cho NavUser (desktop), MobileNav (mobile) và AdminLogoutRow (console quản trị).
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
      <AlertDialogContent className="max-w-md gap-6 rounded-2xl p-6 shadow-xl">
        <AlertDialogHeader className="items-center gap-3 text-center">
          <AlertDialogTitle className="text-lg tracking-tight">Bạn có chắc chắn muốn đăng xuất?</AlertDialogTitle>
          <AlertDialogDescription className="max-w-[38ch] text-sm leading-relaxed">
            Phiên đăng nhập hiện tại sẽ kết thúc. Bạn có thể đăng nhập lại bất cứ lúc nào.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="grid grid-cols-2 gap-3 sm:grid-cols-2 sm:justify-stretch">
          <AlertDialogCancel className="w-full">Hủy</AlertDialogCancel>
          <AlertDialogAction
            onClick={(event) => {
              event.preventDefault();
              handleConfirm();
            }}
            className="w-full gap-2 border border-destructive/25 bg-destructive/10 text-destructive shadow-none hover:bg-destructive/20"
          >
            <LogOutIcon className="size-4" />
            Đăng xuất
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
