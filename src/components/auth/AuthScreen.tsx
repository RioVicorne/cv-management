import { useEffect, useState, type FormEvent } from 'react';
import { startAuthentication } from '@simplewebauthn/browser';
import {
  ArrowLeftIcon,
  CheckIcon,
  EyeIcon,
  EyeOffIcon,
  KeyRoundIcon,
  LockIcon,
  MailIcon,
  TriangleAlertIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';

type Mode = 'login' | 'register' | 'forgot' | 'reset';

interface Props {
  redirectTo: string;
  initialMode: string;
  token: string;
  authError: string;
}

const ERROR_MESSAGES: Record<string, string> = {
  state_mismatch: 'Phiên đăng nhập hết hạn. Hãy thử lại.',
  state_invalid: 'Không thể xác thực phiên đăng nhập. Hãy thử lại.',
  exchange_failed: 'Google không thể hoàn tất đăng nhập. Hãy thử lại.',
  account_conflict: 'Email này đã gắn với một tài khoản. Hãy đăng nhập bằng phương thức ban đầu để xác minh và liên kết.',
  github_cancelled: 'Bạn đã hủy đăng nhập GitHub.',
  github_unconfigured: 'Đăng nhập GitHub chưa được cấu hình cho môi trường này.',
  github_failed: 'GitHub không thể hoàn tất đăng nhập. Hãy kiểm tra email chính đã xác minh trong tài khoản GitHub.',
  google_unconfigured: 'Đăng nhập Google chưa được cấu hình cho môi trường này.',
  verification_expired: 'Liên kết xác minh đã hết hạn. Đăng ký lại để nhận liên kết mới.',
  rate_limited: 'Bạn thử quá nhiều lần. Vui lòng đợi 15 phút rồi thử lại.',
};

// Ô nhập theo Stitch ADR-061: nền zinc nhạt, icon trái, focus đổi nền + ring đen mảnh.
function Field({
  id,
  label,
  children,
  hint,
}: {
  id: string;
  label: string;
  children: React.ReactNode;
  hint?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between">
        <label htmlFor={id} className="font-mono text-[11px] uppercase tracking-wide text-muted-foreground">
          {label} <span className="text-destructive" aria-hidden="true">*</span>
        </label>
        {hint}
      </div>
      {children}
    </div>
  );
}

export default function AuthScreen({ redirectTo, initialMode, token, authError }: Props) {
  const validMode = (['login', 'register', 'forgot', 'reset'] as string[]).includes(initialMode)
    ? initialMode as Mode
    : 'login';
  const [mode, setMode] = useState<Mode>(validMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [busy, setBusy] = useState(false);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  // Optimistic mặc định TRUE để SSR render nút passkey (window chưa có lúc SSR);
  // effect ẩn nút nếu trình duyệt thật sự không hỗ trợ WebAuthn.
  const [passkeySupported, setPasskeySupported] = useState(true);
  useEffect(() => {
    if (!window.PublicKeyCredential) setPasskeySupported(false);
  }, []);
  const [error, setError] = useState(ERROR_MESSAGES[authError] ?? (authError ? 'Không thể đăng nhập. Hãy thử lại.' : ''));
  const [notice, setNotice] = useState(authError === 'password_reset' ? 'Mật khẩu đã được cập nhật. Bạn có thể đăng nhập.' : '');

  // Đăng nhập passkey (ADR-059): usernameless — authenticator tự đề xuất passkey đã lưu,
  // không cần gõ email. Người dùng hủy cửa sổ authenticator thì im lặng quay lại form.
  const loginWithPasskey = async () => {
    if (passkeyBusy) return;
    setPasskeyBusy(true);
    setError('');
    try {
      const optionsRes = await fetch('/api/auth/passkey/auth/options', { method: 'POST' });
      if (!optionsRes.ok) throw new Error(((await optionsRes.json().catch(() => ({}))) as { message?: string }).message ?? 'Không tạo được yêu cầu passkey.');
      const options = (await optionsRes.json()) as Parameters<typeof startAuthentication>[0]['optionsJSON'];
      const assertion = await startAuthentication({ optionsJSON: options });
      const verifyRes = await fetch('/api/auth/passkey/auth/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ response: assertion, redirect: redirectTo }),
      });
      const result = (await verifyRes.json().catch(() => ({}))) as { message?: string; redirect?: string };
      if (!verifyRes.ok) throw new Error(result.message ?? 'Không đăng nhập được bằng passkey.');
      window.location.assign(result.redirect ?? '/');
    } catch (caught) {
      if (caught instanceof Error && caught.name === 'NotAllowedError') {
        // hủy cửa sổ authenticator — không hiện lỗi
      } else {
        setError(caught instanceof Error ? caught.message : 'Không đăng nhập được bằng passkey.');
      }
      setPasskeyBusy(false);
    }
  };

  const switchMode = (next: Mode) => {
    setMode(next);
    setError('');
    setNotice('');
    setPassword('');
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    const action = mode === 'login' ? 'login' : mode === 'register' ? 'register' : mode === 'forgot' ? 'forgot' : 'reset';
    try {
      const response = await fetch(`/api/auth/email/${action}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, token, redirect: redirectTo }),
      });
      const result = await response.json() as { message?: string; error?: string; redirect?: string };
      if (!response.ok) throw new Error(result.message ?? result.error ?? 'Không thể hoàn tất yêu cầu.');
      if (result.redirect) {
        window.location.assign(result.redirect);
        return;
      }
      if (mode === 'register') setNotice(result.message ?? 'Kiểm tra email để xác minh tài khoản.');
      else if (mode === 'forgot') setNotice(result.message ?? 'Nếu email tồn tại, hướng dẫn sẽ được gửi đến hộp thư.');
      else if (mode === 'reset') {
        setNotice(result.message ?? 'Đã cập nhật mật khẩu.');
        setMode('login');
        setPassword('');
        window.history.replaceState(null, '', '/login');
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Không thể kết nối. Hãy thử lại.');
    } finally {
      setBusy(false);
    }
  };

  const oauthQuery = `?redirect=${encodeURIComponent(redirectTo)}`;
  const isSubMode = mode === 'forgot' || mode === 'reset';
  const formTitle = mode === 'login' ? 'Chào mừng trở lại' : mode === 'register' ? 'Tạo tài khoản' : mode === 'forgot' ? 'Khôi phục mật khẩu' : 'Đặt mật khẩu mới';
  const submitLabel = mode === 'login' ? 'Đăng nhập' : mode === 'register' ? 'Đăng ký tài khoản' : mode === 'forgot' ? 'Gửi liên kết khôi phục' : 'Cập nhật mật khẩu';
  const inputShell =
    'flex items-center gap-2.5 rounded-lg bg-muted/50 px-3 py-2.5 transition-all focus-within:bg-card focus-within:ring-1 focus-within:ring-foreground';
  const inputCore =
    'w-full min-w-0 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground/70';

  return (
    <main className="flex min-h-svh w-full flex-col bg-background md:justify-center md:p-6">
      {/* Mobile: trang cuộn bình thường — header band nằm trên cùng, cách mép màn hình
          (constraint #12: flush trên canvas, không card shell < md). Desktop: card căn giữa màn. */}
      <section className="flex w-full flex-1 flex-col justify-start px-5 pb-10 pt-[max(env(safe-area-inset-top),2.5rem)] md:mx-auto md:max-w-md md:flex-none md:justify-start md:rounded-xl md:border md:border-border md:bg-card md:p-8 md:shadow-sm lg:p-10">
        {/* Băng đầu thẻ: nhận diện + dấu bảo mật */}
        <div className="mb-6 flex items-center justify-between rounded-lg bg-muted/50 p-2.5">
          <a href="/" className="flex items-center gap-2.5">
            <span className="grid size-7 place-items-center rounded bg-primary font-mono text-[13px] font-bold text-primary-foreground">RF</span>
            <span className="flex flex-col leading-none">
              <span className="block text-lg font-semibold tracking-tight">RESUFORGE</span>
              <span className="mt-1 block font-mono text-[10px] font-bold uppercase tracking-[.08em] text-muted-foreground">v1.0</span>
            </span>
          </a>
          <span className="folio-stamp stamp-success">Secure auth</span>
        </div>

        {isSubMode && (
          <button type="button" onClick={() => switchMode('login')} className="mb-5 inline-flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground transition-colors hover:text-foreground">
            <ArrowLeftIcon className="size-3.5" aria-hidden="true" />
            Quay lại đăng nhập
          </button>
        )}

        <div className="mb-6">
          <h1 className="mb-1 text-[22px] font-semibold leading-7 tracking-[-0.02em]">{formTitle}</h1>
          <p className="font-mono text-[11px] uppercase tracking-wide text-muted-foreground">Hệ thống phân tích &amp; đối chiếu CV kỹ thuật số</p>
        </div>

        {/* Tabs Đăng nhập / Tạo tài khoản — chỉ ở 2 mode chính */}
        {(mode === 'login' || mode === 'register') && (
          <div className="mb-6 flex rounded-lg bg-muted p-0.5" role="tablist" aria-label="Chế độ xác thực">
            {(['login', 'register'] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={mode === m}
                onClick={() => switchMode(m)}
                className={`flex-1 rounded-md px-3 py-1.5 text-center text-[13px] transition-all ${
                  mode === m
                    ? 'bg-primary font-medium text-primary-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {m === 'login' ? 'Đăng nhập' : 'Tạo tài khoản'}
              </button>
            ))}
          </div>
        )}

        <form onSubmit={submit} className="flex flex-col gap-4">
          {mode !== 'reset' && (
            <Field id="auth-email" label="Email nghề nghiệp">
              <div className={inputShell}>
                <MailIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <input
                  id="auth-email"
                  type="email"
                  name="email"
                  autoComplete="email"
                  required
                  maxLength={254}
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  className={inputCore}
                  placeholder="ban@email.com"
                />
              </div>
            </Field>
          )}

          {mode !== 'forgot' && (
            <Field
              id="auth-password"
              label={mode === 'reset' ? 'Mật khẩu mới' : 'Mật khẩu xác thực'}

              hint={
                mode === 'login' ? (
                  <button type="button" onClick={() => switchMode('forgot')} className="font-mono text-[11px] text-muted-foreground transition-colors hover:text-foreground">
                    Quên mật khẩu?
                  </button>
                ) : undefined
              }
            >
              <div className={inputShell}>
                <LockIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <input
                  id="auth-password"
                  type={showPass ? 'text' : 'password'}
                  name="password"
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  required
                  minLength={mode === 'login' ? 1 : 12}
                  maxLength={128}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className={`${inputCore} tracking-widest`}
                  placeholder={mode === 'login' ? '••••••••••••' : 'Ít nhất 12 ký tự'}
                />
                <button
                  type="button"
                  onClick={() => setShowPass((v) => !v)}
                  aria-label={showPass ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  className="shrink-0 p-0.5 text-muted-foreground transition-colors hover:text-foreground"
                >
                  {showPass ? <EyeOffIcon className="size-4" aria-hidden="true" /> : <EyeIcon className="size-4" aria-hidden="true" />}
                </button>
              </div>
            </Field>
          )}

          {mode === 'reset' && <input type="hidden" name="token" value={token} />}

          {mode === 'register' && (
            <p className="flex items-start gap-2 rounded-lg bg-muted/50 p-3 text-[13px] leading-5 text-muted-foreground">
              <CheckIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              Tài khoản mới yêu cầu xác minh email trước khi kích hoạt <strong className="whitespace-nowrap font-medium text-foreground">Ví hồ sơ</strong>.
            </p>
          )}

          {error && (
            <p role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs leading-5 text-destructive">
              <TriangleAlertIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              {error}
            </p>
          )}
          {notice && (
            <p role="status" className="flex gap-2 rounded-lg border border-border bg-muted/45 px-3 py-2.5 text-xs leading-5 text-foreground">
              <CheckIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              {notice}
            </p>
          )}

          <Button type="submit" disabled={busy} className="h-11 w-full gap-2 text-sm font-medium">
            <span>{busy ? 'Đang xử lý…' : submitLabel}</span>
          </Button>
        </form>

        {mode === 'login' && (
          <>
            <div className="relative my-6 flex items-center justify-center">
              <div className="absolute inset-0 flex items-center" aria-hidden="true">
                <div className="h-px w-full bg-border" />
              </div>
              <span className="relative bg-card px-2 font-mono text-[11px] uppercase tracking-wide text-muted-foreground max-md:bg-background">
                Hoặc đăng nhập với
              </span>
            </div>
            <div role="group" aria-label="Đăng nhập với nhà cung cấp khác" className="grid grid-cols-3 gap-2">
              <a
                href={`/api/auth/login${oauthQuery}`}
                className="flex items-center justify-center gap-2 rounded-lg bg-muted/50 px-2 py-2 text-[13px] font-medium text-foreground transition-all hover:bg-muted active:scale-[0.99]"
              >
                <svg aria-hidden="true" viewBox="0 0 48 48" className="size-4 shrink-0">
                  <path fill="#4285F4" d="M48 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h13.48c-.6 2.96-2.3 5.47-4.84 7.17v5.95h7.85C45.08 37.92 48 31.7 48 24.55z" />
                  <path fill="#34A853" d="M24 49c6.48 0 11.92-2.15 15.9-5.81l-7.85-5.95c-2.18 1.46-4.96 2.33-8.05 2.33-6.2 0-11.45-4.18-13.32-9.8H2.58v6.13C6.54 43.95 14.68 49 24 49z" />
                  <path fill="#FBBC05" d="M10.68 29.77A14.76 14.76 0 0 1 9.9 24c0-2 .35-3.93.78-5.77V12.1H2.58A24.93 24.93 0 0 0 0 24c0 3.9.93 7.59 2.58 10.9l8.1-6.13z" />
                  <path fill="#EA4335" d="M24 9.43c3.53 0 6.7 1.22 9.2 3.6l6.9-6.9C35.9 2.28 30.46 0 24 0 14.68 0 6.54 5.05 2.58 12.1l8.1 6.13c1.87-5.62 7.12-9.8 13.32-9.8z" />
                </svg>
                <span className="truncate">Google</span>
              </a>
              <a
                href={`/api/auth/github/login${oauthQuery}`}
                className="flex items-center justify-center gap-2 rounded-lg bg-muted/50 px-2 py-2 text-[13px] font-medium text-foreground transition-all hover:bg-muted active:scale-[0.99]"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4 shrink-0 fill-current">
                  <path d="M12 .297a12 12 0 0 0-3.797 23.383c.6.11.82-.26.82-.577v-2.234c-3.338.726-4.043-1.416-4.043-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.09-.745.083-.729.083-.729 1.205.084 1.84 1.237 1.84 1.237 1.07 1.835 2.807 1.305 3.492.998.108-.776.42-1.305.763-1.605-2.665-.304-5.467-1.334-5.467-5.93 0-1.31.468-2.38 1.235-3.22-.135-.303-.54-1.524.117-3.176 0 0 1.005-.322 3.3 1.23.957-.266 1.983-.398 3.003-.403 1.02.005 2.046.137 3.006.403 2.292-1.552 3.295-1.23 3.295-1.23.659 1.652.254 2.873.12 3.176.77.84 1.233 1.91 1.233 3.22 0 4.61-2.807 5.624-5.48 5.92.431.372.815 1.102.815 2.222v3.293c0 .319.216.69.825.573A12.001 12.001 0 0 0 12 .297" />
                </svg>
                <span className="truncate">GitHub</span>
              </a>
              {passkeySupported && (
                <button
                  type="button"
                  onClick={loginWithPasskey}
                  disabled={passkeyBusy}
                  className="flex items-center justify-center gap-2 rounded-lg bg-muted/50 px-2 py-2 text-[13px] font-medium text-foreground transition-all hover:bg-muted active:scale-[0.99] disabled:opacity-60"
                >
                  <KeyRoundIcon className="size-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{passkeyBusy ? 'Đang xác thực…' : 'Passkey'}</span>
                </button>
              )}
            </div>
          </>
        )}

        <p className="mt-8 text-center font-mono text-[10px] font-bold uppercase tracking-[.08em] text-muted-foreground">
          © 2026 RESUFORGE · Bảo mật hồ sơ tại chỗ
        </p>
      </section>
    </main>
  );
}
