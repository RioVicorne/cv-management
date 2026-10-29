import { useEffect, useState } from 'react';
import { startRegistration } from '@simplewebauthn/browser';
import { KeyRoundIcon, LaptopIcon, PlusIcon, Trash2Icon } from 'lucide-react';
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
import { toast } from 'sonner';

// Quản lý passkey ở trang Bảo mật /security (ADR-059, tách khỏi /wallet theo
// ADR-062, restyle theo template Stitch ADR-063): thêm passkey (WebAuthn
// ceremony qua @simplewebauthn/browser) + liệt kê + xóa. Danh sách khởi tạo từ
// server (props), cập nhật lại bằng reload sau khi thêm/xóa để ngày tạo/lần
// dùng cuối luôn do server tính. ADR-115: prop onChange (modal Cài đặt) — có thì
// gọi để refetch danh sách tại chỗ thay vì reload (giữ ngữ cảnh modal).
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
      const verifyRes = await fetch('/api/auth/passkey/register/verify', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: label || null, response: attestation }),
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
      const res = await fetch(`/api/auth/passkey/${encodeURIComponent(id)}`, { method: 'DELETE' });
      const result = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) throw new Error(result.message ?? 'Không xóa được passkey.');
      toast.success('Đã xóa passkey.');
      if (onChange) onChange();
      else window.location.reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Không xóa được passkey.');
    } finally {
      setBusy(false);
    }
  };

  if (!supported) {
    return (
      <p className="rounded-lg border border-dashed border-border p-3 text-[13px] leading-5 text-muted-foreground">
        Trình duyệt này không hỗ trợ passkey. Hãy dùng Chrome, Safari, Edge hoặc Firefox phiên bản mới.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {passkeys.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-4 text-[13px] leading-5 text-muted-foreground">
          Chưa có passkey — thêm để đăng nhập bằng vân tay / khuôn mặt / ảnh khóa.
        </p>
      ) : (
        <ul className="flex flex-col gap-2.5">
          {passkeys.map((passkey) => (
            <li
              key={passkey.id}
              className="flex flex-col justify-between gap-2.5 rounded-lg border border-border bg-muted/50 p-3 transition-colors hover:bg-muted md:flex-row md:items-center"
            >
              <div className="flex min-w-0 items-start gap-2.5">
                <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-card text-foreground shadow-sm">
                  <LaptopIcon className="size-5" aria-hidden="true" />
                </span>
                <div className="flex min-w-0 flex-col">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold">{passkey.name ?? 'Passkey'}</span>
                    {passkey.lastUsedAt ? (
                      <span className="folio-stamp stamp-success px-1.5 py-px">Đang hoạt động</span>
                    ) : (
                      <span className="folio-stamp stamp-neutral px-1.5 py-px">Chưa dùng</span>
                    )}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                    <span>Tạo ngày: {passkey.createdAt}</span>
                    <span aria-hidden="true">•</span>
                    <span className={passkey.lastUsedAt ? 'font-medium text-emerald-700 dark:text-emerald-400' : undefined}>
                      {passkey.lastUsedAt ? `Đăng nhập: ${passkey.lastUsedAt}` : 'Chưa dùng lần nào'}
                    </span>
                  </div>
                  <span className="mt-0.5 truncate text-[11px] text-muted-foreground/60">
                    CRED_ID: {passkey.id.slice(0, 16)}…
                  </span>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2 self-end md:self-center">
                <button
                  type="button"
                  onClick={() => setPendingDelete(passkey)}
                  disabled={busy}
                  className="rounded-lg bg-destructive/10 px-2.5 py-1.5 text-[11px] font-semibold text-destructive transition-opacity hover:opacity-80 disabled:opacity-50"
                >
                  Xóa khóa
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-col gap-2 border-t border-border pt-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center">
          <input
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            placeholder="Tên thiết bị (không bắt buộc) — vd: MacBook"
            maxLength={60}
            aria-label="Tên passkey"
            className="h-10 w-full rounded-lg border border-border bg-muted/50 px-3 text-sm text-foreground outline-none transition-all placeholder:text-muted-foreground/70 focus:bg-card focus:ring-2 focus:ring-foreground sm:max-w-64"
          />
          <button
            type="button"
            onClick={addPasskey}
            disabled={busy}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-[13px] font-bold text-primary-foreground shadow-sm transition-colors hover:bg-primary/90 disabled:opacity-60 sm:w-auto"
          >
            {busy ? (
              <span className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true" />
            ) : (
              <PlusIcon className="size-4" aria-hidden="true" />
            )}
            {busy ? 'Đang khởi tạo…' : '+ Thêm Passkey mới'}
          </button>
        </div>
        <span className="hidden items-center gap-1 text-[11px] text-muted-foreground lg:flex">
          <KeyRoundIcon className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          Chống phishing theo chuẩn FIDO2
        </span>
      </div>

      <p className="flex items-center gap-1.5 px-1 text-[11px] text-muted-foreground">
        <LaptopIcon className="size-3.5 shrink-0" aria-hidden="true" />
        Passkey gắn từng tên miền — không dùng chéo môi trường.
      </p>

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
