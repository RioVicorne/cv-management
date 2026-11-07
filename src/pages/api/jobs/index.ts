import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { parseStringArray } from '@/lib/json';
import { JOB_SOURCES, JOB_CATEGORIES } from '@/ingest/types';
import { FREELANCE_EMPLOYMENT_TYPES, FULLTIME_EMPLOYMENT_TYPES } from '@/lib/labels';

// GET /api/jobs — public, không cần auth (dữ liệu job vốn là public).
// Query params: q (LIKE title/description), source, tab (fulltime | freelance —
// mặc định fulltime, ADR-181), category (bucket ADR-181), page (từ 1), limit (≤50).
// Giá trị lạ của tab/category → BỎ QUA filter (không 500).
// Chỉ trả job chưa hết hạn (expired_at IS NULL).

const MAX_LIMIT = 50;
const DEFAULT_LIMIT = 20;

interface JobRow {
  id: string;
  source: string;
  title: string;
  company: string | null;
  url: string;
  description: string;
  skills_json: string;
  budget_min: number | null;
  budget_max: number | null;
  currency: string | null;
  location: string | null;
  remote: number;
  posted_at: string | null;
  fetched_at: string;
  employment_type: string | null;
  category: string | null;
}

export const GET: APIRoute = async ({ locals, url }) => {
  const env = getEnv(locals);
  const params = url.searchParams;

  const q = (params.get('q') ?? '').trim();
  const source = params.get('source') ?? '';
  const tab = params.get('tab') ?? '';
  const category = params.get('category') ?? '';
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
  const limit = Math.min(MAX_LIMIT, Math.max(1, Number.parseInt(params.get('limit') ?? String(DEFAULT_LIMIT), 10) || DEFAULT_LIMIT));
  const offset = (page - 1) * limit;

  const where: string[] = ['expired_at IS NULL'];
  const binds: (string | number)[] = [];
  if (q) {
    // escape ký tự đặc biệt của LIKE để q chỉ là chuỗi con thường
    const like = `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    where.push(`(title LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\')`);
    binds.push(like, like);
  }
  if (source && (JOB_SOURCES as readonly string[]).includes(source)) {
    where.push('source = ?');
    binds.push(source);
  }
  // ADR-181: tab phân nhóm employment_type — giá trị lạ → bỏ qua filter.
  // Tab fulltime nhận cả NULL (tin cũ trước migration 0020 / manual không điền).
  if (tab === 'freelance') {
    where.push(`employment_type IN (${FREELANCE_EMPLOYMENT_TYPES.map(() => '?').join(',')})`);
    binds.push(...FREELANCE_EMPLOYMENT_TYPES);
  } else if (tab === 'fulltime') {
    where.push(
      `(employment_type IN (${FULLTIME_EMPLOYMENT_TYPES.map(() => '?').join(',')}) OR employment_type IS NULL)`
    );
    binds.push(...FULLTIME_EMPLOYMENT_TYPES);
  }
  if (category && (JOB_CATEGORIES as readonly string[]).includes(category)) {
    where.push('category = ?');
    binds.push(category);
  }
  const whereSql = where.join(' AND ');

  const count = await env.DB.prepare(`SELECT COUNT(*) AS n FROM jobs WHERE ${whereSql}`)
    .bind(...binds)
    .first<{ n: number }>();

  const { results } = await env.DB.prepare(
    `SELECT id, source, title, company, url, description, skills_json,
            budget_min, budget_max, currency, location, remote, posted_at, fetched_at,
            employment_type, category
     FROM jobs
     WHERE ${whereSql}
     ORDER BY fetched_at DESC, id
     LIMIT ? OFFSET ?`
  )
    .bind(...binds, limit, offset)
    .all<JobRow>();

  const jobs = (results ?? []).map((r) => ({
    id: r.id,
    source: r.source,
    title: r.title,
    company: r.company ?? undefined,
    url: r.url,
    description: r.description.slice(0, 300),
    skills: parseStringArray(r.skills_json),
    budgetMin: r.budget_min ?? undefined,
    budgetMax: r.budget_max ?? undefined,
    currency: r.currency ?? undefined,
    location: r.location ?? undefined,
    remote: r.remote === 1,
    postedAt: r.posted_at ?? undefined,
    fetchedAt: r.fetched_at,
    employmentType: r.employment_type ?? undefined,
    category: r.category ?? undefined,
  }));

  return Response.json({ jobs, total: count?.n ?? 0, page, limit });
};
