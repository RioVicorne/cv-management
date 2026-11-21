// Quản lý passkey console tại /admin/security (ADR-306): thêm passkey (đặt tên
// tuỳ chọn → startRegistration → verify) + xóa (AlertDialog xác nhận). Danh sách
// truyền từ SSR; sau thêm/xóa reload để SSR làm mới. Pattern ConfirmOrderButton +
// wallet/PasskeyManager (bỏ step-up flows — console chỉ một người vận hành).

import { useState } from 'react';
import { startRegistration } from '@simplewebauthn/browser';
import { toast } from 'sonner';
import { KeyRoundIcon, PlusIcon, Trash2Icon } from 'lucide-react';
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
import { Input } from '@/components/ui/input';

export interface AdminPasskeyItem {
  id: string;
  name: string | null;
  createdAt: string;
  lastUsedAt: string | null;
}

function formatDate(iso: string | null): string {
  if (!iso) return '—';
  return iso.replace('T', ' ').replace(/\.\d+Z$/, ' UTC').slice(0, 16);
}

export default function AdminPasskeyManager({ passkeys }: { passkeys: AdminPasskeyItem[] }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<AdminPasskeyItem | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const add = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const optionsRes = await fetch('/api/admin/passkey/register/options', { method: 'POST' });
      if (!optionsRes.ok) {
        throw new Error(((await optionsRes.json().catch(() => ({}))) as { message?: string }).message ?? 'Không tạo được yêu cầu passkey.');
      }
      const options = (await optionsRes.json()) as Parameters<typeof startRegistration>[0]['optionsJSON'];
      const attestation = await startRegistration({ optionsJSON: options });
      const verifyRes = await fetch('/api/admin/passkey/register/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim() || null, response: attestation }),
      });
      const body = (await verifyRes.json().catch(() => ({}))) as { message?: string };
      if (!verifyRes.ok) throw new Error(body.message ?? 'Không lưu được passkey.');
      toast.success('Đã thêm passkey quản trị.');
      setTimeout(() => window.location.reload(), 650);
    } catch (caught) {
      if (caught instanceof Error && caught.name === 'NotAllowedError') {
        toast.info('Đã hủy thêm passkey.');
      } else {
        toast.error(caught instanceof Error ? caught.message : 'Không lưu được passkey.');
      }
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!deleting || deleteBusy) return;
    setDeleteBusy(true);
    try {
      const res = await fetch(`/api/admin/passkey/${encodeURIComponent(deleting.id)}`, { method: 'DELETE' });
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) {
        toast.error(body.message ?? `Không xóa được (HTTP ${res.status}).`);
        return;
      }
      toast.success(`Đã xóa passkey "${deleting.name ?? 'Không tên'}".`);
      setTimeout(() => window.location.reload(), 650);
    } catch {
      toast.error('Lỗi mạng — không kết nối được máy chủ.');
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-border bg-card p-5">
        <h2 className="text-sm font-semibold">Thêm passkey</h2>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          Vân tay / Face ID / PIN thiết bị hoặc khóa bảo mật — đăng nhập console không cần email OTP.
        </p>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Tên thiết bị (tuỳ chọn, vd: Laptop công ty)"
            maxLength={60}
            className="h-9 sm:max-w-72"
          />
          <Button onClick={add} disabled={busy} className="h-9 gap-1.5">
            <PlusIcon className="size-4" />
            {busy ? 'Đang chờ thiết bị…' : 'Thêm passkey'}
          </Button>
        </div>
      </div>

      <div className="rounded-lg border border-border bg-card">
        <div className="flex items-center gap-2 border-b border-border px-5 py-4">
          <KeyRoundIcon className="size-4 text-muted-foreground" />
          <h2 className="text-sm font-semibold">Passkey đã đăng ký ({passkeys.length})</h2>
        </div>
        {passkeys.length === 0 ? (
          <p className="px-5 py-6 text-xs leading-5 text-muted-foreground">
            Chưa có passkey nào — thêm một cái ở trên để đăng nhập nhanh hơn email OTP.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {passkeys.map((passkey) => (
              <li key={passkey.id} className="flex items-center justify-between gap-4 px-5 py-3.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{passkey.name ?? 'Không tên'}</p>
                  <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                    Thêm {formatDate(passkey.createdAt)} · Dùng cuối {formatDate(passkey.lastUsedAt)}
                  </p>
                </div>
                <Button variant="outline" size="sm" className="h-8 shrink-0 gap-1.5 px-2.5 text-[12px] text-destructive hover:text-destructive" onClick={() => setDeleting(passkey)}>
                  <Trash2Icon className="size-3.5" />
                  Xóa
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <AlertDialog open={!!deleting} onOpenChange={(o) => !deleteBusy && !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Xóa passkey quản trị?</AlertDialogTitle>
            <AlertDialogDescription>
              Passkey "{deleting?.name ?? 'Không tên'}" sẽ không đăng nhập được /admin nữa. Sau khi xóa vẫn vào được
              console bằng email OTP.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteBusy}>Giữ lại</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleteBusy}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={(e) => {
                e.preventDefault();
                remove();
              }}
            >
              {deleteBusy ? 'Đang xóa…' : 'Xóa passkey'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
