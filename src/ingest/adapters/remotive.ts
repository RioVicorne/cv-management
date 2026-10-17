// Adapter Remotive — API public, không cần auth (ADR-001).
// GET https://remotive.com/api/remote-jobs?limit=50 → { jobs: [...] }.
// Docs: https://remotive.com/remote-jobs/api

import type { NormalizedJob } from '../types';
import { stripHtml, truncateDescription } from '../types';
import { toIsoDate } from '../normalize';

const API_URL = 'https://remotive.com/api/remote-jobs';
// Giống RemoteOK: tránh bị chặn vì User-Agent mặc định của runtime fetch.
const USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

interface RemotiveJob {
  id?: number | string;
  url?: string;
  title?: string;
  company_name?: string;
  category?: string;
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
 * Parse khoảng lương dạng chuỗi tự do của Remotive → min/max số học.
 * Hiểu được: dấu phẩy ngăn cách hàng nghìn ("1,000"), hậu tố k ("1.5k" → 1500).
 * ≥2 số → (min, max); 1 số → min; không có số → rỗng. Chỉ nhìn 2 số đầu.
 */
export function parseSalaryRange(salary?: string): { min?: number; max?: number } {
  if (!salary) return {};
  const nums: number[] = [];
  for (const m of salary.matchAll(/(\d[\d,.]*)\s*(k)?/gi)) {
    let value = Number(m[1].replace(/,/g, ''));
    if (!Number.isFinite(value)) continue;
    if (m[2]) value *= 1000;
    nums.push(value);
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
    url: String(j.url ?? '').trim(),
    description: truncateDescription(stripHtml(String(j.description ?? ''))),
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
