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

/** Dải ngân sách job dạng mono — "$2.500 – $3.500" / "45.000.000 ₫"; null nếu job không có.
 *  Giá trị 0 một số nguồn gửi khi không công bố lương → coi như KHÔNG có (ADR-180),
 *  tránh hiển thị "0 US" gây hiểu lầm (UX audit 11-03). */
export function formatBudget(
  min: number | null,
  max: number | null,
  currency: string | null
): string | null {
  const lo = min != null && min > 0 ? min : null;
  const hi = max != null && max > 0 ? max : null;
  if (lo == null && hi == null) return null;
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
  if (lo != null && hi != null && lo !== hi) return `${tryFormat(lo)} – ${tryFormat(hi)}`;
  return tryFormat(lo ?? hi!);
}

/** Viết hoa chữ đầu MỖI từ lowercase trong nhãn kỹ năng từ JD (ADR-180) —
 *  "react native" → "React Native", nhưng giữ nguyên từ đã có hoa/thường lẫn
 *  ("iOS", "AWS", "node.js" → "Node.js" chỉ vì từ đó thuần lowercase).
 *  Dữ liệu gốc (matches JSON) không đổi — chỉ lớp hiển thị. */
export function formatSkillLabel(skill: string): string {
  return skill
    .split(' ')
    .map((word) => (word.length > 0 && word === word.toLowerCase() ? word.charAt(0).toUpperCase() + word.slice(1) : word))
    .join(' ');
}
