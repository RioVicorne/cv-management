import { useEffect, useState } from 'react';
import { CheckIcon } from 'lucide-react';
import { Checkbox } from 'radix-ui';

// Checkbox chọn 1 vị trí cho batch tailor (ADR-044). Mỗi dòng match một island;
// lựa chọn được phát qua CustomEvent 'batch-select' cho BatchApplyBar gom lại.
// 'batch-clear' (bỏ tất cả) và 'batch-select-ready' (chọn lại từ đầu — dùng cho
// nút "Chọn tất cả đủ điều kiện" sau khi trạng thái reset) được lắng nghe để
// đồng bộ trạng thái tick của chính nó.
interface SelectCheckboxProps {
  jobId: string;
  title: string;
  applyUrl: string | null;
  ready: boolean;
}

export default function SelectCheckbox({ jobId, title, applyUrl, ready }: SelectCheckboxProps) {
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    const onClear = () => setChecked(false);
    window.addEventListener('batch-clear', onClear);
    return () => window.removeEventListener('batch-clear', onClear);
  }, []);

  return (
    // Ô vuông 16px + vùng chạm 44px trong suốt (chính button). Không dùng
    // ui/checkbox: CSS toàn cục ép mọi <button> ≥ 44px trên mobile nên viền/nền
    // nằm trên button sẽ kéo ô vuông thành 44px trống cạnh nút chính (ADR-349).
    <span className="relative grid size-4 shrink-0 place-items-center">
      <span aria-hidden="true" className="pointer-events-none absolute size-4 rounded-[4px] border border-input" />
      <Checkbox.Root
        aria-checked={checked}
        checked={checked}
        onCheckedChange={(value) => {
          const next = value === true;
          setChecked(next);
          window.dispatchEvent(
            new CustomEvent('batch-select', { detail: { jobId, title, applyUrl, checked: next } })
          );
        }}
        aria-label={`Chọn ${title} vào bộ CV`}
        className="absolute -inset-3.5 grid cursor-pointer place-items-center rounded-full outline-none"
      >
        <Checkbox.Indicator className="grid size-4 place-content-center rounded-[4px] border border-primary bg-primary text-primary-foreground">
          <CheckIcon className="size-3.5" />
        </Checkbox.Indicator>
      </Checkbox.Root>
    </span>
  );
}
