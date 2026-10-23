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
      <AlertDialogContent className="max-w-sm">
        <AlertDialogHeader>
          <AlertDialogTitle>Bạn có chắc chắn muốn đăng xuất?</AlertDialogTitle>
          <AlertDialogDescription>
            Phiên đăng nhập hiện tại sẽ kết thúc. Bạn có thể đăng nhập lại bất cứ lúc nào.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="w-full sm:w-auto">Hủy</AlertDialogCancel>
          <AlertDialogAction
            onClick={(event) => {
              event.preventDefault();
              handleConfirm();
            }}
            className="w-full gap-2 bg-destructive text-white hover:bg-destructive/90 sm:w-auto"
          >
            <LogOutIcon className="size-4" />
            Đăng xuất
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
