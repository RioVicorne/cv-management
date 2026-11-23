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

// ─── Phân loại job (ADR-181) ──────────────────────────────────────────────────
// employment_type + category của bảng jobs (migration 0020). Chip NULL → ẩn,
// không render nhãn "null".

export const EMPLOYMENT_LABELS: Record<string, string> = {
  freelance: 'Freelance',
  full_time: 'Full-time',
  contract: 'Hợp đồng',
  part_time: 'Bán thời gian',
};

export function employmentLabel(type: string | null | undefined): string | null {
  if (!type) return null;
  return EMPLOYMENT_LABELS[type] ?? null;
}

/** Tab Freelance gộp cả contract: hình thức ngắn hạn, gần nhu cầu freelance (ADR-181). */
export const FREELANCE_EMPLOYMENT_TYPES = ['freelance', 'contract'] as const;
/** Tab Full-time: tin tuyển dụng chính thức (NULL coi như full-time — tin cũ/manual). */
export const FULLTIME_EMPLOYMENT_TYPES = ['full_time', 'part_time'] as const;

export function isFreelanceType(type: string | null | undefined): boolean {
  return type != null && (FREELANCE_EMPLOYMENT_TYPES as readonly string[]).includes(type);
}

export const CATEGORY_LABELS: Record<string, string> = {
  software: 'Phần mềm',
  ai_data: 'AI & Data',
  design: 'Thiết kế',
  marketing: 'Marketing',
  sales: 'Sales',
  support: 'Hỗ trợ khách hàng',
  finance: 'Tài chính',
  writing: 'Viết lách',
  ops_admin: 'Vận hành',
  product_pm: 'Product/PM',
  other: 'Khác',
};

export function categoryLabel(category: string | null | undefined): string | null {
  if (!category) return null;
  return CATEGORY_LABELS[category] ?? null;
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

/** Từ viết tắt giữ nguyên CHỮ HOA/toán tử khi nhãn kỹ năng từ JD chỉ là chữ thường
 *  (ADR-349: "api" → "API", "ios" → "iOS", ".net"/".Net" → ".NET"). Từ thường chỉ
 *  tra bảng khi thuần lowercase — từ đã có chữ hoa ("iOS", "Api") giữ nguyên theo
 *  quy tắc bên dưới; từ có dấu chấm đầu tra không phân biệt hoa/thường vì ".NET"
 *  là cách viết duy nhất. */
const SKILL_ACRONYMS: Record<string, string> = {
  api: 'API',
  apis: 'APIs',
  aws: 'AWS',
  b2b: 'B2B',
  b2c: 'B2C',
  bi: 'BI',
  ci: 'CI',
  crm: 'CRM',
  css: 'CSS',
  erp: 'ERP',
  etl: 'ETL',
  gcp: 'GCP',
  gdpr: 'GDPR',
  html: 'HTML',
  http: 'HTTP',
  https: 'HTTPS',
  ios: 'iOS',
  js: 'JS',
  json: 'JSON',
  kpi: 'KPI',
  mvc: 'MVC',
  net: 'NET',
  nosql: 'NoSQL',
  oauth: 'OAuth',
  orm: 'ORM',
  pwa: 'PWA',
  qa: 'QA',
  rest: 'REST',
  saas: 'SaaS',
  seo: 'SEO',
  sql: 'SQL',
  ts: 'TS',
  ui: 'UI',
  url: 'URL',
  ux: 'UX',
  xml: 'XML',
  yaml: 'YAML',
};

/** Viết hoa chữ đầu MỖI từ lowercase trong nhãn kỹ năng từ JD (ADR-180) —
 *  "react native" → "React Native", nhưng giữ nguyên từ đã có hoa/thường lẫn
 *  ("iOS", "AWS", "node.js" → "Node.js" chỉ vì từ đó thuần lowercase).
 *  Dữ liệu gốc (matches JSON) không đổi — chỉ lớp hiển thị. */
export function formatSkillLabel(skill: string): string {
  return skill
    .split(' ')
    .map((word) => {
      const dotted = word.startsWith('.');
      const core = dotted ? word.slice(1) : word;
      if (core.length === 0) return word;
      if (!dotted && core !== core.toLowerCase()) return word;
      const acronym = SKILL_ACRONYMS[core.toLowerCase()];
      return `${dotted ? '.' : ''}${acronym ?? core.charAt(0).toUpperCase() + core.slice(1)}`;
    })
    .join(' ');
}
