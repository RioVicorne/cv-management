import { useState, type ClipboardEvent, type SyntheticEvent } from 'react';

export const OTP_LENGTH = 6;

interface Props {
  id: string;
  value: string;
  onChange: (value: string) => void;
  // readOnly chứ không disabled khi đang gửi: disabled làm ô mất focus, báo sai mã
  // xong người dùng phải chạm lại mới sửa được
  readOnly?: boolean;
  autoFocus?: boolean;
  invalid?: boolean;
  describedBy?: string;
}

// Ô nhập mã OTP 6 số (ADR-186): MỘT <input> thật trong suốt phủ lên 6 ô hiển thị.
// Gõ, xóa, dán cả mã, autofill one-time-code và bàn phím ảo Android (keydown không
// có key) đều chạy tự nhiên vì trình duyệt chỉ thấy một ô — 6 ô chỉ là lớp vẽ, ô
// "đang chờ" = vị trí số kế tiếp. Con trỏ luôn ghim cuối chuỗi để khớp lớp vẽ.
export default function OtpCodeInput({ id, value, onChange, readOnly, autoFocus, invalid, describedBy }: Props) {
  const [focused, setFocused] = useState(false);
  const activeIndex = Math.min(value.length, OTP_LENGTH - 1);

  const pinCaret = (event: SyntheticEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const end = input.value.length;
    if (input.selectionStart !== end || input.selectionEnd !== end) input.setSelectionRange(end, end);
  };

  // Dán luôn thay cả mã (kể cả khi đã đủ 6 số) — chỉ giữ chữ số
  const handlePaste = (event: ClipboardEvent<HTMLInputElement>) => {
    if (readOnly) return;
    const digits = event.clipboardData.getData('text').replace(/\D/g, '').slice(0, OTP_LENGTH);
    if (!digits) return;
    event.preventDefault();
    onChange(digits);
  };

  const boxes = Array.from({ length: OTP_LENGTH }, (_, index) => {
    const digit = value[index] ?? '';
    const active = focused && index === activeIndex;
    const tone = active
      ? 'border-indigo-400 ring-2 ring-indigo-500/25 dark:border-indigo-500/60'
      : invalid
        ? 'border-destructive/50'
        : digit
          ? 'border-foreground/25'
          : 'border-input';
    return { index, digit, showCaret: active && !digit, className: `flex h-12 items-center justify-center rounded-xl border bg-card text-xl font-semibold tabular-nums text-foreground transition-all sm:h-14 ${tone}` };
  });

  return (
    <div className="relative">
      <div className="grid grid-cols-6 gap-2" aria-hidden="true">
        {boxes.map((box) => (
          <div key={box.index} className={box.className}>
            {box.digit}
            {box.showCaret && <span className="h-6 w-px animate-pulse bg-foreground" />}
          </div>
        ))}
      </div>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]*"
        maxLength={OTP_LENGTH}
        value={value}
        onChange={(event) => onChange(event.target.value.replace(/\D/g, '').slice(0, OTP_LENGTH))}
        onPaste={handlePaste}
        onFocus={(event) => {
          setFocused(true);
          pinCaret(event);
        }}
        onBlur={() => setFocused(false)}
        onSelect={pinCaret}
        readOnly={readOnly}
        autoFocus={autoFocus}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        // text-base (16px) để iOS không tự zoom khi focus; chữ + caret trong suốt — lớp vẽ lo hiển thị
        className="absolute inset-0 h-full w-full cursor-text bg-transparent text-base text-transparent caret-transparent outline-none selection:bg-transparent"
      />
    </div>
  );
}
