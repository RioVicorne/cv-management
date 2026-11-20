import { useEffect, useRef, useState, type FormEvent } from 'react';
import { startAuthentication } from '@simplewebauthn/browser';
import {
  ArrowLeftIcon,
  CheckIcon,
  EyeIcon,
  EyeOffIcon,
  KeyRoundIcon,
  Loader2Icon,
  LockIcon,
  MailIcon,
  TriangleAlertIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { LogoMarkIcon } from '@/components/LogoMarkIcon';
import OtpCodeInput, { OTP_LENGTH } from '@/components/auth/OtpCodeInput';

// 'otp' = bước nhập mã sau khi bấm đăng ký (ADR-186) — chỉ vào được từ form, không qua URL
type Mode = 'login' | 'register' | 'otp' | 'forgot' | 'reset';
const URL_MODES: Mode[] = ['login', 'register', 'forgot', 'reset'];
// Chờ giữa 2 lần "Gửi lại mã" — server còn chặn 4 lần/15 phút mỗi IP
const RESEND_COOLDOWN_SECONDS = 60;
// ADR-202: thời gian chờ sóng glow xác nhận mã đúng (5×55ms delay + 360ms keyframes)
// trước khi chuyển tiếp/navigate
const OTP_SUCCESS_DELAY_MS = 900;

// Che giữa email khi nhắc lại trên màn OTP/reset (owner yêu cầu 09-11): giữ tối đa
// 3 ký tự đầu của local part + "***" — đủ nhận ra là tài khoản mình mà không lộ
// nguyên văn trên màn hình. Local part quá ngắn thì che gần hết.
function maskEmail(email: string): string {
  const at = email.indexOf('@');
  if (at < 1 || at === email.length - 1) return email;
  const local = email.slice(0, at);
  const keep = local.length >= 6 ? 3 : local.length >= 3 ? 1 : 0;
  return `${local.slice(0, keep)}***@${email.slice(at + 1)}`;
}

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
  rate_limited: 'Bạn thử quá nhiều lần. Vui lòng đợi 15 phút rồi thử lại.',
  account_locked: 'Tài khoản đã bị khóa. Vui lòng liên hệ hỗ trợ.',
};

type ActionResult = { message?: string; error?: string; redirect?: string };

async function postEmailAction(action: string, body: Record<string, unknown>): Promise<ActionResult> {
  const response = await fetch(`/api/auth/email/${action}`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const result = (await response.json().catch(() => ({}))) as ActionResult;
  if (!response.ok) {
    // .code = mã máy trong envelope (ADR-037) để UI phân nhánh theo loại lỗi
    const error = new Error(result.message ?? result.error ?? 'Không thể hoàn tất yêu cầu.') as Error & { code?: string };
    error.code = result.error;
    throw error;
  }
  return result;
}

// Ô nhập (ADR-154): nền card viền hairline, icon trái, focus ring brand indigo.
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
        <label htmlFor={id} className="text-[13px] font-medium text-foreground">
          {label}
        </label>
        {hint}
      </div>
      {children}
    </div>
  );
}

export default function AuthScreen({ redirectTo, initialMode, token, authError }: Props) {
  // Link đặt lại mật khẩu kiểu cũ (?mode=reset&token=…) đã ngừng dùng (ADR-186) —
  // đưa về bước nhập email để nhận mã mới.
  const staleResetLink = initialMode === 'reset' && token !== '';
  const validMode = staleResetLink
    ? 'forgot'
    : (URL_MODES as string[]).includes(initialMode) ? initialMode as Mode : 'login';
  const [mode, setMode] = useState<Mode>(validMode);
  // Bước OTP đang phục vụ luồng nào: đăng ký (verify-otp → vào app) hay quên mật
  // khẩu (check-otp → sang màn đặt mật khẩu mới) — ADR-186
  const [otpFlow, setOtpFlow] = useState<'register' | 'forgot'>('register');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [code, setCode] = useState('');
  const [resendIn, setResendIn] = useState(0);
  const [showPass, setShowPass] = useState(false);
  // Consent đăng ký (ADR-201): opt-in chủ động — KHÔNG tick sẵn (Điều 5 NĐ 13),
  // chưa tick thì khóa nút "Đăng ký tài khoản"
  const [consented, setConsented] = useState(false);
  const [busy, setBusy] = useState(false);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  // ADR-202: feedback OTP — mã đúng chạy animation viền xanh xong MỚI chuyển
  // tiếp/navigate; mỗi lần sai tăng nonce để OtpCodeInput retrigger rung
  const [otpOk, setOtpOk] = useState(false);
  const [otpErrorNonce, setOtpErrorNonce] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  // Optimistic mặc định TRUE để SSR render nút passkey (window chưa có lúc SSR);
  // effect ẩn nút nếu trình duyệt thật sự không hỗ trợ WebAuthn.
  const [passkeySupported, setPasskeySupported] = useState(true);
  useEffect(() => {
    if (!window.PublicKeyCredential) setPasskeySupported(false);
  }, []);
  const [error, setError] = useState(
    staleResetLink
      ? 'Liên kết đặt lại mật khẩu cũ không còn hiệu lực. Nhập email để nhận mã khôi phục mới.'
      : ERROR_MESSAGES[authError] ?? (authError ? 'Không thể đăng nhập. Hãy thử lại.' : ''),
  );
  const [notice, setNotice] = useState(authError === 'password_reset' ? 'Mật khẩu đã được cập nhật. Bạn có thể đăng nhập.' : '');

  // Đếm ngược "Gửi lại mã"
  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = window.setTimeout(() => setResendIn((seconds) => seconds - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [resendIn]);

  // Bước xác minh đăng ký: nhập đủ 6 số là tự gửi (sửa 1 số sau khi sai cũng tự gửi lại)
  useEffect(() => {
    if (mode === 'otp' && code.length === OTP_LENGTH) formRef.current?.requestSubmit();
  }, [code, mode]);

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
    setFieldErrors({});
    setError('');
    setNotice('');
    setPassword('');
    setCode('');
    setOtpOk(false);
  };

  // ADR-202: chờ sóng glow xanh chạy hết 6 ô (delay cuối 5×55ms + 360ms) rồi mới
  // chuyển tiếp — người dùng thấy mã ĐÚNG được xác nhận trước khi màn hình đổi
  const otpSuccessPause = () => new Promise((resolve) => setTimeout(resolve, OTP_SUCCESS_DELAY_MS));

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (mode === 'login') {
        const result = await postEmailAction('login', { email, password, redirect: redirectTo });
        if (result.redirect) {
          window.location.assign(result.redirect);
          return;
        }
      } else if (mode === 'otp') {
        if (otpFlow === 'register') {
          // verify-otp gửi kèm mật khẩu vừa đặt: mật khẩu chốt theo người nhập đúng mã (ADR-186)
          const result = await postEmailAction('verify-otp', { email, code, password, redirect: redirectTo });
          if (result.redirect) {
            setOtpOk(true);
            await otpSuccessPause();
            window.location.assign(result.redirect);
            return;
          }
        } else {
          // Quên mật khẩu: mã phải hợp lệ (server kiểm, KHÔNG tiêu thụ) mới sang
          // màn đặt mật khẩu mới — owner yêu cầu tách bước (ADR-186 bổ sung)
          await postEmailAction('check-otp', { email, code });
          setOtpOk(true);
          await otpSuccessPause();
          setOtpOk(false);
          setMode('reset');
        }
      } else if (mode === 'register' || mode === 'forgot') {
        await postEmailAction(mode, mode === 'register' ? { email, password } : { email });
        // Đã gửi mã → sang MÀN CHỈ CÓ Ô OTP (cả 2 luồng); reset chỉ nhập mật khẩu sau này
        setOtpFlow(mode);
        setCode('');
        setResendIn(RESEND_COOLDOWN_SECONDS);
        if (mode === 'forgot') setPassword('');
        setMode('otp');
      } else {
        try {
          const result = await postEmailAction('reset', { email, code, password });
          setNotice(result.message ?? 'Đã cập nhật mật khẩu.');
          setMode('login');
          setPassword('');
          setCode('');
          setOtpOk(false);
          window.history.replaceState(null, '', '/login');
        } catch (caught) {
          // Mã hết hạn/dùng rồi sau khi đã qua cửa kiểm → quay về màn mã để gửi lại
          if (caught instanceof Error && (caught as Error & { code?: string }).code === 'invalid_code') {
            setOtpOk(false);
            setMode('otp');
            setCode('');
            setPassword('');
            setError('Mã đã hết hạn hoặc đã dùng. Hãy gửi lại mã.');
            setOtpErrorNonce((nonce) => nonce + 1);
            return;
          }
          throw caught;
        }
      }
    } catch (caught) {
      // ADR-202: đang ở màn OTP mà sai mã → rung dãy ô
      if (mode === 'otp') setOtpErrorNonce((nonce) => nonce + 1);
      setError(caught instanceof Error ? caught.message : 'Không thể kết nối. Hãy thử lại.');
    } finally {
      setBusy(false);
    }
  };

  // Gửi lại mã: đăng ký gọi lại register (server gửi mã mới cho tài khoản chưa xác minh),
  // quên mật khẩu gọi lại forgot — mã cũ mất hiệu lực ngay.
  const resendCode = async () => {
    if (busy || resendIn > 0) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await postEmailAction(otpFlow === 'register' ? 'register' : 'forgot', otpFlow === 'register' ? { email, password } : { email });
      setCode('');
      setResendIn(RESEND_COOLDOWN_SECONDS);
      setNotice('Đã gửi mã mới — mã trước đó không còn dùng được.');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Không thể kết nối. Hãy thử lại.');
    } finally {
      setBusy(false);
    }
  };

  const oauthQuery = `?redirect=${encodeURIComponent(redirectTo)}`;
  const needsCode = mode === 'otp';
  // Màn OTP và màn mật khẩu mới đều KHÔNG hiện ô email — email chỉ nhập ở bước đầu
  const showEmail = mode === 'login' || mode === 'register' || mode === 'forgot';
  const showPassword = mode === 'login' || mode === 'register' || mode === 'reset';
  const formTitle = {
    login: 'Chào mừng trở lại',
    register: 'Tạo tài khoản',
    otp: 'Nhập mã xác minh',
    forgot: 'Khôi phục mật khẩu',
    reset: 'Đặt mật khẩu mới',
  }[mode];
  const formDesc = {
    // Login + Register không còn dòng mô tả (owner gỡ 09-11) — các màn khác giữ
    login: '',
    register: '',
    otp: (
      <>
        Nhập mã 6 số vừa gửi đến <strong className="font-semibold text-foreground">{maskEmail(email)}</strong>.
      </>
    ),
    forgot: 'Nhập email đã đăng ký, chúng tôi sẽ gửi mã khôi phục 6 số.',
    reset: (
      <>
        Mã đã được xác nhận. Đặt mật khẩu mới cho <strong className="font-semibold text-foreground">{maskEmail(email)}</strong>.
      </>
    ),
  }[mode];
  const submitLabel = {
    login: 'Đăng nhập',
    register: 'Đăng ký tài khoản',
    otp: 'Xác minh & tiếp tục',
    forgot: 'Gửi mã khôi phục',
    reset: 'Cập nhật mật khẩu',
  }[mode];
  const resendLabel = resendIn > 0 ? `Gửi lại mã sau ${resendIn}s` : 'Gửi lại mã';
  const inputShell =
    'flex items-center gap-2.5 rounded-xl border border-input bg-card px-3.5 py-3 transition-all focus-within:border-indigo-400 focus-within:bg-card focus-within:ring-2 focus-within:ring-indigo-500/25';
  const inputCore =
    'w-full min-w-0 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground/60';

  return (
    // Panel form (ADR-154): mobile flush trên canvas (#12) — chỉ lg trở lên mới là
    // cột phải của layout chia đôi (aside trái do login.astro dựng).
    <section className="relative flex w-full flex-1 flex-col px-5 pb-10 pt-[calc(max(env(safe-area-inset-top),1rem)+4rem)] md:px-8 lg:max-w-[480px] lg:flex-none lg:justify-center lg:pb-12 lg:pt-12">
      {/* Logo mobile ghim đầu trang (owner 09-11) — absolute. Mobile form TOP-ALIGN
          (bỏ justify-center): đổi tab / hiện lỗi / bàn phím iOS mở-đóng làm khối
          căn giữa "nhích" lên-xuống; lg vẫn căn giữa + ẩn logo (aside có riêng) */}
      <a href="/" className="absolute left-5 top-[max(env(safe-area-inset-top),1rem)] z-10 flex items-center gap-2.5 md:left-8 lg:hidden" aria-label="Việc Nhanh AI — Trang chủ">
        <LogoMarkIcon className="size-8 shrink-0" />
        <span className="flex flex-col leading-none">
          <span className="block text-[17px] font-semibold tracking-tight">Việc Nhanh<span className="ml-[0.12em] text-[1.25em] font-extrabold leading-none text-primary">AI</span></span>
          <span className="mt-0.5 block text-[11px] font-medium text-muted-foreground">Ví hồ sơ nghề nghiệp</span>
        </span>
      </a>

      {mode === 'forgot' && (
        <button
          type="button"
          onClick={() => switchMode('login')}
          className="mb-5 inline-flex w-fit items-center gap-1.5 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeftIcon className="size-3.5" aria-hidden="true" />
          Quay lại đăng nhập
        </button>
      )}
      {mode === 'otp' && (
        <button
          type="button"
          onClick={() => switchMode(otpFlow === 'register' ? 'register' : 'forgot')}
          className="mb-5 inline-flex w-fit items-center gap-1.5 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeftIcon className="size-3.5" aria-hidden="true" />
          Dùng email khác
        </button>
      )}
      {mode === 'reset' && (
        <button
          type="button"
          onClick={() => {
            // Quay lại màn mã (đổi mã / gửi lại); email giữ nguyên
            setMode('otp');
            setError('');
            setNotice('');
            setPassword('');
            setCode('');
          }}
          className="mb-5 inline-flex w-fit items-center gap-1.5 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeftIcon className="size-3.5" aria-hidden="true" />
          Nhập lại mã
        </button>
      )}

      <div className="mb-7 text-center">
        <h1 className="mb-1.5 text-[26px] font-bold leading-8 tracking-[-0.025em]">{formTitle}</h1>
        {formDesc ? <p className="text-[14px] leading-6 text-muted-foreground">{formDesc}</p> : null}
      </div>

      {/* Tabs Đăng nhập / Tạo tài khoản — chỉ ở 2 mode chính, pill active đen (khớp landing) */}
      {(mode === 'login' || mode === 'register') && (
        <div className="mb-6 flex rounded-full bg-muted p-1" role="tablist" aria-label="Chế độ xác thực">
          {(['login', 'register'] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              onClick={() => switchMode(m)}
              className={`flex-1 rounded-full px-3 py-2 text-center text-[13px] font-medium transition-all ${
                mode === m
                  ? 'bg-foreground text-card shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {m === 'login' ? 'Đăng nhập' : 'Tạo tài khoản'}
            </button>
          ))}
        </div>
      )}

      <form ref={formRef} onSubmit={submit} aria-busy={busy} className="flex flex-col gap-4">
        {showEmail && (
          <Field id="auth-email" label="Email">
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
                onBlur={(event) => setFieldErrors((current) => ({
                  ...current,
                  email: !event.target.value.trim()
                    ? 'Nhập địa chỉ email để tiếp tục.'
                    : !event.target.validity.valid
                      ? 'Kiểm tra định dạng email, ví dụ ten@domain.com.'
                      : undefined,
                }))}
                aria-invalid={Boolean(fieldErrors.email)}
                aria-describedby={fieldErrors.email ? 'auth-email-error' : undefined}
                disabled={busy}
                className={inputCore}
                placeholder="ban@email.com"
              />
            </div>
            {fieldErrors.email ? <p id="auth-email-error" className="text-[12px] leading-5 text-destructive">{fieldErrors.email}</p> : null}
          </Field>
        )}

        {needsCode && (
          <Field
            id="auth-code"
            label="Mã xác minh"
            hint={
              <button
                type="button"
                onClick={resendCode}
                disabled={busy || resendIn > 0}
                className="text-[13px] font-medium text-indigo-600 tabular-nums transition-colors hover:text-indigo-500 disabled:cursor-not-allowed disabled:text-muted-foreground"
              >
                {resendLabel}
              </button>
            }
          >
            <OtpCodeInput
              id="auth-code"
              value={code}
              onChange={(next) => {
                setCode(next);
                if (error) setError(''); // đang sửa mã → bỏ báo lỗi cũ
              }}
              readOnly={busy}
              autoFocus
              invalid={Boolean(error)}
              success={otpOk}
              errorNonce={otpErrorNonce}
            />
          </Field>
        )}

        {showPassword && (
          <Field
            id="auth-password"
            label={mode === 'reset' ? 'Mật khẩu mới' : 'Mật khẩu'}

            hint={
              mode === 'login' ? (
                <button
                  type="button"
                  onClick={() => switchMode('forgot')}
                  className="-my-3 inline-flex items-center py-3 text-[13px] font-medium text-indigo-600 transition-colors hover:text-indigo-500 md:my-0 md:py-0"
                >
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
                minLength={mode === 'login' ? 1 : 8}
                maxLength={128}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                onBlur={(event) => setFieldErrors((current) => ({
                  ...current,
                  password: !event.target.value
                    ? 'Nhập mật khẩu để tiếp tục.'
                    : event.target.value.length < 8 && mode !== 'login'
                      ? 'Dùng ít nhất 8 ký tự cho mật khẩu.'
                      : undefined,
                }))}
                aria-invalid={Boolean(fieldErrors.password)}
                aria-describedby={fieldErrors.password ? 'auth-password-error' : (mode === 'register' || mode === 'reset') ? 'auth-password-hint' : undefined}
                disabled={busy}
                className={`${inputCore} tracking-widest`}
                placeholder={mode === 'login' ? '••••••••••••' : 'Ít nhất 8 ký tự'}
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                aria-label={showPass ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                className="flex min-h-11 min-w-11 shrink-0 items-center justify-center text-muted-foreground transition-colors hover:text-foreground md:min-h-9 md:min-w-9"
              >
                {showPass ? <EyeOffIcon className="size-4" aria-hidden="true" /> : <EyeIcon className="size-4" aria-hidden="true" />}
              </button>
            </div>
            {(mode === 'register' || mode === 'reset') && (
              <p id="auth-password-hint" className="text-[12px] leading-5 text-muted-foreground">Tối thiểu 8 ký tự — dùng cụm dài dễ nhớ an toàn hơn ký tự ngẫu nhiên.</p>
            )}
            {fieldErrors.password ? <p id="auth-password-error" className="text-[12px] leading-5 text-destructive">{fieldErrors.password}</p> : null}
          </Field>
        )}

        {error && (
          <p role="alert" className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-3 text-[13px] leading-5 text-destructive">
            <TriangleAlertIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="flex gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-[13px] leading-5 text-emerald-900">
            <CheckIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            {notice}
          </p>
        )}

        <Button
          type="submit"
          disabled={busy || (mode === 'otp' && code.length !== OTP_LENGTH) || (mode === 'register' && !consented)}
          className="h-12 w-full gap-2 rounded-full bg-foreground text-[14px] font-semibold text-card shadow-md transition-all hover:opacity-85 active:scale-[0.99] disabled:opacity-60"
        >
          {busy ? <Loader2Icon className="size-4 animate-spin" aria-hidden="true" /> : null}
          <span>{busy ? 'Đang xử lý…' : submitLabel}</span>
        </Button>
      </form>

      {/* Consent đăng ký (ADR-201): dòng đồng ý kiểu inline thay dialog/link rời
          form — checkbox tròn + link /privacy mở tab mới để không mất state form.
          Các mode còn lại KHÔNG hiển thị dòng chính sách (owner yêu cầu gỡ). */}
      {mode === 'register' && (
        <label className="mt-4 flex cursor-pointer items-start gap-2.5 py-0.5">
          <span className="relative mt-px grid shrink-0 place-items-center">
            <input
              type="checkbox"
              checked={consented}
              onChange={(event) => setConsented(event.target.checked)}
              className="peer size-5 cursor-pointer appearance-none rounded-full border-2 border-input bg-card transition-colors checked:border-indigo-600 checked:bg-indigo-600"
              aria-label="Đồng ý với Điều khoản sử dụng và Chính sách bảo vệ dữ liệu cá nhân của Việc Nhanh AI"
            />
            <CheckIcon
              className="pointer-events-none absolute size-3.5 text-white opacity-0 transition-opacity peer-checked:opacity-100"
              aria-hidden="true"
            />
          </span>
          <span className="text-[12.5px] leading-5 text-muted-foreground">
            Tôi đồng ý với{" "}
            <a
              href="/terms"
              target="_blank"
              rel="noopener"
              className="font-medium text-indigo-600 underline underline-offset-2 hover:text-indigo-500"
            >
              Điều khoản sử dụng
            </a>{" "}
            và{" "}
            <a
              href="/privacy"
              target="_blank"
              rel="noopener"
              className="font-medium text-indigo-600 underline underline-offset-2 hover:text-indigo-500"
            >
              Chính sách bảo vệ dữ liệu cá nhân
            </a>{" "}
            của Việc Nhanh AI.
          </span>
        </label>
      )}

      {mode === 'login' && (
        <>
          <div className="relative my-7 flex items-center justify-center">
            <div className="absolute inset-0 flex items-center" aria-hidden="true">
              <div className="h-px w-full bg-border" />
            </div>
            <span className="relative bg-card px-3 text-[12px] font-medium text-muted-foreground">hoặc tiếp tục với</span>
          </div>
          <div role="group" aria-label="Đăng nhập với nhà cung cấp khác" className="grid grid-cols-3 gap-2.5">
            <a
              href={`/api/auth/login${oauthQuery}`}
              className="flex items-center justify-center gap-2 rounded-full border border-input bg-card px-3 py-2.5 text-[13px] font-medium text-foreground transition-all hover:border-foreground/40 hover:bg-muted/50 active:scale-[0.98]"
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
              className="flex items-center justify-center gap-2 rounded-full border border-input bg-card px-3 py-2.5 text-[13px] font-medium text-foreground transition-all hover:border-foreground/40 hover:bg-muted/50 active:scale-[0.98]"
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
                className="flex items-center justify-center gap-2 rounded-full border border-input bg-card px-3 py-2.5 text-[13px] font-medium text-foreground transition-all hover:border-foreground/40 hover:bg-muted/50 active:scale-[0.98] disabled:opacity-60"
              >
                {passkeyBusy ? <Loader2Icon className="size-4 shrink-0 animate-spin" aria-hidden="true" /> : <KeyRoundIcon className="size-4 shrink-0" aria-hidden="true" />}
                <span className="truncate">{passkeyBusy ? 'Đang xác thực…' : 'Passkey'}</span>
              </button>
            )}
          </div>
        </>
      )}

      <p className="mt-9 text-center text-[12px] text-muted-foreground">
        © 2026 Việc Nhanh AI · Bảo mật hồ sơ tại chỗ
      </p>
    </section>
  );
}
