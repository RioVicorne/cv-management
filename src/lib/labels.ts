// Nhãn hiển thị nguồn job — một nguồn sự thật duy nhất cho mọi trang/API
// (trước đây bị nhân bản ở dashboard, /jobs và /jobs/[id]).
export const SOURCE_LABELS: Record<string, string> = {
  freelancer: 'Freelancer.com',
  vlance: 'vLance',
  remoteok: 'RemoteOK',
  remotive: 'Remotive',
  manual: 'Thủ công',
};

export function sourceLabel(source: string): string {
  return SOURCE_LABELS[source] ?? source;
}

/** Dải ngân sách job dạng mono — "$2.500 – $3.500" / "45.000.000 ₫"; null nếu job không có. */
export function formatBudget(
  min: number | null,
  max: number | null,
  currency: string | null
): string | null {
  if (min == null && max == null) return null;
  const cur = currency ?? 'USD';
  const tryFormat = (value: number): string => {
    try {
      return new Intl.NumberFormat('vi-VN', {
        style: 'currency',
        currency: cur,
        maximumFractionDigits: 0,
      }).format(value);
    } catch {
      return `${new Intl.NumberFormat('vi-VN').format(value)} ${cur}`;
    }
  };
  if (min != null && max != null && min !== max) return `${tryFormat(min)} – ${tryFormat(max)}`;
  return tryFormat(min ?? max!);
}
