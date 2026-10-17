import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { JOB_SOURCES } from '@/ingest/types';

// GET /api/jobs — public, không cần auth (dữ liệu job vốn là public).
// Query params: q (LIKE title/description), source, page (từ 1), limit (≤50).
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
}

function parseSkills(json: string): string[] {
  try {
    const arr = JSON.parse(json) as unknown;
    return Array.isArray(arr) ? arr.map((s) => String(s)) : [];
  } catch {
    return [];
  }
}

export const GET: APIRoute = async ({ locals, url }) => {
  const env = getEnv(locals);
  const params = url.searchParams;

  const q = (params.get('q') ?? '').trim();
  const source = params.get('source') ?? '';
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
  const whereSql = where.join(' AND ');

  const count = await env.DB.prepare(`SELECT COUNT(*) AS n FROM jobs WHERE ${whereSql}`)
    .bind(...binds)
    .first<{ n: number }>();

  const { results } = await env.DB.prepare(
    `SELECT id, source, title, company, url, description, skills_json,
            budget_min, budget_max, currency, location, remote, posted_at, fetched_at
     FROM jobs
     WHERE ${whereSql}
     ORDER BY fetched_at DESC, id
     LIMIT ? OFFSET ?`,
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
    skills: parseSkills(r.skills_json),
    budgetMin: r.budget_min ?? undefined,
    budgetMax: r.budget_max ?? undefined,
    currency: r.currency ?? undefined,
    location: r.location ?? undefined,
    remote: r.remote === 1,
    postedAt: r.posted_at ?? undefined,
    fetchedAt: r.fetched_at,
  }));

  return Response.json({ jobs, total: count?.n ?? 0, page, limit });
};
