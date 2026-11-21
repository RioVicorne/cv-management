// Nút "Đăng nhập bằng passkey" trên /admin/login (ADR-306) — island duy nhất của
// trang (đường OTP giữ thuần HTML): POST options → startAuthentication → POST verify
// → server set cookie cvm_admin → chuyển /admin. Pattern loginWithPasskey của
// AuthScreen.tsx.

import { useState } from 'react';
import { startAuthentication } from '@simplewebauthn/browser';
import { KeyRoundIcon } from 'lucide-react';

export default function AdminPasskeyLogin() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const login = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const optionsRes = await fetch('/api/admin/login/passkey/options', { method: 'POST' });
      if (!optionsRes.ok) {
        throw new Error(((await optionsRes.json().catch(() => ({}))) as { message?: string }).message ?? 'Không tạo được yêu cầu passkey.');
      }
      const options = (await optionsRes.json()) as Parameters<typeof startAuthentication>[0]['optionsJSON'];
      const assertion = await startAuthentication({ optionsJSON: options });
      const verifyRes = await fetch('/api/admin/login/passkey/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ response: assertion }),
      });
      const result = (await verifyRes.json().catch(() => ({}))) as { message?: string; redirect?: string };
      if (!verifyRes.ok) throw new Error(result.message ?? 'Không đăng nhập được bằng passkey.');
      window.location.assign(result.redirect ?? '/admin');
    } catch (caught) {
      if (caught instanceof Error && caught.name === 'NotAllowedError') {
        // Người dùng đóng cửa sổ authenticator — không hiện lỗi đỏ
      } else {
        setError(caught instanceof Error ? caught.message : 'Không đăng nhập được bằng passkey.');
      }
      setBusy(false);
    }
  };

  return (
    <div className="mt-5">
      {error && (
        <p role="alert" className="mb-3 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs leading-5 text-destructive">
          {error}
        </p>
      )}
      <button
        type="button"
        onClick={login}
        disabled={busy}
        className="inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-md border border-input bg-background text-sm font-semibold text-foreground transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-50"
      >
        <KeyRoundIcon className="size-4" />
        {busy ? 'Đang xác minh…' : 'Đăng nhập bằng passkey'}
      </button>
    </div>
  );
}
