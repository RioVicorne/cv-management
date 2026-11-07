// Adapter RemoteOK — API public, không cần auth (ADR-001).
// GET https://remoteok.com/api → mảng JSON: phần tử ĐẦU TIÊN là metadata/license → bỏ qua.
// Docs: https://github.com/remoteintech/remote-jobs (endpoint chính thức của remoteok.com).

import type { NormalizedJob } from '../types';
import { toIsoDate } from '../normalize';
import { classifyEmploymentType, guessCategoryFromText } from '../category';
import { repairRemoteOkMeta, repairRemoteOkText } from '@/lib/text-repair';

const API_URL = 'https://remoteok.com/api';
// RemoteOK trả 403 với User-Agent mặc định của runtime fetch (workerd/undici)
// → giả lập UA trình duyệt. Đây là use-case chính đáng (server-to-server API public).
const USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

interface RemoteOkJob {
  slug?: string;
  id?: number | string;
  position?: string;
  company?: string;
  location?: string;
  tags?: unknown[];
  description?: string;
  date?: string;
  salary_min?: unknown; // docs nói number, nhưng thực tế có lúc trả string → đoán kiểu mềm
  salary_max?: unknown;
  url?: string;
}

function isRemoteOkJob(x: unknown): x is RemoteOkJob {
  return typeof x === 'object' && x !== null && ('position' in x || 'slug' in x);
}

function numOrUndefined(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

/** Tách mapping khỏi fetch để unit test được với fixture JSON thuần (pattern freelancer.ts). */
export function mapRemoteOkJob(p: RemoteOkJob): NormalizedJob {
  // Feed RemoteOK hay hỏng text (xác minh bằng dữ liệu D1 thật, 2026-11):
  // description chứa "\n" literal (payload bị stringify-kép) + mojibake
  // UTF-8→Latin-1; title/company/location chứa HTML entity (&amp;) vì không
  // đi qua htmlToMarkdownLite — sửa tại nguồn bằng text-repair.ts.
  // externalId ưu tiên slug (ổn định, đọc được), fallback id số
  const externalId = (p.slug ?? String(p.id ?? '')).trim();
  const budgetMin = numOrUndefined(p.salary_min);
  const budgetMax = numOrUndefined(p.salary_max);
  const title = repairRemoteOkMeta(String(p.position ?? '')).trim();
  const tags = (p.tags ?? []).map((t) => String(t).trim()).filter(Boolean);
  return {
    source: 'remoteok',
    externalId,
    title,
    // ADR-181: RemoteOK không có trường employment/category → đoán từ title (regex
    // dùng chung EMPLOYMENT_FREELANCE_RE) và tags+title (thứ tự ưu tiên category.ts)
    employmentType: classifyEmploymentType(title),
    category: guessCategoryFromText(`${tags.join(' ')}\n${title}`),
    company: p.company ? repairRemoteOkMeta(String(p.company)).trim() : undefined,
    // url đôi khi thiếu → dựng từ slug/id (vẫn dẫn đúng trang job của RemoteOK)
    url: p.url ?? `https://remoteok.com/remote-jobs/${externalId}`,
    // Description sửa text hỏng (literal \n + mojibake) rồi trả THÔ — normalize
    // lo htmlToMarkdownLite (entity) + cắt 8k tập trung (ADR-052).
    description: repairRemoteOkText(String(p.description ?? '')),
    skills: tags,
    budgetMin,
    budgetMax,
    currency: budgetMin !== undefined || budgetMax !== undefined ? 'USD' : undefined, // salary RemoteOK tính bằng USD
    location: p.location ? repairRemoteOkMeta(String(p.location)).trim() || undefined : undefined,
    remote: true, // toàn bộ job trên RemoteOK là remote
    postedAt: toIsoDate(p.date),
  };
}

/**
 * Fetch job từ RemoteOK. `env` hiện không dùng — giữ tham số cho đồng nhất
 * interface adapter (freelancer.ts) để sync.ts gọi thống nhất.
 */
export async function fetchRemoteOkJobs(env: CloudflareEnv, limit = 50): Promise<NormalizedJob[]> {
  void env; // không dùng (xem comment trên)
  const res = await fetch(API_URL, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
  });
  if (res.status === 429) throw new Error('RemoteOK API rate-limited (429) — thử lại ở lần sync sau');
  if (!res.ok) throw new Error(`RemoteOK API thất bại (HTTP ${res.status})`);

  const raw = (await res.json()) as unknown;
  if (!Array.isArray(raw)) throw new Error('RemoteOK API trả dữ liệu không đúng định dạng (mong đợi mảng)');

  // Phần tử đầu là metadata/license → bỏ; lọc giữ lại object job hợp lệ
  return raw
    .slice(1)
    .filter(isRemoteOkJob)
    .filter((p) => p.position && (p.slug || p.id) && p.description && p.url)
    .slice(0, Math.min(limit, 100))
    .map(mapRemoteOkJob);
}
