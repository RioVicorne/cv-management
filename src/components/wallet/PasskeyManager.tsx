import { useEffect, useState } from 'react';
import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { FingerprintIcon, KeyRoundIcon, PlusIcon, Trash2Icon, TriangleAlertIcon } from 'lucide-react';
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
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { toast } from 'sonner';

// Quản lý passkey (ADR-059, tách khỏi /wallet theo ADR-062): thêm passkey
// (WebAuthn ceremony qua @simplewebauthn/browser) + liệt kê + xóa. Danh sách
// khởi tạo từ server (props), cập nhật lại bằng reload sau khi thêm/xóa để ngày
// tạo/lần dùng cuối luôn do server tính. ADR-115: prop onChange (modal Cài đặt)
// — có thì gọi để refetch danh sách tại chỗ thay vì reload (giữ ngữ cảnh).
// ADR-117: restyle Modern Minimal SaaS — empty state + list item + nhóm thêm.
// Mobile (Hard constraint #12): empty state flush — hàng icon trái + text,
// không shell muted; sm+ giữ panel centered.
import type { PasskeyItem } from '@/components/security/types';

interface PasskeyManagerProps {
  passkeys: PasskeyItem[];
  onChange?: () => void;
}

export default function PasskeyManager({ passkeys, onChange }: PasskeyManagerProps) {
  // Optimistic mặc định TRUE để SSR render đúng giao diện (window chưa có lúc SSR);
  // effect chỉnh lại nếu trình duyệt thật sự không hỗ trợ WebAuthn.
  const [supported, setSupported] = useState(true);
  useEffect(() => {
    if (!window.PublicKeyCredential) setSupported(false);
  }, []);
  const [busy, setBusy] = useState(false);
  const [label, setLabel] = useState('');
  const [pendingDelete, setPendingDelete] = useState<PasskeyItem | null>(null);

  // F03 (ADR-211): đổi tập passkey (thêm khi ĐÃ có, xóa) phải step-up bằng passkey
  // hiện có — session bị cắp không thể tự thêm passkey của kẻ khác rồi dùng nó để
  // mint token MCP. Lần đăng ký ĐẦU TIÊN thì không cần (chưa có gì để xác thực).
  const stepUpWithExistingPasskey = async () => {
    const optionsRes = await fetch('/api/mcp/tokens/passkey-options');
    if (!optionsRes.ok) throw new Error('Không tạo được yêu cầu xác minh passkey.');
    const options = (await optionsRes.json()) as Parameters<typeof startAuthentication>[0]['optionsJSON'];
    return startAuthentication({ optionsJSON: options });
  };

  const addPasskey = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const optionsRes = await fetch('/api/auth/passkey/register/options', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
      });
      if (!optionsRes.ok) throw new Error(((await optionsRes.json().catch(() => ({}))) as { message?: string }).message ?? 'Không tạo được yêu cầu passkey.');
      const options = (await optionsRes.json()) as Parameters<typeof startRegistration>[0]['optionsJSON'];
      const attestation = await startRegistration({ optionsJSON: options });
      // Đã có passkey → kèm assertion step-up cho verify (challenge purpose 'stepup')
      const stepup = passkeys.length > 0 ? await stepUpWithExistingPasskey() : null;
      const verifyRes = await fetch('/api/auth/passkey/register/verify', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: label || null, response: attestation, stepup }),
      });
      const result = (await verifyRes.json().catch(() => ({}))) as { message?: string };
      if (!verifyRes.ok) throw new Error(result.message ?? 'Không lưu được passkey.');
      toast.success('Đã thêm passkey — từ giờ bạn có thể đăng nhập bằng vân tay/khuôn mặt/ảnh khóa.');
      setLabel('');
      if (onChange) onChange();
      else window.location.reload();
    } catch (error) {
      // NotAllowedError = người dùng hủy/timeout cửa sổ authenticator — không hiện lỗi đỏ
      if (error instanceof Error && error.name === 'NotAllowedError') {
        toast.info('Đã hủy thêm passkey.');
      } else {
        toast.error(error instanceof Error ? error.message : 'Không thêm được passkey. Trình duyệt có thể không hỗ trợ.');
      }
    } finally {
      setBusy(false);
    }
  };

  const removePasskey = async (id: string) => {
    if (busy) return;
    setBusy(true);
    try {
      // F03 (ADR-211): xóa passkey phải xác minh bằng một passkey còn lại
      const stepup = await stepUpWithExistingPasskey();
      const res = await fetch(`/api/auth/passkey/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ stepup }),
      });
      const result = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) throw new Error(result.message ?? 'Không xóa được passkey.');
      toast.success('Đã xóa passkey.');
      if (onChange) onChange();
      else window.location.reload();
    } catch (error) {
      if (error instanceof Error && error.name === 'NotAllowedError') {
        toast.info('Đã hủy xác minh passkey.');
      } else {
        toast.error(error instanceof Error ? error.message : 'Không xóa được passkey.');
      }
    } finally {
      setBusy(false);
    }
  };

  if (!supported) {
    return (
      <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3.5 text-[13px] leading-5 text-amber-800 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-300">
        <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        Trình duyệt này không hỗ trợ passkey. Hãy dùng Chrome, Safari, Edge hoặc Firefox phiên bản mới.
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {passkeys.length === 0 ? (
        /* Mobile flush (#12): bỏ shell muted + căn giữa dưới sm — hàng ngang
           icon trái + text; sm+ giữ panel centered ADR-117. */
        <Empty className="items-start gap-2 rounded-none bg-transparent p-0 text-left sm:items-center sm:rounded-xl sm:bg-muted/40 sm:px-4 sm:py-6 sm:text-center">
          <EmptyHeader className="w-full max-w-none flex-row items-center gap-3 sm:max-w-sm sm:flex-col sm:gap-1.5">
            <EmptyMedia className="mb-0 grid size-9 shrink-0 place-items-center rounded-full bg-primary/10 text-primary sm:mb-2">
              <FingerprintIcon className="size-4.5" aria-hidden="true" />
            </EmptyMedia>
            <div className="flex min-w-0 flex-col gap-1 sm:items-center">
              <EmptyTitle className="text-[15px] font-semibold">Chưa có Passkey</EmptyTitle>
              <EmptyDescription className="text-[13px]">
                Tạo Passkey để đăng nhập nhanh và bảo vệ tài khoản tốt hơn.
              </EmptyDescription>
            </div>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="flex flex-col gap-2">
          {passkeys.map((passkey) => (
            <li
              key={passkey.id}
              className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card px-3.5 py-3"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                  <KeyRoundIcon className="size-5" aria-hidden="true" />
                </span>
                <div className="flex min-w-0 flex-col gap-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-[14px] font-medium">{passkey.name ?? 'Passkey'}</span>
                    {passkey.lastUsedAt ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-300">
                        <span className="size-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400" aria-hidden="true" />
                        Đang hoạt động
                      </span>
                    ) : (
                      <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">Chưa dùng</span>
                    )}
                  </div>
                  <span className="truncate text-[12px] text-muted-foreground">
                    Tạo {passkey.createdAt}
                    {passkey.lastUsedAt ? ` · Đăng nhập ${passkey.lastUsedAt}` : ''} · ID {passkey.id.slice(0, 8)}
                  </span>
                </div>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`Xóa passkey ${passkey.name ?? ''}`.trim()}
                onClick={() => setPendingDelete(passkey)}
                disabled={busy}
                className="shrink-0 text-muted-foreground hover:text-destructive"
              >
                <Trash2Icon aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      )}

      {/* Nhóm thêm Passkey: input (không bắt buộc) + CTA — cùng hàng desktop, xếp dọc mobile.
          flex-1 chỉ ở sm+: trong flex-col mobile, flex-basis 0% của flex-1 đè h-10
          làm input co về ~20px (dính 2026-11-01, trang /security < 640px). */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <input
          value={label}
          onChange={(event) => setLabel(event.target.value)}
          placeholder="Tên thiết bị (không bắt buộc) — vd: MacBook"
          maxLength={60}
          aria-label="Tên passkey"
          className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none transition-all placeholder:text-muted-foreground/70 focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/30 sm:flex-1"
        />
        <Button
          type="button"
          onClick={addPasskey}
          disabled={busy}
          className="h-10 w-full sm:w-auto"
        >
          {busy ? (
            <span className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true" />
          ) : (
            <PlusIcon aria-hidden="true" />
          )}
          {busy ? 'Đang khởi tạo…' : 'Thêm Passkey'}
        </Button>
      </div>

      <AlertDialog open={!!pendingDelete} onOpenChange={(open) => !open && setPendingDelete(null)}>
        <AlertDialogContent className="max-w-sm">
          <AlertDialogHeader>
            <AlertDialogTitle>Xóa passkey "{pendingDelete?.name ?? 'Passkey'}"?</AlertDialogTitle>
            <AlertDialogDescription>
              Bạn sẽ không thể dùng passkey này để đăng nhập nữa. Các cách đăng nhập khác vẫn hoạt động bình thường.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="w-full sm:w-auto">Hủy</AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                const target = pendingDelete;
                setPendingDelete(null);
                if (target) void removePasskey(target.id);
              }}
              className="w-full gap-2 bg-destructive text-white hover:bg-destructive/90 sm:w-auto"
            >
              <Trash2Icon className="size-4" />
              Xóa passkey
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
