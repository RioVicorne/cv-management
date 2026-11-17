import { useRef, useState } from 'react';
import { FileUpIcon, Loader2Icon } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';

// ADR-049: nhập CV có sẵn (pdf/docx/txt) → LLM tách thành giấy tờ ví. Chỉ điền
// phần còn trống — không đè dữ liệu user đã điền. Một call LLM bulk (~10–30s).
const MAX_FILE_MB = 5;

export default function WalletImportCv() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const pick = () => {
    if (!busy) inputRef.current?.click();
  };

  const onFile = async () => {
    const file = inputRef.current?.files?.[0];
    if (!file || busy) return;
    if (file.size > MAX_FILE_MB * 1024 * 1024) {
      toast.error(`File quá lớn — tối đa ${MAX_FILE_MB}MB.`);
      if (inputRef.current) inputRef.current.value = '';
      return;
    }
    setBusy(true);
    try {
      const body = new FormData();
      body.append('file', file);
      const res = await fetch('/api/wallet/import', {
        method: 'POST',
        credentials: 'same-origin',
        body,
      });
      const data = (await res.json()) as {
        ok?: boolean;
        imported?: Record<string, number>;
        skipped?: string[];
        message?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) throw new Error(data.message ?? data.error ?? `Lỗi ${res.status}`);
      const total = Object.values(data.imported ?? {}).reduce((sum, n) => sum + n, 0);
      if (total === 0) {
        toast.info('Ví đã có đủ các mục — không có gì mới được thêm từ file này.', {
          description: data.skipped?.slice(0, 3).join(' · '),
        });
      } else {
        const summary = Object.entries(data.imported ?? {})
          .map(([label, n]) => `${n} ${label}`)
          .join(', ');
        toast.success(`Đã nhập vào ví: ${summary}.`);
        window.location.reload();
      }
    } catch (err) {
      toast.error(`Nhập CV thất bại: ${(err as Error).message}`);
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
        onChange={onFile}
      />
      {/* UX-03 (audit run-4): nút nhập CV là hành động onboarding #1 của Ví —
          variant filled primary, full-width, nổi nhất khu vực này (trước đây là
          nút outline mảnh yếu hơn cả tab đang chọn). */}
      <Button
        type="button"
        variant="default"
        onClick={pick}
        disabled={busy}
        className="h-auto w-full gap-2.5 rounded-lg px-4 py-3 text-left min-h-11"
      >
        {busy ? (
          <Loader2Icon className="size-[18px] shrink-0 animate-spin text-primary-foreground/80" aria-hidden="true" />
        ) : (
          <FileUpIcon className="size-[18px] shrink-0 text-primary-foreground/80" aria-hidden="true" />
        )}
        <span className="flex flex-col leading-tight">
          <span className="text-sm font-semibold">Nhập từ file CV</span>
          <span className="text-[11px] font-normal text-primary-foreground/75">
            {busy ? 'Đang tách CV… 10–30 giây' : 'AI phân tích & trích xuất'}
          </span>
        </span>
      </Button>
    </>
  );
}
