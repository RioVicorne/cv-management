import { useState, type FormEvent } from 'react';
import { CheckIcon, EyeIcon, EyeOffIcon } from 'lucide-react';

// ADR-034: đổi mật khẩu cho tài khoản email — bắt buộc mật khẩu hiện tại,
// mật khẩu mới 8–128 ký tự (ADR-200); thành công thì các session khác bị thu hồi.
// Restyle template bảo mật ADR-063: input mono, eye toggle, thanh độ mạnh 4 khe
// tính client-side (độ dài + thành phần ký tự — thuần UX, không claim entropy).
// ADR-115: onSuccess (modal Cài đặt) — gọi sau khi đổi thành công để refetch dữ
// liệu bảo mật (danh sách phiên vừa bị thu hồi bớt); trang không truyền → như cũ.
interface ChangePasswordFormProps {
  onSuccess?: () => void;
}

export default function ChangePasswordForm({ onSuccess }: ChangePasswordFormProps) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState({ current: false, next: false, confirm: false });
  const [busy, setBusy] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // 4 tiêu chí: ≥ 8 ký tự · có chữ hoa+thường · có chữ số · có ký tự đặc biệt
  const checks = [
    { label: '8+ ký tự', ok: next.length >= 8 },
    { label: 'Chữ hoa & thường', ok: /[a-z]/.test(next) && /[A-Z]/.test(next) },
    { label: 'Chữ số', ok: /\d/.test(next) },
    { label: 'Ký tự đặc biệt', ok: /[^A-Za-z0-9]/.test(next) },
  ];
  const strength = checks.filter((c) => c.ok).length;
  const strengthLabel = strength >= 4 ? 'MẠNH' : strength === 3 ? 'TỐT' : strength === 2 ? 'TRUNG BÌNH' : 'YẾU';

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
      onSuccess?.();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Không thể kết nối. Hãy thử lại.');
    } finally {
      setBusy(false);
    }
  };

  const field = (
    id: string,
    label: string,
    value: string,
    onChange: (v: string) => void,
    autoComplete: string,
    placeholder: string,
    keyVis: 'current' | 'next' | 'confirm',
    minLength?: number,
  ) => (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-[11px] font-semibold uppercase tracking-wide text-foreground">
        {label}
      </label>
      <div className="relative flex items-center">
        <input
          id={id}
          type={show[keyVis] ? 'text' : 'password'}
          name={id}
          autoComplete={autoComplete}
          required
          minLength={minLength}
          maxLength={128}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onBlur={() => setFieldErrors((currentErrors) => {
            const message = keyVis === 'current'
              ? (!value ? 'Nhập mật khẩu hiện tại.' : '')
              : keyVis === 'next'
                ? (value.length < 8 ? 'Dùng ít nhất 8 ký tự cho mật khẩu mới.' : '')
                : (value !== next ? 'Nhập lại đúng mật khẩu mới.' : '');
            return { ...currentErrors, [keyVis]: message };
          })}
          aria-invalid={Boolean(fieldErrors[keyVis])}
          aria-describedby={fieldErrors[keyVis] ? `${id}-error` : undefined}
          disabled={busy}
          placeholder={placeholder}
          className="h-10 w-full rounded-lg border border-border bg-muted/50 px-3 pr-10 font-mono text-sm tracking-wider text-foreground outline-none transition-all placeholder:font-sans placeholder:tracking-normal placeholder:text-muted-foreground/70 focus:bg-card focus:ring-2 focus:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60"
        />
        <button
          type="button"
          onClick={() => setShow((prev) => ({ ...prev, [keyVis]: !prev[keyVis] }))}
          aria-label={show[keyVis] ? `Ẩn ${label.toLowerCase()}` : `Hiện ${label.toLowerCase()}`}
          className="absolute right-2 p-1.5 text-muted-foreground transition-colors hover:text-foreground"
        >
          {show[keyVis] ? <EyeOffIcon className="size-4" aria-hidden="true" /> : <EyeIcon className="size-4" aria-hidden="true" />}
        </button>
      </div>
      {fieldErrors[keyVis] ? <p id={`${id}-error`} className="text-xs leading-5 text-destructive">{fieldErrors[keyVis]}</p> : null}
    </div>
  );

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      {field('password-current', 'Mật khẩu hiện tại', current, setCurrent, 'current-password', 'Nhập mật khẩu hiện tại', 'current')}
      <div className="grid grid-cols-1 gap-3">
        {field('password-next', 'Mật khẩu mới', next, setNext, 'new-password', 'Tối thiểu 8 ký tự…', 'next', 8)}
        {field('password-confirm', 'Xác nhận mật khẩu mới', confirm, setConfirm, 'new-password', 'Nhập lại mật khẩu mới…', 'confirm', 8)}
      </div>

      {/* Thanh độ mạnh — thuần client-side theo 4 tiêu chí phía trên */}
      <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-muted/50 p-3">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium text-muted-foreground">ĐỘ MẠNH MẬT KHẨU:</span>
          <span
            className={`folio-stamp font-bold ${strength >= 3 ? 'stamp-success' : strength >= 2 ? 'stamp-neutral' : next.length > 0 ? 'stamp-warning' : 'stamp-neutral'}`}
          >
            {next.length > 0 ? `${strengthLabel} [${strength}/4 TIÊU CHÍ]` : '[—/4 TIÊU CHÍ]'}
          </span>
        </div>
        <div className="grid grid-cols-4 gap-1.5">
          {checks.map((c) => (
            <div key={c.label} className={c.ok ? 'h-2 rounded bg-emerald-600' : 'h-2 rounded bg-muted'} />
          ))}
        </div>
        <span className="text-[11px] text-muted-foreground">
          {checks.map((c, i) => (
            <span key={c.label}>
              {i > 0 && ' '}
              <span className={c.ok ? 'text-emerald-700' : undefined}>{c.ok ? '✓' : '○'} {c.label}</span>
            </span>
          ))}
        </span>
      </div>

      {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs leading-5 text-destructive">{error}</p>}
      {notice && (
        <p role="status" className="flex gap-2 rounded-lg border border-border bg-muted/45 px-3 py-2.5 text-xs leading-5 text-foreground">
          <CheckIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          {notice}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
        <button
          type="submit"
          disabled={busy}
          className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 font-mono text-[13px] font-bold text-primary-foreground shadow-sm transition-colors hover:bg-primary/90 disabled:opacity-60"
        >
          {busy ? 'Đang cập nhật…' : 'Cập nhật mật khẩu'}
        </button>
        <a href="/login?mode=forgot" className="text-[11px] text-muted-foreground underline decoration-dotted underline-offset-4 transition-colors hover:text-foreground">
          Quên mật khẩu?
        </a>
      </div>
      <p className="text-[11px] leading-4 text-muted-foreground">
        Sau khi đổi, mọi thiết bị đăng nhập khác sẽ bị đăng xuất khỏi tài khoản của bạn.
      </p>
    </form>
  );
}
