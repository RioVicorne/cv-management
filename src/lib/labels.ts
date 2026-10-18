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
