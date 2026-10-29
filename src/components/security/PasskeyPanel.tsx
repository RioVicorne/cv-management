import {
  FingerprintIcon,
  KeyRoundIcon,
  LaptopIcon,
  ScanFaceIcon,
  ShieldCheckIcon,
  UsbIcon,
} from 'lucide-react';
import PasskeyManager from '@/components/wallet/PasskeyManager';
import type { PasskeyItem } from '@/components/security/types';

// Panel chi tiết Passkey dùng chung (ADR-115; restyle Modern Minimal SaaS
// ADR-117): header gọn (icon tile + mô tả + badge Khuyến nghị), vùng chính =
// PasskeyManager (empty state / danh sách / nhóm thêm), vùng phụ = thiết bị
// hỗ trợ + thông tin FIDO2 (không lặp). Trang /security bọc trong section card
// riêng; modal Cài đặt render thẳng. onChange (tuỳ chọn): có thì sau thêm/xóa
// PasskeyManager refetch thay vì reload (giữ ngữ cảnh modal).
interface PasskeyPanelProps {
  passkeys: PasskeyItem[];
  onChange?: () => void;
}

// Nhãn trình bày phương thức xác thực phổ biến — CHỈ là thông tin tham khảo
// (tùy thiết bị/trình duyệt đang dùng), không phải xác nhận thiết bị hiện tại.
const SUPPORTED_METHODS = [
  { label: 'Touch ID', icon: FingerprintIcon },
  { label: 'Face ID', icon: ScanFaceIcon },
  { label: 'Windows Hello', icon: LaptopIcon },
  { label: 'YubiKey', icon: UsbIcon },
  { label: 'Mã PIN / Ảnh khóa', icon: KeyRoundIcon },
];

export default function PasskeyPanel({ passkeys, onChange }: PasskeyPanelProps) {
  return (
    <div className="flex min-w-0 flex-col gap-5">
      {/* Header — không chiếm nhiều chiều cao: 1 hàng icon + tiêu đề + mô tả, badge phải */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
            <FingerprintIcon className="size-5" aria-hidden="true" />
          </span>
          <div className="flex flex-col">
            <h2 id="passkey-heading" className="text-lg leading-tight font-semibold">
              Passkey
            </h2>
            <p className="text-[13px] text-muted-foreground">Đăng nhập an toàn bằng sinh trắc học hoặc khóa bảo mật.</p>
          </div>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-600/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-300">
          <ShieldCheckIcon className="size-3.5" aria-hidden="true" />
          Khuyến nghị
        </span>
      </div>

      {/* Vùng chính (trạng thái + danh sách + thêm) và vùng phụ (hướng dẫn) */}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_240px]">
        <PasskeyManager passkeys={passkeys} onChange={onChange} />

        <aside className="flex min-w-0 flex-col gap-5 lg:border-l lg:border-border lg:pl-5">
          <div className="flex flex-col gap-2">
            <p className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">Thiết bị hỗ trợ</p>
            <div className="flex flex-wrap gap-1.5">
              {SUPPORTED_METHODS.map((method) => {
                const Icon = method.icon;
                return (
                  <span
                    key={method.label}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-muted/40 px-2.5 py-1.5 text-[12px] font-medium text-foreground"
                  >
                    <Icon className="size-3.5 text-muted-foreground" aria-hidden="true" />
                    {method.label}
                  </span>
                );
              })}
            </div>
            <p className="text-[11px] leading-4 text-muted-foreground">Tùy thiết bị và trình duyệt bạn đang dùng.</p>
          </div>

          <div className="flex items-start gap-2.5 rounded-xl bg-muted/40 p-3">
            <ShieldCheckIcon className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            <div className="flex flex-col gap-1 text-[12px] leading-5">
              <p className="font-medium text-foreground">Chuẩn FIDO2 / WebAuthn</p>
              <p className="text-muted-foreground">
                Chống giả mạo (phishing). Mỗi Passkey gắn với tên miền này — không dùng chéo môi trường.
              </p>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
