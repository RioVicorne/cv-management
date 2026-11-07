// Adapter Remotive — API public, không cần auth (ADR-001).
// GET https://remotive.com/api/remote-jobs?limit=50 → { jobs: [...] }.
// Docs: https://remotive.com/remote-jobs/api

import type { NormalizedJob } from '../types';
import { toIsoDate } from '../normalize';
import { mapRemotiveCategory, mapRemotiveJobType } from '../category';

const API_URL = 'https://remotive.com/api/remote-jobs';
// Giống RemoteOK: tránh bị chặn vì User-Agent mặc định của runtime fetch.
const USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

interface RemotiveJob {
  id?: number | string;
  url?: string;
  title?: string;
  company_name?: string;
  category?: string; // vd "Software Development", "Customer Service" — ADR-181 map qua mapRemotiveCategory
  job_type?: string; // vd "freelance" | "full_time" | "contract" — tín hiệu employment_type gốc
  tags?: unknown[];
  description?: string;
  publication_date?: string;
  candidate_required_location?: string;
  salary?: string; // chuỗi tự do kiểu "Salary: $1,000 - $2,000/month"
}

interface RemotiveResponse {
  jobs?: RemotiveJob[];
}

/**
 * Parse khoảng lương dạng chuỗi tự do của Remotive → min/max số học (ADR-054).
 * Remotive là nguồn châu Âu nên chuỗi lương trộn hai quy ước:
 * - US: "1,000" (comma hàng nghìn), "1.5k" (dot thập phân);
 * - EU: "45.000" (dot hàng nghìn), "2,5k" (comma thập phân).
 * Phân biệt theo ngữ cảnh: separator theo sau đúng 3 chữ số → hàng nghìn;
 * theo sau 1–2 chữ số → thập phân; cả hai loại separator → cái cuối là thập phân.
 * Token năm (19xx/20xx đứng riêng) và "401k" không phải lương → bỏ.
 * Không đoán được → bỏ token; ≥2 số → (min, max); 1 số → min; 0 số → rỗng.
 */
function parseNumberToken(raw: string): number | null {
  const hasComma = raw.includes(',');
  const hasDot = raw.includes('.');
  if (hasComma && hasDot) {
    // "1.234,56" (EU) hoặc "1,234.56" (US) — separator CUỐI là thập phân
    const lastComma = raw.lastIndexOf(',');
    const lastDot = raw.lastIndexOf('.');
    const [intPart, decPart] = lastComma > lastDot ? [raw.slice(0, lastComma), raw.slice(lastComma + 1)] : [raw.slice(0, lastDot), raw.slice(lastDot + 1)];
    const value = Number(`${intPart.replace(/[.,]/g, '')}.${decPart}`);
    return Number.isFinite(value) ? value : null;
  }
  if (hasComma) {
    // "1,000" → hàng nghìn (3 chữ số); "2,5" → thập phân (1–2 chữ số)
    const match = /^(\d+),(\d+)$/.exec(raw);
    if (!match) return null;
    return match[2].length === 3 ? Number(`${match[1]}${match[2]}`) : Number(`${match[1]}.${match[2]}`);
  }
  if (hasDot) {
    // "45.000" → hàng nghìn kiểu EU (3 chữ số); "1.5" → thập phân
    const match = /^(\d+)\.(\d+)$/.exec(raw);
    if (!match) return null;
    return match[2].length === 3 ? Number(`${match[1]}${match[2]}`) : Number(`${match[1]}.${match[2]}`);
  }
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

export function parseSalaryRange(salary?: string): { min?: number; max?: number } {
  if (!salary) return {};
  const nums: number[] = [];
  for (const m of salary.matchAll(/(\d[\d.,]*)\s*(k)?/gi)) {
    const raw = m[1];
    // Năm ("2026 comp:") và quỹ hưu US "401k" không phải lương
    if (!m[2] && /^(19|20)\d{2}$/.test(raw)) continue;
    if (m[2] && raw === '401') continue;
    const value = parseNumberToken(raw);
    if (value === null) continue;
    nums.push(m[2] ? value * 1000 : value);
    if (nums.length === 2) break;
  }
  if (nums.length === 0) return {};
  if (nums.length === 1) return { min: nums[0] };
  return { min: Math.min(nums[0], nums[1]), max: Math.max(nums[0], nums[1]) };
}

/** Tách mapping khỏi fetch để unit test được với fixture JSON thuần (pattern freelancer.ts). */
export function mapRemotiveJob(j: RemotiveJob): NormalizedJob {
  const budget = parseSalaryRange(j.salary);
  return {
    source: 'remotive',
    externalId: String(j.id ?? '').trim(),
    title: String(j.title ?? '').trim(),
    company: j.company_name ? String(j.company_name).trim() : undefined,
    // ADR-181: Remotive là nguồn duy nhất có sẵn cả 2 tín hiệu phân loại → map thẳng.
    // Thiếu tín hiệu → undefined (normalize COALESCE giữ giá trị cũ, không ghi đè NULL/'other').
    employmentType: j.job_type ? mapRemotiveJobType(j.job_type) : undefined,
    category: j.category ? mapRemotiveCategory(j.category) : undefined,
    url: String(j.url ?? '').trim(),
    description: String(j.description ?? ''), // raw — normalize chuyển markdown-lite (ADR-052)
    skills: (j.tags ?? []).map((t) => String(t).trim()).filter(Boolean),
    budgetMin: budget.min,
    budgetMax: budget.max,
    // chuỗi lương có "$" thì gần như chắc chắn USD
    currency: (budget.min !== undefined || budget.max !== undefined) && /\$/.test(j.salary ?? '') ? 'USD' : undefined,
    location: j.candidate_required_location ? String(j.candidate_required_location).trim() || undefined : undefined,
    remote: true, // toàn bộ job trên Remotive là remote
    postedAt: toIsoDate(j.publication_date),
  };
}

/**
 * Fetch job từ Remotive. `env` hiện không dùng — giữ tham số cho đồng nhất
 * interface adapter (freelancer.ts) để sync.ts gọi thống nhất.
 */
export async function fetchRemotiveJobs(env: CloudflareEnv, limit = 50): Promise<NormalizedJob[]> {
  void env; // không dùng (xem comment trên)
  const res = await fetch(`${API_URL}?limit=${Math.min(limit, 100)}`, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
  });
  if (res.status === 429) throw new Error('Remotive API rate-limited (429) — thử lại ở lần sync sau');
  if (!res.ok) throw new Error(`Remotive API thất bại (HTTP ${res.status})`);

  const data = (await res.json()) as RemotiveResponse;
  if (!data || !Array.isArray(data.jobs)) throw new Error('Remotive API trả dữ liệu không đúng định dạng (mong đợi { jobs: [...] })');

  return (data.jobs ?? [])
    .filter((j) => j.title && j.url && j.description && j.id !== undefined)
    .slice(0, limit)
    .map(mapRemotiveJob);
}
