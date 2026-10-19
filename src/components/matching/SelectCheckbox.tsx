import { useEffect, useState } from 'react';
import { Checkbox } from '@/components/ui/checkbox';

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
    <Checkbox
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
    />
  );
}
