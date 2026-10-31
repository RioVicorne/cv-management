import { CircleIcon, KeyIcon } from 'lucide-react';
import ChangePasswordForm from '@/components/profile/ChangePasswordForm';

// Panel chi tiết Mật khẩu dùng chung (ADR-115): trang /security bọc trong section
// card riêng; modal Cài đặt render thẳng. onSuccess (tuỳ chọn): modal refetch dữ
// liệu sau khi đổi mật khẩu (phiên khác bị thu hồi — danh sách phiên cần tươi);
// trang không truyền → hành vi như trước.
interface PasswordPanelProps {
  hasPassword: boolean;
  oauthProviders: string[];
  onSuccess?: () => void;
  /** false = trang /security tự có header (ADR-130); modal giữ true. */
  showHeader?: boolean;
}

export default function PasswordPanel({ hasPassword, oauthProviders, onSuccess, showHeader = true }: PasswordPanelProps) {
  return (
    <>
      {showHeader && (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
            <KeyIcon className="size-5" aria-hidden="true" />
          </span>
          <div className="flex flex-col">
            <h2 id="password-heading" className="text-lg leading-tight font-semibold">
              Mật khẩu
            </h2>
            <p className="text-[13px] text-muted-foreground">{hasPassword ? 'Đổi mật khẩu đăng nhập email (PBKDF2-SHA256).' : 'Mật khẩu do nhà cung cấp OAuth quản lý.'}</p>
          </div>
        </div>
      </div>
      )}
      {hasPassword ? (
        <ChangePasswordForm onSuccess={onSuccess} />
      ) : (
        <div className="flex flex-col items-start gap-3 py-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="grid size-10 place-items-center rounded-lg border border-dashed border-border text-muted-foreground" title="Không dùng mật khẩu">
              <CircleIcon className="size-5" aria-hidden="true" />
            </span>
            <span className="text-[13px] leading-5 text-muted-foreground">
              Đăng nhập bằng {oauthProviders.map((p) => (p === 'github' ? 'GitHub' : 'Google')).join(' + ') || 'OAuth'} — mật khẩu do nhà cung cấp quản lý.
            </span>
          </div>
          <a href="/login?mode=forgot" className="text-[11px] text-muted-foreground underline decoration-dotted underline-offset-4 transition-colors hover:text-foreground">
            Cần khôi phục quyền truy cập?
          </a>
        </div>
      )}
    </>
  );
}
