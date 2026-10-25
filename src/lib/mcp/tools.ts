// MCP tools (ADR-064) — expose đúng service layer của app cho agent ngoài:
// đọc jobs/matches/profile qua cùng query D1, chạy matching qua đúng chuỗi
// prefilter → LLM bulk tier → validate chống bịa → upsert của /api/match.
// ADR-053 mục 4: mặc định chỉ đọc; match:run là scope ghi duy nhất, rate limit
// riêng để agent ngoài không đốt quota LLM free tier của user.

import type { LlmEnv } from '@/lib/llm/providers';
import { allowUserAction } from '@/lib/auth/rate-limit';
import { getOwnedParsedProfile } from '@/lib/profiles';
import { filterRecentlyMatched, upsertMatches } from '@/lib/matches';
import { selectCandidateJobs } from '@/lib/matching/prefilter';
import { matchProfileToJobs } from '@/lib/llm/match-jobs';
import { parseStringArray } from '@/lib/json';
import { isSafeHttpUrl } from '@/lib/url';
import type { AuthenticatedMcpToken } from '@/lib/mcp/tokens';
import { RUN_MATCH_SCOPE } from '@/lib/mcp/tokens';

/** Env tối thiểu worker MCP truyền xuống (pattern SyncEnv) — không cần R2/ASSETS. */
export interface McpEnv extends LlmEnv {
  DB: D1Database;
  ENVIRONMENT?: string;
  MCP_ENABLED?: string;
  /** Origin của app = Authorization Server (ADR-089) — khai báo từng env trong wrangler.mcp.jsonc. */
  MCP_APP_URL?: string;
}

/** Lỗi nghiệp vụ của tool — trả về agent như kết quả isError, không phải lỗi protocol. */
export class McpToolError extends Error {
  constructor(
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = 'McpToolError';
  }
}

export interface McpToolContext {
  env: McpEnv;
  auth: AuthenticatedMcpToken;
}

export interface McpTool {
  name: string;
  description: string;
  /** Token phải mang scope này thì mới được gọi tool. */
  scope: string;
  /** JSON Schema cho tham số (draft chuẩn MCP tools/list). */
  inputSchema: Record<string, unknown>;
  run(ctx: McpToolContext, args: Record<string, unknown>): Promise<unknown>;
}

// ─────────────────────────────────────────────────────────────────────────────
// helpers

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback;
  return Math.min(max, Math.max(min, n));
}

function requireString(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  if (typeof value !== 'string' || value.length === 0) {
    throw new McpToolError('invalid_params', `Tham số "${key}" là chuỗi bắt buộc.`);
  }
  return value;
}

/** LIKE escape % _ \ trước khi ghép vào pattern — tránh query tràn wildcard. */
function likePattern(query: string): string {
  return `%${query.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

interface JobListRow {
  id: string;
  title: string;
  company: string | null;
  source: string;
  url: string;
  skills_json: string;
  budget_min: number | null;
  budget_max: number | null;
  currency: string | null;
  location: string | null;
  remote: number;
  posted_at: string | null;
  fetched_at: string;
}

function toJobSummary(row: JobListRow) {
  return {
    id: row.id,
    title: row.title,
    company: row.company,
    source: row.source,
    url: isSafeHttpUrl(row.url) ? row.url : null,
    skills: parseStringArray(row.skills_json),
    budget: row.budget_min != null || row.budget_max != null ? { min: row.budget_min, max: row.budget_max, currency: row.currency } : null,
    location: row.location,
    remote: !!row.remote,
    postedAt: row.posted_at,
    fetchedAt: row.fetched_at,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// tools

const listJobs: McpTool = {
  name: 'list_jobs',
  description:
    'Danh sách việc làm freelance đang mở (mới fetch trước). Lọc được theo từ khóa trong tiêu đề. Không trả mô tả đầy đủ — gọi get_job khi cần đọc JD.',
  scope: 'jobs:read',
  inputSchema: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'Từ khóa lọc tiêu đề (không phân biệt hoa/thường)' },
      limit: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
      offset: { type: 'integer', minimum: 0, default: 0 },
    },
    additionalProperties: false,
  },
  run: async ({ env }, args) => {
    const limit = clampInt(args.limit, 1, 50, 20);
    const offset = clampInt(args.offset, 0, 100_000, 0);
    const query = typeof args.query === 'string' ? args.query.trim() : '';
    const { results } = await env.DB.prepare(
      `SELECT id, title, company, source, url, skills_json, budget_min, budget_max, currency, location, remote, posted_at, fetched_at
       FROM jobs
       WHERE expired_at IS NULL ${query ? "AND title LIKE ? ESCAPE '\\'" : ''}
       ORDER BY fetched_at DESC
       LIMIT ? OFFSET ?`
    )
      .bind(...(query ? [likePattern(query)] : []), limit, offset)
      .all<JobListRow>();
    return { total: results.length, jobs: results.map(toJobSummary) };
  },
};

const MAX_JOB_DESCRIPTION_CHARS = 4_000; // đủ ngữ cảnh cho agent đọc, không phình payload

const getJob: McpTool = {
  name: 'get_job',
  description: 'Đọc một tin việc làm đầy đủ: JD, kỹ năng yêu cầu, ngân sách, link gốc (chỉ http/https).',
  scope: 'jobs:read',
  inputSchema: {
    type: 'object',
    properties: { job_id: { type: 'string' } },
    required: ['job_id'],
    additionalProperties: false,
  },
  run: async ({ env }, args) => {
    const jobId = requireString(args, 'job_id');
    const row = await env.DB.prepare(
      `SELECT id, title, company, source, url, description, skills_json, budget_min, budget_max, currency, location, remote, posted_at, fetched_at
       FROM jobs WHERE id = ? AND expired_at IS NULL`
    )
      .bind(jobId)
      .first<JobListRow & { description: string }>();
    if (!row) throw new McpToolError('not_found', 'Không tìm thấy việc làm (hoặc tin đã hết hạn).');
    return {
      ...toJobSummary(row),
      description: row.description.slice(0, MAX_JOB_DESCRIPTION_CHARS),
      descriptionTruncated: row.description.length > MAX_JOB_DESCRIPTION_CHARS,
    };
  },
};

const listMatches: McpTool = {
  name: 'list_matches',
  description:
    'Kết quả đối chiếu CV với việc làm của hồ sơ đang active (điểm 0–100, kỹ năng khớp/thiếu, lý do) — mới nhất theo điểm, cao xuống thấp.',
  scope: 'matches:read',
  inputSchema: {
    type: 'object',
    properties: { limit: { type: 'integer', minimum: 1, maximum: 50, default: 20 } },
    additionalProperties: false,
  },
  run: async ({ env, auth }, args) => {
    const limit = clampInt(args.limit, 1, 50, 20);
    const owned = await getOwnedParsedProfile(env.DB, auth.userId, null);
    if (!owned.ok) throw new McpToolError(owned.code, owned.message ?? 'Chưa có hồ sơ hợp lệ.');
    const { results } = await env.DB.prepare(
      `SELECT m.score, m.matched_skills_json, m.missing_skills_json, m.reasons, m.created_at,
              j.title, j.company, j.source, j.url
       FROM matches m
       JOIN jobs j ON j.id = m.job_id
       WHERE m.profile_id = ?
       ORDER BY m.score DESC, m.created_at DESC
       LIMIT ?`
    )
      .bind(owned.profileId, limit)
      .all<{
        score: number;
        matched_skills_json: string;
        missing_skills_json: string;
        reasons: string;
        created_at: string;
        title: string;
        company: string | null;
        source: string;
        url: string;
      }>();
    return {
      matches: results.map((row) => ({
        score: row.score,
        matchedSkills: parseStringArray(row.matched_skills_json),
        missingSkills: parseStringArray(row.missing_skills_json),
        reasons: row.reasons,
        matchedAt: row.created_at,
        job: {
          title: row.title,
          company: row.company,
          source: row.source,
          url: isSafeHttpUrl(row.url) ? row.url : null,
        },
      })),
    };
  },
};

const getProfile: McpTool = {
  name: 'get_profile',
  description:
    'Hồ sơ nghề nghiệp đang active ở dạng rút gọn (headline, kỹ năng, kinh nghiệm gần nhất, học vấn, ngôn ngữ). Không trả danh tính liên lạc — agent chỉ cần dữ liệu nghề nghiệp.',
  scope: 'profile:read',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  run: async ({ env, auth }) => {
    const owned = await getOwnedParsedProfile(env.DB, auth.userId, null);
    if (!owned.ok) throw new McpToolError(owned.code, owned.message ?? 'Chưa có hồ sơ hợp lệ.');
    const p = owned.profile;
    return {
      headline: p.headline || null,
      summary: p.summary || null,
      skills: p.skills,
      experiences: p.experiences.slice(0, 5).map((e) => ({
        title: e.title,
        company: e.company,
        period: [e.start, e.current ? 'hiện tại' : e.end].filter(Boolean).join(' → ') || null,
        description: e.description || e.highlights.join('; ') || null,
      })),
      education: p.education.slice(0, 3).map((e) => ({
        school: e.school,
        degree: e.degree,
        field: e.field ?? null,
      })),
      languages: p.languages,
    };
  },
};

// Giới hạn CỨNG như /api/match — agent ngoài không tự nâng số job gửi LLM được.
const MAX_JOBS_PER_RUN = 25;
const MCP_RUN_MATCH_LIMIT = 5; // lần / 15 phút — riêng cho kênh MCP (ADR-064)

const runMatch: McpTool = {
  name: 'run_match',
  description:
    'Chạy đối chiếu mới: chọn tối đa 25 việc phù hợp nhất (prefilter) rồi LLM chấm điểm từng việc cho hồ sơ active. Kết quả lưu lại — list_matches đọc được sau đó. Tốn quota LLM nên bị giới hạn tần suất.',
  scope: RUN_MATCH_SCOPE,
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  run: async ({ env, auth }) => {
    if (!(await allowUserAction(env.DB, 'mcp-run-match', auth.userId, MCP_RUN_MATCH_LIMIT))) {
      throw new McpToolError(
        'rate_limited',
        `Đã chạy quá ${MCP_RUN_MATCH_LIMIT} lần trong 15 phút — thử lại sau hoặc dùng /match trong app.`
      );
    }
    const owned = await getOwnedParsedProfile(env.DB, auth.userId, null);
    if (!owned.ok) throw new McpToolError(owned.code, owned.message ?? 'Chưa có hồ sơ hợp lệ.');
    const { profileId, profile } = owned;

    const candidates = await selectCandidateJobs(env.DB, profile, { limit: MAX_JOBS_PER_RUN });
    const recentJobIds = await filterRecentlyMatched(
      env.DB,
      profileId,
      candidates.map((c) => c.id)
    );
    const toMatch = candidates.filter((c) => !recentJobIds.has(c.id));
    const { matches, failed } = await matchProfileToJobs(env, profile, toMatch);
    await upsertMatches(
      env.DB,
      profileId,
      matches.map((m) => ({
        jobId: m.jobId,
        score: m.result.score,
        matchedSkills: m.result.matchedSkills,
        missingSkills: m.result.missingSkills,
        reasons: m.result.reasons,
        provider: m.provider,
      }))
    );
    return {
      processed: candidates.length,
      updated: matches.length,
      skipped: candidates.length - toMatch.length,
      failed,
      provider: matches[0]?.provider ?? null,
    };
  },
};

export const MCP_TOOLS: readonly McpTool[] = [listJobs, getJob, listMatches, getProfile, runMatch];
