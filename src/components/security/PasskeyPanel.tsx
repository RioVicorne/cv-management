import {
  FingerprintIcon,
  KeyRoundIcon,
  LaptopIcon,
  ScanFaceIcon,
  UsbIcon,
} from 'lucide-react';
import PasskeyManager from '@/components/wallet/PasskeyManager';
import type { PasskeyItem } from '@/components/security/types';

// Panel chi tiết Passkey dùng chung (ADR-115): trang /security bọc trong section
// card riêng; modal Cài đặt render thẳng — nội dung giống hệt, một nguồn duy nhất.
// onChange (tuỳ chọn): có thì sau thêm/xóa PasskeyManager refetch thay vì reload
// (giữ ngữ cảnh modal); trang không truyền → giữ hành vi reload như trước.
interface PasskeyPanelProps {
  passkeys: PasskeyItem[];
  onChange?: () => void;
}

export default function PasskeyPanel({ passkeys, onChange }: PasskeyPanelProps) {
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <div className="flex items-center gap-2.5">
          <span className="grid size-8 shrink-0 place-items-center rounded bg-muted text-foreground">
            <FingerprintIcon className="size-5" aria-hidden="true" />
          </span>
          <span className="flex flex-col">
            <h2 id="passkey-heading" className="text-lg font-semibold leading-6">
              Passkey
            </h2>
            <span className="text-[11px] text-muted-foreground">FIDO2 / WebAuthn · chống phishing</span>
          </span>
        </div>
        <span className="folio-stamp stamp-success font-bold">[Khuyên dùng]</span>
      </div>

      {/* Chips sinh trắc học được hỗ trợ — visual thay đoạn giới thiệu */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-muted/40 px-2.5 py-1.5 text-[12px] font-medium text-foreground">
          <FingerprintIcon className="size-3.5 text-muted-foreground" aria-hidden="true" />
          Touch ID
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-muted/40 px-2.5 py-1.5 text-[12px] font-medium text-foreground">
          <ScanFaceIcon className="size-3.5 text-muted-foreground" aria-hidden="true" />
          Face ID
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-muted/40 px-2.5 py-1.5 text-[12px] font-medium text-foreground">
          <LaptopIcon className="size-3.5 text-muted-foreground" aria-hidden="true" />
          Windows Hello
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-muted/40 px-2.5 py-1.5 text-[12px] font-medium text-foreground">
          <UsbIcon className="size-3.5 text-muted-foreground" aria-hidden="true" />
          YubiKey
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-muted/40 px-2.5 py-1.5 text-[12px] font-medium text-foreground">
          <KeyRoundIcon className="size-3.5 text-muted-foreground" aria-hidden="true" />
          Mã PIN / Ảnh khóa
        </span>
      </div>

      <PasskeyManager passkeys={passkeys} onChange={onChange} />
    </>
  );
}
