// Phân loại job (ADR-181): employment_type + category cho các nguồn thiếu tín hiệu.
// Dùng chung giữa remoteok.ts + remotive.ts (regex employment) và các nguồn không có
// category (remoteok, vlance, freelancer, manual fallback).
// Thứ tự ưu tiên category (bucket hẹp trước rộng) — CHỐT ADR-181:
//   ai_data > software > design > marketing > sales > support > finance > writing > ops_admin > product_pm

import type { EmploymentType, JobCategory } from './types';

/**
 * Regex employment dùng CHUNG cho title/remotive job_type tự do — export để
 * remoteok.ts + remotive.ts import, migration 0020 phải khớp logic này (SQL LIKE
 * không có ranh giới từ nên có thể lệch nhẹ — chấp nhận, ADR-181).
 * "Contract Manager" / "Contracts Specialist" / "Subcontracting Analyst" → full_time
 * (khớp được phải là "contractor" nguyên từ hoặc "contract role|position|basis|work").
 */
export const EMPLOYMENT_FREELANCE_RE = /\bfreelanc(e|er)\b|\bcontractor\b|\bcontract (role|position|basis|work)\b/i;

/** Khớp "freelance"/"freelancer" → freelance; "contractor"/"contract role…" → contract; còn lại full_time. */
export function classifyEmploymentType(text: string): EmploymentType {
  if (/\bfreelanc(e|er)\b/i.test(text)) return 'freelance';
  if (/\bcontractor\b|\bcontract (role|position|basis|work)\b/i.test(text)) return 'contract';
  return 'full_time';
}

/**
 * job_type từ Remotive API ("freelance" | "full_time" | "part_time" | "contract" | chuỗi lạ)
 * → EmploymentType. Không nhận diện được → full_time (bảng remote chủ yếu full-time).
 */
export function mapRemotiveJobType(jobType?: string): EmploymentType {
  const t = (jobType ?? '').trim().toLowerCase();
  if (t === 'freelance') return 'freelance';
  if (t === 'contract') return 'contract';
  if (t === 'part_time' || t === 'part-time') return 'part_time';
  return 'full_time';
}

/**
 * Category API của Remotive ("Software Development", "Customer Service", …) → bucket.
 * Chưa khớp → 'other' (KHÔNG đoán lại từ text — nguồn đã nói).
 */
const REMOTIVE_CATEGORY_MAP: Record<string, JobCategory> = {
  'software development': 'software',
  'information technology': 'software',
  qa: 'software',
  'artificial intelligence': 'ai_data',
  data: 'ai_data',
  design: 'design',
  marketing: 'marketing',
  sales: 'sales',
  'customer service': 'support',
  'customer support': 'support',
  'finance & legal': 'finance',
  'finance and legal': 'finance',
  finance: 'finance',
  writing: 'writing',
  operations: 'ops_admin',
  'human resources': 'ops_admin',
  business: 'ops_admin',
  product: 'product_pm',
  'project management': 'product_pm',
  'all other remote': 'other',
};

export function mapRemotiveCategory(category?: string): JobCategory {
  const key = (category ?? '').trim().toLowerCase();
  return REMOTIVE_CATEGORY_MAP[key] ?? 'other';
}

/**
 * Đoán category từ text (tags + title) cho nguồn không có trường category
 * (remoteok, vlance, freelancer, manual fallback). Match THEO TỪ NGUYÊN VẸN (\b)
 * — tránh "build" khớp "ui", "guide" khớp "dev". Trả bucket ĐẦU TIÊN khớp theo
 * thứ tự ưu tiên ở đầu file; không khớp gì → undefined (caller quyết định fallback,
 * upstream của normalize cho phép NULL — COALESCE giữ giá trị cũ).
 */
const CATEGORY_KEYWORDS: [JobCategory, RegExp][] = [
  ['ai_data', /\b(ai|a\.i\.?|machine[- ]learning|ml|data science|data engineering|data)\b/i],
  ['software', /\b(dev|development|developer|backend|back[- ]end|frontend|front[- ]end|full[- ]?stack|software|engineering|engineer|devops|sysadmin|sre|qa|mobile|ios|android|web|programmer)\b/i],
  ['design', /\b(design|designer|ui|ux|graphic design|creative)\b/i],
  ['marketing', /\b(marketing|seo|sem|growth|social media|ads|advertising)\b/i],
  ['sales', /\b(sales|business development|account executive|partnerships)\b/i],
  ['support', /\b(customer support|customer service|support|customer success|help desk)\b/i],
  ['finance', /\b(finance|accounting|accountant|bookkeeping|payroll|financial)\b/i],
  ['writing', /\b(writing|writer|content|copywriting|editorial|journalism)\b/i],
  ['ops_admin', /\b(ops|operations|hr|recruiting|admin|administrative|legal|executive assistant)\b/i],
  ['product_pm', /\b(product manager|product management|product owner|project manager|project management|product)\b/i],
];

export function guessCategoryFromText(text: string): JobCategory | undefined {
  for (const [category, re] of CATEGORY_KEYWORDS) {
    if (re.test(text)) return category;
  }
  return undefined;
}
