import { useState, type FormEvent } from 'react';
import {
  ArrowLeftIcon,
  BriefcaseBusinessIcon,
  CheckIcon,
  LockKeyholeIcon,
  ShieldCheckIcon,
  WalletCardsIcon,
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
};

export default function AuthScreen({ redirectTo, initialMode, token, authError }: Props) {
  const validMode = (['login', 'register', 'forgot', 'reset'] as string[]).includes(initialMode)
    ? initialMode as Mode
    : 'login';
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
  const formTitle = mode === 'login' ? 'Chào mừng trở lại' : mode === 'register' ? 'Tạo tài khoản' : mode === 'forgot' ? 'Khôi phục mật khẩu' : 'Đặt mật khẩu mới';

  return (
    <main className="flex min-h-svh w-full flex-col justify-start bg-background px-0 py-0 md:items-center md:justify-center md:bg-zinc-100 md:px-6 md:py-10 md:dark:bg-zinc-900">
      <section className="min-h-svh w-full bg-background md:min-h-0 md:max-w-md md:rounded-lg md:border md:border-border md:shadow-2xs md:overflow-hidden lg:min-h-[700px] lg:max-w-[68rem] lg:grid lg:grid-cols-[1.08fr_.92fr]">
        <aside className="relative hidden lg:flex flex-col overflow-hidden bg-zinc-950 p-8 text-zinc-50 sm:p-9 xl:p-14">
          <a href="/" className="relative z-10 inline-flex w-fit items-center gap-2.5 rounded-sm text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">
            <span className="grid size-8 place-items-center rounded-lg bg-white text-[11px] font-black tracking-tight text-black">RF</span>
            <span className="text-sm font-black tracking-tight">RESU<span className="font-light text-white/65">FORGE</span></span>
          </a>

          <div className="relative z-10 flex flex-1 flex-col justify-center py-12">
            <div className="max-w-md">
              <p className="mb-5 inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-[.24em] text-white/55">
                <WalletCardsIcon className="size-3.5" aria-hidden="true" /> Ví hồ sơ nghề nghiệp
              </p>
              <h1 className="max-w-[11ch] text-[clamp(2.7rem,4.5vw,3.5rem)] font-semibold leading-[1.04] tracking-[-.055em]">
              Một bộ hồ sơ. Nhiều cơ hội đúng hơn.
              </h1>
              <p className="mt-5 max-w-[38ch] text-sm leading-7 text-white/70 sm:text-base">
                Lưu từng phần nghề nghiệp trong Ví hồ sơ, rồi dùng chúng để tìm việc và tạo CV phù hợp.
              </p>
            </div>

            <div className="mt-9 max-w-md border border-white/15 bg-white/[.04] p-4">
              <div className="flex items-center justify-between gap-3 border-b border-white/15 pb-3">
                <span className="font-mono text-[10px] uppercase tracking-[.16em] text-white/55">Ví hồ sơ · giấy tờ nghề nghiệp</span>
                <span className="font-mono text-[10px] tabular-nums text-white/45">01—07</span>
              </div>
              <div className="grid grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-3 border-b border-white/10 py-3 text-xs">
                <span className="font-mono text-white/40">01</span><span className="text-white/90">Hồ sơ cơ bản</span><CheckIcon className="size-3.5 text-white/70" />
              </div>
              <div className="grid grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-3 border-b border-white/10 py-3 text-xs">
                <span className="font-mono text-white/40">02</span><span className="text-white/90">Kinh nghiệm & dự án</span><span className="font-mono text-[10px] text-white/45">CỦA BẠN</span>
              </div>
              <p className="pt-3 text-[11px] leading-5 text-white/55">Thêm hoặc cập nhật từng mục bất cứ lúc nào.</p>
            </div>

            <ol aria-label="Luồng từ hồ sơ đến lộ trình" className="mt-8 grid max-w-md grid-cols-3 divide-x divide-white/15 border-y border-white/15 py-4">
              <li className="flex flex-col gap-1.5 pr-3">
                <span className="font-mono text-[10px] tracking-[.16em] text-white/40">01</span>
                <span className="text-sm font-medium text-white/85">Lưu hồ sơ</span>
              </li>
              <li className="flex flex-col gap-1.5 px-4">
                <span className="font-mono text-[10px] tracking-[.16em] text-white/40">02</span>
                <span className="text-sm font-medium text-white/85">Đối chiếu</span>
              </li>
              <li className="flex flex-col gap-1.5 pl-4">
                <span className="font-mono text-[10px] tracking-[.16em] text-white/40">03</span>
                <span className="text-sm font-medium text-white/85">Tạo CV</span>
              </li>
            </ol>
          </div>

          <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-t border-white/15 pt-5">
            <div className="flex items-center gap-2 text-xs text-white/70">
              <ShieldCheckIcon className="size-4" aria-hidden="true" />
              <span>Phiên đăng nhập được bảo vệ</span>
            </div>
            <span className="font-mono text-[10px] tracking-wide text-white/45">GOOGLE · GITHUB · EMAIL</span>
          </div>
        </aside>

        <div className="flex min-h-svh flex-col justify-start pt-[max(env(safe-area-inset-top),1.5rem)] pb-8 md:min-h-[500px] md:justify-center md:p-9 lg:min-h-[700px] lg:px-14 lg:py-12 xl:px-16">
          <div className="mx-auto w-full max-w-md px-5 md:max-w-sm md:px-0 lg:hidden">
            <div className="mb-6 flex items-center justify-between">
              <a
                href="/"
                className="inline-flex items-center gap-2 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <span className="grid size-7 place-items-center rounded-lg bg-foreground text-[10px] font-black tracking-tight text-background">
                  RF
                </span>
                <span className="text-sm font-black tracking-tight">
                  RESU<span className="font-light text-muted-foreground">FORGE</span>
                </span>
              </a>
              <a
                href="/"
                className="inline-flex items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
              >
                <ArrowLeftIcon className="size-3.5" aria-hidden="true" />
                <span>Trang chủ</span>
              </a>
            </div>
          </div>

          <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-5 md:max-w-sm md:px-0">
            {mode !== 'login' && <button type="button" onClick={() => switchMode('login')} className="mb-6 inline-flex items-center gap-2 text-xs font-medium text-muted-foreground hover:text-foreground">
              <ArrowLeftIcon className="size-3.5" aria-hidden="true" />
              Quay lại đăng nhập
            </button>}
            <p className="font-mono text-[10px] uppercase tracking-[.2em] text-muted-foreground">XÁC THỰC TÀI KHOẢN</p>
            <h2 className="mt-2 text-[1.85rem] font-semibold tracking-[-.04em] sm:text-[2rem]">{formTitle}</h2>
            <p className="mt-2 max-w-[38ch] text-sm leading-6 text-muted-foreground">
              {mode === 'login' && 'Đăng nhập để mở Ví hồ sơ và tiếp tục theo dõi các cơ hội phù hợp.'}
              {mode === 'register' && 'Tạo tài khoản để bắt đầu lưu hồ sơ nghề nghiệp của bạn.'}
              {mode === 'forgot' && 'Nhập email đã đăng ký. Nếu tài khoản hợp lệ, chúng tôi sẽ gửi liên kết khôi phục.'}
              {mode === 'reset' && 'Chọn mật khẩu mới có ít nhất 12 ký tự.'}
            </p>

            <form onSubmit={submit} className="mt-7 space-y-5">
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
                        className="h-12 w-full rounded-lg border border-input bg-background px-3.5 text-sm outline-none transition-[border-color,box-shadow] placeholder:text-muted-foreground/70 focus-visible:border-foreground/45 focus-visible:ring-2 focus-visible:ring-ring/35"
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
                        className="h-12 w-full rounded-lg border border-input bg-background px-3.5 text-sm outline-none transition-[border-color,box-shadow] placeholder:text-muted-foreground/70 focus-visible:border-foreground/45 focus-visible:ring-2 focus-visible:ring-ring/35"
                        placeholder={mode === 'login' ? 'Nhập mật khẩu' : 'Ít nhất 12 ký tự'}
                      />
                    </label>
                  )}
                  {mode === 'reset' && <input type="hidden" name="token" value={token} />}

                  {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-xs leading-5 text-destructive">{error}</p>}
                  {notice && <p role="status" className="flex gap-2 rounded-lg border border-border bg-muted/45 px-3 py-2.5 text-xs leading-5 text-foreground"><CheckIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />{notice}</p>}

                  <button type="submit" disabled={busy} className="flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-foreground px-4 text-sm font-semibold text-background transition-[background-color,transform,opacity] hover:bg-foreground/90 active:scale-[.99] disabled:cursor-wait disabled:opacity-60">
                    <LockKeyholeIcon className="size-4" aria-hidden="true" />
                    {busy ? 'Đang xử lý…' : mode === 'login' ? 'Đăng nhập' : mode === 'register' ? 'Tạo tài khoản' : mode === 'forgot' ? 'Gửi liên kết khôi phục' : 'Cập nhật mật khẩu'}
                  </button>
                </form>

            {mode === 'login' && <>
              <div className="mt-5 flex items-center gap-3 text-[11px] text-muted-foreground">
                <span className="h-px flex-1 bg-border" />
                <span>Hoặc tiếp tục với</span>
                <span className="h-px flex-1 bg-border" />
              </div>
              <div role="group" aria-label="Đăng nhập với nhà cung cấp khác" className="mt-3 flex justify-center gap-3">
                <a href={`/api/auth/login${oauthQuery}`} aria-label="Tiếp tục với Google" title="Tiếp tục với Google" className="grid size-12 place-items-center rounded-lg border border-border bg-background transition-[background-color,border-color,transform] hover:border-foreground/25 hover:bg-muted active:scale-[.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                  <svg aria-hidden="true" viewBox="0 0 48 48" className="size-[19px]">
                    <path fill="#4285F4" d="M48 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h13.48c-.6 2.96-2.3 5.47-4.84 7.17v5.95h7.85C45.08 37.92 48 31.7 48 24.55z" />
                    <path fill="#34A853" d="M24 49c6.48 0 11.92-2.15 15.9-5.81l-7.85-5.95c-2.18 1.46-4.96 2.33-8.05 2.33-6.2 0-11.45-4.18-13.32-9.8H2.58v6.13C6.54 43.95 14.68 49 24 49z" />
                    <path fill="#FBBC05" d="M10.68 29.77A14.76 14.76 0 0 1 9.9 24c0-2 .35-3.93.78-5.77V12.1H2.58A24.93 24.93 0 0 0 0 24c0 3.9.93 7.59 2.58 10.9l8.1-6.13z" />
                    <path fill="#EA4335" d="M24 9.43c3.53 0 6.7 1.22 9.2 3.6l6.9-6.9C35.9 2.28 30.46 0 24 0 14.68 0 6.54 5.05 2.58 12.1l8.1 6.13c1.87-5.62 7.12-9.8 13.32-9.8z" />
                  </svg>
                </a>
                <a href={`/api/auth/github/login${oauthQuery}`} aria-label="Tiếp tục với GitHub" title="Tiếp tục với GitHub" className="grid size-12 place-items-center rounded-lg border border-border bg-background transition-[background-color,border-color,transform] hover:border-foreground/25 hover:bg-muted active:scale-[.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                  <svg aria-hidden="true" viewBox="0 0 24 24" className="size-[21px] fill-current">
                    <path d="M12 .297a12 12 0 0 0-3.797 23.383c.6.11.82-.26.82-.577v-2.234c-3.338.726-4.043-1.416-4.043-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.09-.745.083-.729.083-.729 1.205.084 1.84 1.237 1.84 1.237 1.07 1.835 2.807 1.305 3.492.998.108-.776.42-1.305.763-1.605-2.665-.304-5.467-1.334-5.467-5.93 0-1.31.468-2.38 1.235-3.22-.135-.303-.54-1.524.117-3.176 0 0 1.005-.322 3.3 1.23.957-.266 1.983-.398 3.003-.403 1.02.005 2.046.137 3.006.403 2.292-1.552 3.295-1.23 3.295-1.23.659 1.652.254 2.873.12 3.176.77.84 1.233 1.91 1.233 3.22 0 4.61-2.807 5.624-5.48 5.92.431.372.815 1.102.815 2.222v3.293c0 .319.216.69.825.573A12.001 12.001 0 0 0 12 .297" />
                  </svg>
                </a>
              </div>
              <div className="mt-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs text-muted-foreground">
                <button type="button" onClick={() => switchMode('forgot')} className="hover:text-foreground">Quên mật khẩu?</button>
                <button type="button" onClick={() => switchMode('register')} className="font-semibold text-foreground hover:underline">Tạo tài khoản mới</button>
              </div>
            </>}

            <div className="mt-8 hidden items-start gap-2 border-t border-border pt-4 text-[11px] leading-5 text-muted-foreground sm:flex">
              <BriefcaseBusinessIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              <span>Đăng nhập để lưu hồ sơ, theo dõi việc phù hợp và quản lý lộ trình kỹ năng.</span>
            </div>
          </div>
          <Button href="/" variant="outline" className="mx-auto mt-8 hidden h-10 px-4 text-xs font-semibold lg:inline-flex">
            <ArrowLeftIcon className="size-4" aria-hidden="true" />
            Về trang chủ
          </Button>
        </div>
      </section>
      <p className="mt-4 hidden text-center font-mono text-[10px] tracking-wide text-muted-foreground/70 sm:block">RESUFORGE · AUTHENTICATION</p>
    </main>
  );
}
