import { useState, type FormEvent } from 'react';
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  BriefcaseBusinessIcon,
  CheckIcon,
  LockKeyholeIcon,
  MailIcon,
  ShieldCheckIcon,
} from 'lucide-react';

type Mode = 'choose' | 'login' | 'register' | 'forgot' | 'reset';

interface Props {
  redirectTo: string;
  initialMode: string;
  token: string;
  authError: string;
}

const ERROR_MESSAGES: Record<string, string> = {
  state_mismatch: 'Phiên đăng nhập hết hạn. Hãy chọn nhà cung cấp và thử lại.',
  state_invalid: 'Không thể xác thực phiên đăng nhập. Hãy thử lại.',
  exchange_failed: 'Google không thể hoàn tất đăng nhập. Hãy thử lại.',
  account_conflict: 'Email này đã gắn với một tài khoản. Hãy đăng nhập bằng phương thức ban đầu để xác minh và liên kết.',
  github_cancelled: 'Bạn đã hủy đăng nhập GitHub.',
  github_unconfigured: 'Đăng nhập GitHub chưa được cấu hình cho môi trường này.',
  github_failed: 'GitHub không thể hoàn tất đăng nhập. Hãy kiểm tra email chính đã xác minh trong tài khoản GitHub.',
  google_unconfigured: 'Đăng nhập Google chưa được cấu hình cho môi trường này.',
  verification_expired: 'Liên kết xác minh đã hết hạn. Đăng ký lại để nhận liên kết mới.',
};

export default function AuthScreen({ redirectTo, initialMode, token, authError }: Props) {
  const validMode = (['choose', 'login', 'register', 'forgot', 'reset'] as string[]).includes(initialMode)
    ? initialMode as Mode
    : 'choose';
  const [mode, setMode] = useState<Mode>(validMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(ERROR_MESSAGES[authError] ?? (authError ? 'Không thể đăng nhập. Hãy thử lại.' : ''));
  const [notice, setNotice] = useState(authError === 'password_reset' ? 'Mật khẩu đã được cập nhật. Bạn có thể đăng nhập.' : '');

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
      if (!response.ok) throw new Error(result.error ?? 'Không thể hoàn tất yêu cầu.');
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
  const formTitle = mode === 'login' ? 'Chào mừng trở lại' : mode === 'register' ? 'Tạo tài khoản' : mode === 'forgot' ? 'Khôi phục mật khẩu' : 'Đặt mật khẩu mới';

  return (
    <main className="grid min-h-svh place-items-center bg-neutral-100 px-4 py-6 dark:bg-neutral-950 sm:px-6 sm:py-10">
      <section className="grid w-full max-w-5xl overflow-hidden rounded-2xl border border-border bg-background shadow-[0_24px_80px_-36px_rgba(0,0,0,.35)] lg:min-h-[650px] lg:grid-cols-[1.04fr_.96fr]">
        <aside className="relative flex min-h-[240px] flex-col justify-between overflow-hidden bg-neutral-950 p-6 text-white sm:p-9 lg:p-11">
          <div aria-hidden="true" className="pointer-events-none absolute -right-20 -top-24 size-80 rounded-full border border-white/10" />
          <div aria-hidden="true" className="pointer-events-none absolute -right-8 -top-12 size-56 rounded-full border border-white/10" />
          <a href="/" className="relative z-10 inline-flex w-fit items-center gap-2.5 rounded-sm text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">
            <span className="grid size-8 place-items-center rounded-lg bg-white text-[11px] font-black tracking-tight text-black">RF</span>
            <span className="text-sm font-black tracking-tight">RESU<span className="font-light text-white/65">FORGE</span></span>
          </a>

          <div className="relative z-10 mt-8 max-w-md lg:mt-0">
            <p className="mb-4 font-mono text-[10px] uppercase tracking-[.24em] text-white/55">Hồ sơ · Việc làm · Kỹ năng</p>
            <h1 className="max-w-[12ch] text-3xl font-semibold leading-[1.08] tracking-[-.045em] sm:text-4xl lg:text-[3.25rem]">
              Tìm công việc phù hợp với năng lực của bạn.
            </h1>
            <p className="mt-4 max-w-sm text-sm leading-6 text-white/65 sm:text-base">
              Đối chiếu CV với việc freelance, xem kỹ năng còn thiếu và lên lộ trình cải thiện.
            </p>
          </div>

          <div className="relative z-10 mt-8 hidden border-t border-white/15 pt-5 sm:flex sm:items-center sm:justify-between">
            <div className="flex items-center gap-2 text-xs text-white/65">
              <ShieldCheckIcon className="size-4" aria-hidden="true" />
              <span>Phiên đăng nhập được bảo vệ</span>
            </div>
            <span className="font-mono text-[10px] text-white/40">GOOGLE · GITHUB · EMAIL</span>
          </div>
        </aside>

        <div className="flex min-h-[500px] flex-col justify-center p-5 sm:p-9 lg:px-12 lg:py-12">
          <div className="mx-auto w-full max-w-sm">
            {mode === 'choose' ? (
              <>
                <p className="font-mono text-[10px] uppercase tracking-[.2em] text-muted-foreground">Tài khoản RESUFORGE</p>
                <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-[28px]">Đăng nhập hoặc tạo tài khoản</h2>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">Chọn cách bạn muốn tiếp tục.</p>

                <div className="mt-7 grid gap-3">
                  <a href={`/api/auth/login${oauthQuery}`} className="flex h-12 items-center gap-3 rounded-lg border border-border px-4 text-sm font-semibold transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                    <span className="grid size-6 place-items-center rounded-full border border-border font-bold">G</span>
                    Tiếp tục với Google
                    <ArrowRightIcon className="ml-auto size-4 text-muted-foreground" aria-hidden="true" />
                  </a>
                  <a href={`/api/auth/github/login${oauthQuery}`} className="flex h-12 items-center gap-3 rounded-lg border border-border px-4 text-sm font-semibold transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                    <span aria-hidden="true" className="grid size-6 place-items-center rounded-full border border-border font-mono text-[10px] font-bold">GH</span>
                    Tiếp tục với GitHub
                    <ArrowRightIcon className="ml-auto size-4 text-muted-foreground" aria-hidden="true" />
                  </a>
                  <button type="button" onClick={() => switchMode('login')} className="flex h-12 items-center gap-3 rounded-lg border border-border px-4 text-left text-sm font-semibold transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                    <MailIcon className="size-5" aria-hidden="true" />
                    Tiếp tục với email
                    <ArrowRightIcon className="ml-auto size-4 text-muted-foreground" aria-hidden="true" />
                  </button>
                </div>
                <p className="mt-6 text-center text-xs leading-5 text-muted-foreground">
                  Tạo tài khoản email mới?{' '}
                  <button type="button" onClick={() => switchMode('register')} className="font-semibold text-foreground underline underline-offset-4">Đăng ký</button>
                </p>
              </>
            ) : (
              <>
                <button type="button" onClick={() => switchMode('choose')} className="mb-6 inline-flex items-center gap-2 text-xs font-medium text-muted-foreground hover:text-foreground">
                  <ArrowLeftIcon className="size-3.5" aria-hidden="true" />
                  Các cách đăng nhập
                </button>
                <p className="font-mono text-[10px] uppercase tracking-[.2em] text-muted-foreground">XÁC THỰC TÀI KHOẢN</p>
                <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-[28px]">{formTitle}</h2>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">
                  {mode === 'login' && 'Đăng nhập để tiếp tục đến hồ sơ và dashboard của bạn.'}
                  {mode === 'register' && 'Tạo tài khoản email. Bạn cần xác minh email trước khi đăng nhập.'}
                  {mode === 'forgot' && 'Nhập email đã đăng ký. Nếu tài khoản hợp lệ, chúng tôi sẽ gửi liên kết khôi phục.'}
                  {mode === 'reset' && 'Chọn mật khẩu mới có ít nhất 12 ký tự.'}
                </p>

                <form onSubmit={submit} className="mt-6 space-y-4">
                  {mode !== 'reset' && (
                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold">Email</span>
                      <input
                        type="email"
                        name="email"
                        autoComplete="email"
                        required
                        maxLength={254}
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        className="h-11 w-full rounded-lg border border-input bg-background px-3.5 text-sm outline-none transition-shadow placeholder:text-muted-foreground/60 focus-visible:ring-2 focus-visible:ring-ring/40"
                        placeholder="ban@email.com"
                      />
                    </label>
                  )}
                  {mode !== 'forgot' && (
                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold">{mode === 'reset' ? 'Mật khẩu mới' : 'Mật khẩu'}</span>
                      <input
                        type="password"
                        name="password"
                        autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                        required
                        minLength={mode === 'login' ? 1 : 12}
                        maxLength={128}
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        className="h-11 w-full rounded-lg border border-input bg-background px-3.5 text-sm outline-none transition-shadow placeholder:text-muted-foreground/60 focus-visible:ring-2 focus-visible:ring-ring/40"
                        placeholder={mode === 'login' ? 'Nhập mật khẩu' : 'Ít nhất 12 ký tự'}
                      />
                    </label>
                  )}
                  {mode === 'reset' && <input type="hidden" name="token" value={token} />}

                  {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-xs leading-5 text-destructive">{error}</p>}
                  {notice && <p role="status" className="flex gap-2 rounded-lg border border-border bg-muted/45 px-3 py-2.5 text-xs leading-5 text-foreground"><CheckIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />{notice}</p>}

                  <button type="submit" disabled={busy} className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-foreground px-4 text-sm font-semibold text-background transition-opacity hover:opacity-85 disabled:cursor-wait disabled:opacity-60">
                    <LockKeyholeIcon className="size-4" aria-hidden="true" />
                    {busy ? 'Đang xử lý…' : mode === 'login' ? 'Đăng nhập' : mode === 'register' ? 'Tạo tài khoản' : mode === 'forgot' ? 'Gửi liên kết khôi phục' : 'Cập nhật mật khẩu'}
                  </button>
                </form>

                <div className="mt-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs text-muted-foreground">
                  {mode === 'login' && <>
                    <button type="button" onClick={() => switchMode('forgot')} className="hover:text-foreground">Quên mật khẩu?</button>
                    <button type="button" onClick={() => switchMode('register')} className="font-semibold text-foreground hover:underline">Tạo tài khoản mới</button>
                  </>}
                  {mode === 'register' && <button type="button" onClick={() => switchMode('login')} className="font-semibold text-foreground hover:underline">Đã có tài khoản? Đăng nhập</button>}
                  {mode === 'forgot' && <button type="button" onClick={() => switchMode('login')} className="font-semibold text-foreground hover:underline">Quay lại đăng nhập</button>}
                  {mode === 'reset' && <button type="button" onClick={() => switchMode('login')} className="font-semibold text-foreground hover:underline">Quay lại đăng nhập</button>}
                </div>
              </>
            )}

            {mode === 'choose' && error && <p role="alert" className="mt-5 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-xs leading-5 text-destructive">{error}</p>}
            <div className="mt-8 flex items-start gap-2 border-t border-border pt-4 text-[11px] leading-5 text-muted-foreground">
              <BriefcaseBusinessIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              <span>Đăng nhập để lưu hồ sơ, theo dõi việc phù hợp và quản lý lộ trình kỹ năng.</span>
            </div>
          </div>
          <a href="/" className="mx-auto mt-8 inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
            Quay lại RESUFORGE
          </a>
        </div>
      </section>
      <p className="mt-4 text-center font-mono text-[10px] tracking-wide text-muted-foreground/70">RESUFORGE · AUTHENTICATION</p>
    </main>
  );
}
