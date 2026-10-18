import { useState, type FormEvent } from 'react';
import { CheckIcon, KeyRoundIcon } from 'lucide-react';

// Dùng lại kiểu input của AuthScreen cho đồng bộ hệ thống
const inputClass =
  'h-11 w-full rounded-lg border border-input bg-background px-3.5 text-sm outline-none transition-shadow placeholder:text-muted-foreground/60 focus-visible:ring-2 focus-visible:ring-ring/40';
const submitClass =
  'flex h-11 items-center justify-center gap-2 rounded-lg bg-foreground px-4 text-sm font-semibold text-background transition-opacity hover:opacity-85 disabled:cursor-wait disabled:opacity-60';

// ADR-034: đổi mật khẩu cho tài khoản email — bắt buộc mật khẩu hiện tại,
// mật khẩu mới 12–128 ký tự; thành công thì các session khác bị thu hồi.
export default function ChangePasswordForm() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setError('');
    setNotice('');
    if (next !== confirm) {
      setError('Mật khẩu nhập lại không khớp.');
      return;
    }
    setBusy(true);
    try {
      const response = await fetch('/api/auth/password', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
      });
      const result = await response.json() as { message?: string; error?: string };
      if (!response.ok) throw new Error(result.message ?? result.error ?? 'Không thể đổi mật khẩu lúc này.');
      setNotice(result.message ?? 'Đã đổi mật khẩu.');
      setCurrent('');
      setNext('');
      setConfirm('');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Không thể kết nối. Hãy thử lại.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="mt-4 max-w-sm space-y-4">
      <label className="block space-y-1.5">
        <span className="text-xs font-semibold">Mật khẩu hiện tại</span>
        <input
          type="password"
          name="currentPassword"
          autoComplete="current-password"
          required
          maxLength={128}
          value={current}
          onChange={(event) => setCurrent(event.target.value)}
          className={inputClass}
          placeholder="Nhập mật khẩu hiện tại"
        />
      </label>
      <label className="block space-y-1.5">
        <span className="text-xs font-semibold">Mật khẩu mới</span>
        <input
          type="password"
          name="newPassword"
          autoComplete="new-password"
          required
          minLength={12}
          maxLength={128}
          value={next}
          onChange={(event) => setNext(event.target.value)}
          className={inputClass}
          placeholder="Ít nhất 12 ký tự"
        />
      </label>
      <label className="block space-y-1.5">
        <span className="text-xs font-semibold">Nhập lại mật khẩu mới</span>
        <input
          type="password"
          name="confirmPassword"
          autoComplete="new-password"
          required
          minLength={12}
          maxLength={128}
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
          className={inputClass}
          placeholder="Nhập lại mật khẩu mới"
        />
      </label>

      {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-xs leading-5 text-destructive">{error}</p>}
      {notice && (
        <p role="status" className="flex gap-2 rounded-lg border border-border bg-muted/45 px-3 py-2.5 text-xs leading-5 text-foreground">
          <CheckIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          {notice}
        </p>
      )}

      <button type="submit" disabled={busy} className={submitClass}>
        <KeyRoundIcon className="size-4" aria-hidden="true" />
        {busy ? 'Đang cập nhật…' : 'Đổi mật khẩu'}
      </button>
      <p className="text-[11px] leading-4 text-muted-foreground">
        Sau khi đổi, mọi thiết bị đăng nhập khác sẽ bị đăng xuất khỏi tài khoản của bạn.
      </p>
    </form>
  );
}
