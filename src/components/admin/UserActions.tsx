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
import { KeyRoundIcon, LockIcon, LockOpenIcon } from 'lucide-react';

// Thao tác quản trị lên 1 tài khoản (ADR-153): khóa/mở khóa + thu hồi toàn bộ
// phiên. Mọi thao tác đều qua API backend (guard cookie cvm_admin + same-origin
// + audit log) — island này KHÔNG tự đổi state; sau khi API trả ok thì reload
// trang để số liệu SSR làm mới.

interface UserActionsProps {
  userId: string;
  accountLabel: string;
  status: 'active' | 'locked';
  sessionCount: number;
}

type DialogKind = 'lock' | 'unlock' | 'revoke' | null;

async function callAdminAction(path: string, reason: string): Promise<{ ok: boolean; message: string }> {
  try {
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ reason }),
    });
    const body = (await res.json().catch(() => ({}))) as { message?: string; error?: string; revoked?: number; changed?: boolean };
    if (!res.ok) {
      return { ok: false, message: body.message ?? `Không thực hiện được (HTTP ${res.status}).` };
    }
    if (body.changed === false) {
      return { ok: true, message: 'Tài khoản đã ở trạng thái này — không có thay đổi.' };
    }
    return { ok: true, message: 'Thao tác thành công.' };
  } catch {
    return { ok: false, message: 'Lỗi mạng — không kết nối được máy chủ.' };
  }
}

export default function UserActions({ userId, accountLabel, status, sessionCount }: UserActionsProps) {
  const [dialog, setDialog] = useState<DialogKind>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const base = `/api/admin/users/${userId}`;

  const confirmAction = async () => {
    if (!dialog || busy) return;
    setBusy(true);
    const path = dialog === 'lock' ? `${base}/lock` : dialog === 'unlock' ? `${base}/unlock` : `${base}/revoke-sessions`;
    const result = await callAdminAction(path, reason.trim());
    setBusy(false);
    if (result.ok) {
      toast.success(result.message);
      setDialog(null);
      setReason('');
      setTimeout(() => window.location.reload(), 650);
    } else {
      toast.error(result.message);
    }
  };

  const revokeDisabled = sessionCount <= 0;

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {status === 'locked' ? (
          <Button variant="default" size="sm" className="gap-1.5" onClick={() => setDialog('unlock')}>
            <LockOpenIcon className="size-3.5" />
            Mở khóa tài khoản
          </Button>
        ) : (
          <Button variant="outline" size="sm" className="gap-1.5 border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => setDialog('lock')}>
            <LockIcon className="size-3.5" />
            Khóa tài khoản
          </Button>
        )}
        <Button
          variant="outline"
          size="sm"
          className="gap-1.5"
          disabled={revokeDisabled}
          title={revokeDisabled ? 'Không có phiên đăng nhập nào còn hiệu lực' : undefined}
          onClick={() => setDialog('revoke')}
        >
          <KeyRoundIcon className="size-3.5" />
          Thu hồi phiên{sessionCount > 0 ? ` (${sessionCount})` : ''}
        </Button>
        {revokeDisabled && <span className="text-[11px] text-muted-foreground">Không có phiên nào còn hiệu lực.</span>}
      </div>

      <AlertDialog open={dialog !== null} onOpenChange={(open) => !busy && setDialog(open ? dialog : null)}>
        <AlertDialogContent className="max-w-md gap-5 rounded-2xl p-6 shadow-xl">
          {dialog === 'lock' && (
            <>
              <AlertDialogHeader className="items-center gap-3 text-center">
                <AlertDialogTitle className="text-lg tracking-tight">Khóa tài khoản này?</AlertDialogTitle>
                <AlertDialogDescription className="max-w-[42ch] text-sm leading-relaxed">
                  <span className="font-mono">{accountLabel}</span> sẽ bị đăng xuất khỏi mọi thiết bị ngay lập tức,
                  không thể đăng nhập lại (Google, GitHub, email, passkey) và token MCP ngừng hoạt động cho tới khi được mở khóa.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <label className="flex flex-col gap-1.5 text-left">
                <span className="text-[13px] font-medium text-foreground">Lý do (tùy chọn — lưu vào nhật ký quản trị)</span>
                <input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  maxLength={280}
                  placeholder="Ví dụ: vi phạm điều khoản, yêu cầu xóa dữ liệu…"
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-[13px] text-foreground outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25"
                />
              </label>
              <AlertDialogFooter className="grid grid-cols-2 gap-3 sm:grid-cols-2 sm:justify-stretch">
                <AlertDialogCancel className="w-full" disabled={busy}>Hủy</AlertDialogCancel>
                <AlertDialogAction
                  onClick={(e) => { e.preventDefault(); void confirmAction(); }}
                  disabled={busy}
                  className="w-full gap-2 border border-destructive/25 bg-destructive/10 text-destructive shadow-none hover:bg-destructive/20"
                >
                  <LockIcon className="size-4" />
                  {busy ? 'Đang khóa…' : 'Khóa tài khoản'}
                </AlertDialogAction>
              </AlertDialogFooter>
            </>
          )}

          {dialog === 'unlock' && (
            <>
              <AlertDialogHeader className="items-center gap-3 text-center">
                <AlertDialogTitle className="text-lg tracking-tight">Mở khóa tài khoản này?</AlertDialogTitle>
                <AlertDialogDescription className="max-w-[42ch] text-sm leading-relaxed">
                  <span className="font-mono">{accountLabel}</span> sẽ đăng nhập lại được bình thường bằng mọi phương thức.
                  Thao tác này được ghi vào nhật ký quản trị.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <label className="flex flex-col gap-1.5 text-left">
                <span className="text-[13px] font-medium text-foreground">Lý do (tùy chọn — lưu vào nhật ký quản trị)</span>
                <input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  maxLength={280}
                  placeholder="Ví dụ: đã xác minh lại với chủ tài khoản…"
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-[13px] text-foreground outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25"
                />
              </label>
              <AlertDialogFooter className="grid grid-cols-2 gap-3 sm:grid-cols-2 sm:justify-stretch">
                <AlertDialogCancel className="w-full" disabled={busy}>Hủy</AlertDialogCancel>
                <AlertDialogAction onClick={(e) => { e.preventDefault(); void confirmAction(); }} disabled={busy} className="w-full gap-2">
                  <LockOpenIcon className="size-4" />
                  {busy ? 'Đang mở…' : 'Mở khóa'}
                </AlertDialogAction>
              </AlertDialogFooter>
            </>
          )}

          {dialog === 'revoke' && (
            <>
              <AlertDialogHeader className="items-center gap-3 text-center">
                <AlertDialogTitle className="text-lg tracking-tight">Thu hồi toàn bộ phiên đăng nhập?</AlertDialogTitle>
                <AlertDialogDescription className="max-w-[42ch] text-sm leading-relaxed">
                  <span className="font-mono">{accountLabel}</span> sẽ bị đăng xuất khỏi mọi thiết bị
                  ({sessionCount} phiên còn hiệu lực). Tài khoản không bị khóa — user đăng nhập lại được ngay.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter className="grid grid-cols-2 gap-3 sm:grid-cols-2 sm:justify-stretch">
                <AlertDialogCancel className="w-full" disabled={busy}>Hủy</AlertDialogCancel>
                <AlertDialogAction
                  onClick={(e) => { e.preventDefault(); void confirmAction(); }}
                  disabled={busy}
                  className="w-full gap-2 border border-destructive/25 bg-destructive/10 text-destructive shadow-none hover:bg-destructive/20"
                >
                  <KeyRoundIcon className="size-4" />
                  {busy ? 'Đang thu hồi…' : 'Thu hồi phiên'}
                </AlertDialogAction>
              </AlertDialogFooter>
            </>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
