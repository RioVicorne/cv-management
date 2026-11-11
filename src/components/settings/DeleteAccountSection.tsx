// Xoá tài khoản tự phục vụ (ADR-206 — finding ĐỎ #2 audit vn-law-check 10/11;
// xác nhận bắt buộc theo ADR-219). Render ở 2 nơi: /settings mobile (island
// client:load) và SettingsDialog desktop. Row style khớp AccountPanel (ADR-129).

import { useState } from 'react';
import { startAuthentication } from '@simplewebauthn/browser';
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

type ProofMethod = 'passkey' | 'password';

export default function DeleteAccountSection() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // ADR-219: server trả 403 confirmation_required kèm method — client thu thập
  // bằng chứng (passkey ceremony hoặc mật khẩu) rồi gửi lại.
  const [proofMethod, setProofMethod] = useState<ProofMethod | null>(null);
  const [password, setPassword] = useState('');

  const doDelete = async (body: Record<string, unknown>) => {
    const res = await fetch('/api/account', {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    return res;
  };

  const handleDelete = async () => {
    setBusy(true);
    setError(null);
    try {
      // Đã biết method (lần gọi sau) → gắn bằng chứng luôn; lần đầu gọi trần
      let body: Record<string, unknown> = {};
      if (proofMethod === 'password') body = { password };
      else if (proofMethod === 'passkey') body = await passkeyProof();
      let res = await doDelete(body);

      // Lần đầu chưa kèm bằng chứng → server chỉ định method cần thu thập
      if (res.status === 403 && proofMethod === null) {
        const b = (await res.json().catch(() => null)) as { error?: string; method?: ProofMethod } | null;
        if (b?.error === 'confirmation_required' && b.method === 'passkey') {
          setProofMethod('passkey');
          res = await doDelete(await passkeyProof()); // ceremony ngay trong lần này
        } else if (b?.error === 'confirmation_required' && b.method === 'password') {
          setProofMethod('password');
          setError('Nhập mật khẩu hiện tại rồi bấm Xoá vĩnh viễn.');
          return;
        }
      }
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { message?: string } | null;
        setError(err?.message ?? 'Không xoá được tài khoản — thử lại sau ít phút.');
        return;
      }
      window.location.href = '/';
    } catch (err) {
      if (err instanceof Error && err.name === 'NotAllowedError') {
        setError('Đã huỷ xác minh passkey.');
      } else {
        setError('Lỗi mạng — kiểm tra kết nối rồi thử lại.');
      }
    } finally {
      setBusy(false);
    }
  };

  const passkeyProof = async () => {
    const optionsRes = await fetch('/api/mcp/tokens/passkey-options');
    if (!optionsRes.ok) throw new Error('Không tạo được yêu cầu xác minh passkey.');
    const options = (await optionsRes.json()) as Parameters<typeof startAuthentication>[0]['optionsJSON'];
    const stepup = await startAuthentication({ optionsJSON: options });
    return { stepup };
  };

  return (
    <div className="mt-5 rounded-xl border border-destructive/25 p-4">
      <button
        type="button"
        onClick={() => {
          setError(null);
          setProofMethod(null);
          setPassword('');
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
          {proofMethod === 'password' ? (
            <label className="flex flex-col gap-1.5 text-left">
              <span className="text-[13px] font-medium">Mật khẩu hiện tại</span>
              <input
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="h-11 w-full rounded-lg border border-input bg-transparent px-3 text-[14px] outline-none focus:border-ring"
                placeholder="Nhập mật khẩu để xác nhận xoá"
              />
            </label>
          ) : proofMethod === 'passkey' ? (
            <p className="rounded-lg bg-muted px-3 py-2 text-center text-[13px] text-muted-foreground">
              Trình duyệt sẽ yêu cầu xác minh bằng passkey của bạn khi bấm Xoá vĩnh viễn.
            </p>
          ) : null}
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
              disabled={busy || (proofMethod === 'password' && !password)}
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
