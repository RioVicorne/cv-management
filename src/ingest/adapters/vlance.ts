// Adapter vLance — crawler best-effort (ADR-001): vLance không có API công khai.
//
// GIỚI HẠN CẦN BIẾT (US-04):
// - Chỉ crawl ĐÚNG 1 trang danh sách (không theo phân trang, không retry loop) để
//   giữ tần suất request tối thiểu — tôn trọng robots.txt của vlance.vn. Nếu robots.txt
//   cấm đường dẫn này thì tắt nguồn bằng cách bỏ 'vlance' khỏi danh sách sync (sync.ts).
// - Crawl có thể bị chặn (403/429) hoặc trang đổi cấu trúc → ném Error tiếng Việt;
//   syncAll bắt lỗi từng nguồn nên các nguồn khác vẫn chạy bình thường (ADR-001).

import type { NormalizedJob } from '../types';
import { fnv1aHex, toIsoDate } from '../normalize';
import { guessCategoryFromText } from '../category';

const LIST_URL = 'https://www.vlance.vn/viec-lam-freelance';
// Crawler cần UA trình duyệt thật; vLance chặn UA bot/undici ở tầng WAF.
const USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

/** Đúng subset schema.org/JobPosting mà ta cần map. */
interface VlanceJobPosting {
  title?: string;
  url?: string;
  description?: string;
  datePosted?: string;
  hiringOrganization?: { name?: string; sameAs?: string } | string;
  jobLocation?: unknown; // Place | Place[] — lồng nhiều cấp, đọc best-effort
  baseSalary?: {
    currency?: string;
    value?: { minValue?: number; maxValue?: number; value?: number };
  };
}

/** Trích toàn bộ block JSON-LD trong HTML (regex — không có DOM parser trên Workers). */
export function extractJsonLd(html: string): unknown[] {
  const blocks: unknown[] = [];
  const re = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  for (const m of html.matchAll(re)) {
    try {
      blocks.push(JSON.parse(m[1].trim()));
    } catch {
      // block JSON hỏng → bỏ qua, không làm hỏng các block khác
    }
  }
  return blocks;
}

/** JSON-LD có thể là object đơn, mảng, hoặc bọc trong @graph → dẹt hết ra danh sách node. */
function flattenNodes(node: unknown, acc: unknown[] = []): unknown[] {
  if (Array.isArray(node)) {
    for (const child of node) flattenNodes(child, acc);
  } else if (typeof node === 'object' && node !== null) {
    acc.push(node);
    const graph = (node as Record<string, unknown>)['@graph'];
    if (graph !== undefined) flattenNodes(graph, acc);
  }
  return acc;
}

function isJobPosting(x: unknown): x is VlanceJobPosting {
  if (typeof x !== 'object' || x === null) return false;
  const type = (x as Record<string, unknown>)['@type'];
  const types = Array.isArray(type) ? type : [type];
  return types.includes('JobPosting');
}

/** location từ jobLocation lồng nhau: Place | Place[] → "Quận 1, Hồ Chí Minh, VN". */
function extractLocation(jobLocation: unknown): string | undefined {
  const places = Array.isArray(jobLocation) ? jobLocation : [jobLocation];
  for (const place of places) {
    if (typeof place !== 'object' || place === null) continue;
    const address = (place as Record<string, unknown>).address;
    if (typeof address !== 'object' || address === null) continue;
    const a = address as Record<string, unknown>;
    const parts = [a.addressLocality, a.addressRegion, a.addressCountry]
      .map((p) => (typeof p === 'string' ? p.trim() : ''))
      .filter(Boolean);
    if (parts.length > 0) return parts.join(', ');
  }
  return undefined;
}

/** Tách mapping khỏi fetch để unit test được (pattern freelancer.ts). */
export function mapVlancePosting(p: VlanceJobPosting): NormalizedJob {
  const title = String(p.title ?? '').trim();
  const org = p.hiringOrganization;
  const company = (typeof org === 'string' ? org : org?.name)?.trim() || undefined;
  // hiringOrganization.sameAs (trang công ty) không có trường tương ứng trong
  // NormalizedJob — bỏ qua có chủ đích, không nhét vào url (là URL của job).
  const url = String(p.url ?? '').trim();

  // externalId: slug từ đường dẫn (ổn định giữa các lần crawl); thiếu url → hash title+company
  let externalId = '';
  try {
    const segments = new URL(url).pathname.split('/').filter(Boolean);
    externalId = segments[segments.length - 1] ?? '';
  } catch {
    externalId = '';
  }
  if (!externalId) externalId = `auto-${fnv1aHex(`${title}|${company ?? ''}`)}`;

  const salaryValue = p.baseSalary?.value;
  const budgetMin = typeof salaryValue?.minValue === 'number' ? salaryValue.minValue : undefined;
  const budgetMax = typeof salaryValue?.maxValue === 'number' ? salaryValue.maxValue : undefined;
  const single = typeof salaryValue?.value === 'number' ? salaryValue.value : undefined;

  return {
    source: 'vlance',
    externalId,
    title,
    // ADR-181: vLance crawl đúng trang /viec-lam-freelance — toàn bộ là freelance;
    // JSON-LD không có category → đoán từ title
    employmentType: 'freelance',
    category: guessCategoryFromText(title),
    company,
    url,
    description: String(p.description ?? ''), // raw — normalize chuyển markdown-lite (ADR-052)
    skills: [], // JSON-LD của vLance không có danh sách kỹ năng — để matching tự suy từ description
    budgetMin: budgetMin ?? single,
    budgetMax: budgetMax ?? (single !== undefined ? single : undefined),
    // vLance là sàn VN — thiếu khai báo currency thì mặc định VND
    currency: p.baseSalary?.currency ?? (budgetMin !== undefined || budgetMax !== undefined || single !== undefined ? 'VND' : undefined),
    location: extractLocation(p.jobLocation),
    // trang freelance VN chủ yếu onsite; chỉ đánh dấu remote khi tiêu đề nói rõ
    remote: /\bremote\b/i.test(title),
    postedAt: toIsoDate(p.datePosted),
  };
}

/**
 * Crawl 1 trang danh sách freelance của vLance, lấy các JobPosting nhúng JSON-LD.
 * `env` hiện không dùng — giữ tham số cho đồng nhất interface adapter.
 */
export async function fetchVlanceJobs(env: CloudflareEnv, limit = 30): Promise<NormalizedJob[]> {
  void env; // không dùng (xem comment trên)
  const res = await fetch(LIST_URL, {
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'text/html,application/xhtml+xml',
      'Accept-Language': 'vi-VN,vi;q=0.9',
    },
  });
  if (res.status === 403 || res.status === 429) {
    throw new Error(`vLance chặn request (HTTP ${res.status}) — nguồn best-effort, bỏ qua lần này (ADR-001)`);
  }
  if (!res.ok) throw new Error(`vLance trả lỗi (HTTP ${res.status})`);

  const html = await res.text();
  const postings = extractJsonLd(html).flatMap((block) => flattenNodes(block)).filter(isJobPosting);
  if (postings.length === 0) {
    throw new Error('vLance không trả JSON-LD JobPosting nào — có thể bị chặn hoặc trang đã đổi cấu trúc, bỏ qua nguồn này (ADR-001)');
  }

  return postings
    .filter((p) => p.title && p.url && p.description)
    .slice(0, limit)
    .map(mapVlancePosting);
}
