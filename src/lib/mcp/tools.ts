// MCP tools (ADR-064) — expose đúng service layer của app cho agent ngoài:
// đọc jobs/matches/profile qua cùng query D1, chạy matching qua đúng chuỗi
// prefilter → LLM bulk tier → validate chống bịa → upsert của /api/match.
// ADR-053 mục 4: mặc định chỉ đọc; scope ghi opt-in từng cái một — match:run
// (ADR-064) đốt quota LLM nên rate limit 5/15p, wallet:write (ADR-099) chỉ
// thêm mục ví qua saveWalletItem nên giới hạn 30/15p.

import type { LlmEnv } from '@/lib/llm/providers';
import { allowUserAction } from '@/lib/auth/rate-limit';
import { getOwnedParsedProfile } from '@/lib/profiles';
import { filterRecentlyMatched, upsertMatches } from '@/lib/matches';
import { selectCandidateJobs } from '@/lib/matching/prefilter';
import { matchProfileToJobs } from '@/lib/llm/match-jobs';
import { recordUsage } from '@/lib/llm/usage';
import { guardLlmBudget, llmLimits } from '@/lib/llm/quota';
import { parseStringArray } from '@/lib/json';
import { isSafeHttpUrl } from '@/lib/url';
import { EMPLOYMENT_TYPES } from '@/ingest/types';
import { ensureWalletSeededFromProfile, getWalletBundle, saveWalletItem } from '@/lib/wallet';
import {
  CREDITS_EXHAUSTED_MESSAGE,
  consumeMatchCredit,
  consumeMatchCreditOrFirstRun,
  getMatchCredits,
  refundMatchCredit,
} from '@/lib/credits';
import { WALLET_KINDS } from '@/lib/schemas/wallet';
import type { AuthenticatedMcpToken } from '@/lib/mcp/tokens';
import { RUN_MATCH_SCOPE, WALLET_WRITE_SCOPE } from '@/lib/mcp/tokens';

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
  employment_type: string | null;
  category: string | null;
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
    employmentType: row.employment_type ?? undefined,
    category: row.category ?? undefined,
    postedAt: row.posted_at,
    fetchedAt: row.fetched_at,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// tools

const listJobs: McpTool = {
  name: 'list_jobs',
  description:
    'Danh sách việc làm đang mở — gồm cả freelance lẫn full-time (mới fetch trước). Lọc được theo từ khóa trong tiêu đề và loại hình việc (employment_type). Không trả mô tả đầy đủ — gọi get_job khi cần đọc JD.',
  scope: 'jobs:read',
  inputSchema: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'Từ khóa lọc tiêu đề (không phân biệt hoa/thường)' },
      employmentType: {
        type: 'string',
        enum: ['freelance', 'full_time', 'contract', 'part_time'],
        description: 'Lọc theo loại hình việc (ADR-181). Bỏ qua → trả tất cả.',
      },
      limit: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
      offset: { type: 'integer', minimum: 0, default: 0 },
    },
    additionalProperties: false,
  },
  run: async ({ env }, args) => {
    const limit = clampInt(args.limit, 1, 50, 20);
    const offset = clampInt(args.offset, 0, 100_000, 0);
    const query = typeof args.query === 'string' ? args.query.trim() : '';
    // ADR-181: employment_type chỉ nhận giá trị hợp lệ; sai → bỏ qua filter
    const employmentType =
      typeof args.employmentType === 'string' && (EMPLOYMENT_TYPES as readonly string[]).includes(args.employmentType)
        ? args.employmentType
        : '';
    const conditions: string[] = ['expired_at IS NULL'];
    const binds: (string | number)[] = [];
    if (query) {
      conditions.push(`title LIKE ? ESCAPE '\\'`);
      binds.push(likePattern(query));
    }
    if (employmentType) {
      conditions.push('employment_type = ?');
      binds.push(employmentType);
    }
    const { results } = await env.DB.prepare(
      `SELECT id, title, company, source, url, skills_json, budget_min, budget_max, currency, location, remote, posted_at, fetched_at, employment_type, category
       FROM jobs
       WHERE ${conditions.join(' AND ')}
       ORDER BY fetched_at DESC
       LIMIT ? OFFSET ?`
    )
      .bind(...binds, limit, offset)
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
// ADR-099: ví hồ sơ là nguồn sự thật (ADR-041) — agent cần thấy cấu trúc + id
// từng mục trước khi ghi; get_profile chỉ trả bản chiếu rút gọn không có id.
const getWallet: McpTool = {
  name: 'get_wallet',
  description:
    'Toàn bộ ví hồ sơ (/wallet) kèm id từng mục: basic_info (KHÔNG gồm thông tin liên lạc — email/phone/ngày sinh/địa điểm), experiences, education, certifications, skills, languages, projects. Gọi trước add_wallet_item để biết mục nào đã có và data từng loại trông thế nào.',
  scope: 'profile:read',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  run: async ({ env, auth }) => {
    const bundle = await getWalletBundle(env.DB, auth.userId);
    // F07 (ADR-214, audit run-2): scope profile:read là scope LUÔN được cấp —
    // consent connect.astro hứa 'không gồm thông tin liên lạc' nên strip email/
    // phone/dateOfBirth/location khỏi basicInfo (giữ fullName/headline/summary/
    // links nghề nghiệp). get_profile đã redact từ trước; giờ get_wallet khớp lại.
    const { email, phone, dateOfBirth, location, ...basicInfoSafe } = bundle.basicInfo?.data ?? {};
    return {
      basicInfo: bundle.basicInfo ? { ...bundle.basicInfo, data: basicInfoSafe } : null,
      experiences: bundle.experiences,
      education: bundle.education,
      certifications: bundle.certifications,
      skills: bundle.skills,
      languages: bundle.languages,
      projects: bundle.projects,
    };
  },
};

const MCP_WALLET_WRITE_LIMIT = 30; // lần / 15 phút — riêng cho kênh MCP (ADR-099)

// ADR-099: CHỈ THÊM mục ví — không update/delete qua MCP (sửa/xoá phải vào app).
const addWalletItem: McpTool = {
  name: 'add_wallet_item',
  description:
    'THÊM một mục vào ví hồ sơ (/wallet). kind ∈ basic_info | experience | education | certification | skill | language | project; data theo schema từng loại (xem get_wallet để lấy ví dụ). basic_info là mục đơn — các trường gửi vào được GỘP vào dữ liệu hiện có, không xoá trường còn lại; skill trùng tên (không phân biệt hoa thường) không tạo bản sao. Muốn sửa/xoá mục thì vào app.',
  scope: WALLET_WRITE_SCOPE,
  inputSchema: {
    type: 'object',
    required: ['kind', 'data'],
    properties: {
      kind: { type: 'string', enum: [...WALLET_KINDS] },
      data: {
        type: 'object',
        description: 'Nội dung mục theo kind — ví dụ skill: {name: "React", level: "advanced"}, basic_info: {phone: "...", location: "..."}.',
      },
    },
    additionalProperties: false,
  },
  run: async ({ env, auth }, args) => {
    if (!(await allowUserAction(env.DB, 'mcp-wallet-write', auth.userId, MCP_WALLET_WRITE_LIMIT))) {
      throw new McpToolError(
        'rate_limited',
        `Đã vượt ${MCP_WALLET_WRITE_LIMIT} lượt ghi trong 15 phút — thử lại sau hoặc sửa trong app.`
      );
    }
    const kind = typeof args.kind === 'string' ? args.kind : '';
    const data: Record<string, unknown> =
      args.data && typeof args.data === 'object' && !Array.isArray(args.data) ? { ...(args.data as Record<string, unknown>) } : {};

    // Cap payload riêng cho kênh MCP: schema ví không maxLength từng trường text,
    // không cap thì token lộ có thể nhét chuỗi ~1MB vào ví 30 lần/15 phút.
    if (JSON.stringify(data).length > 8_192) {
      throw new McpToolError('item_too_large', 'Nội dung mục quá lớn (giới hạn 8KB cho kênh MCP) — thu gọn hoặc nhập trong app.');
    }

    // Seed ví từ profile upload (ADR-054) phải chạy TRƯỚC khi đọc bundle phía
    // dưới — nếu không merge basic_info không thấy trường profile đã có (đè rỗng)
    // và dedupe skill không thấy skill profile đã seed (tạo bản sao).
    await ensureWalletSeededFromProfile(env.DB, auth.userId);

    // Kỹ năng do AI thêm luôn là 'extracted' (chờ user xác nhận trong app,
    // ADR-056) — token không được tự phong "user_confirmed"/đặt confirmedAt.
    if (kind === 'skill') {
      data.source = 'extracted';
      delete data.confirmedAt;
    }

    // basic_info là mục đơn: merge trường được gửi vào dữ liệu hiện có — agent
    // gửi {phone} không được phép làm mất fullName đã có (schema default '').
    if (kind === 'basic_info') {
      const bundle = await getWalletBundle(env.DB, auth.userId);
      const existing: Record<string, unknown> = bundle.basicInfo?.data ?? {};
      const merged: Record<string, unknown> = { ...existing };
      // F24 (ADR-214, audit run-2): tool 'chỉ THÊM' (ADR-099 pt.5) — trường ĐÃ CÓ
      // giá trị không bị ghi đè nữa; chỉ trường đang trống mới được thêm. Trước đây
      // token wallet:write lộ có thể đổi email/phone của user rồi lan vào CV tối ưu.
      const skippedExisting: string[] = [];
      for (const [key, value] of Object.entries(data)) {
        if (value === undefined || value === null) continue;
        if (typeof value === 'string' && value.trim() === '') continue;
        const current = existing[key];
        if (current !== undefined && current !== null && String(current).trim() !== '') {
          skippedExisting.push(key);
          continue;
        }
        merged[key] = value;
      }
      const saved = await saveWalletItem(env.DB, auth.userId, 'basic_info', merged);
      if (!saved.ok) throw new McpToolError(saved.code ?? 'item_invalid', saved.message ?? 'Dữ liệu mục ví không hợp lệ.');
      return { id: saved.id, kind, addedFields: Object.keys(data).length - skippedExisting.length, skippedExisting, existed: !!bundle.basicInfo };
    }

    // Skill trùng tên (case-insensitive) là bản sao — trả id cũ thay vì thêm.
    if (kind === 'skill' && typeof data.name === 'string' && data.name.trim()) {
      const name = data.name.trim();
      const bundle = await getWalletBundle(env.DB, auth.userId);
      const dup = bundle.skills.find((s) => s.data.name.trim().toLowerCase() === name.toLowerCase());
      if (dup) {
        return { id: dup.id, kind, existed: true, message: `Kỹ năng "${name}" đã có trong ví — không thêm bản sao.` };
      }
    }

    const saved = await saveWalletItem(env.DB, auth.userId, kind, data);
    if (!saved.ok) throw new McpToolError(saved.code ?? 'item_invalid', saved.message ?? 'Dữ liệu mục ví không hợp lệ.');
    return { id: saved.id, kind, existed: false };
  },
};

// 10 việc/lần: gói Free Workers cap 50 subrequest/invocation — mỗi việc 1 lượt LLM
// (kèm rotate provider khi fail) nên 25 việc chắc chắn vỡ trần ("Too many subrequests").
const MAX_JOBS_PER_RUN = 10;

const runMatch: McpTool = {
  name: 'run_match',
  description:
    'Tìm việc mới (chạy đối chiếu): chọn tối đa 25 việc phù hợp nhất (prefilter) rồi LLM chấm điểm từng việc cho hồ sơ active. Kết quả lưu lại — list_matches đọc được sau đó. Tốn quota LLM nên bị giới hạn tần suất; mỗi tài khoản có 20 lượt (lượt đầu miễn phí).',
  scope: RUN_MATCH_SCOPE,
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  run: async ({ env, auth }) => {
    // Audit LLM: DÙNG CHUNG bucket 'llm-match' với web — user không thể nhân đôi
    // quota bằng cách gọi song song 2 kênh (một user một pool).
    const matchLimit = llmLimits(env as unknown as CloudflareEnv).match15m;
    if (!(await allowUserAction(env.DB, 'llm-match', auth.userId, matchLimit))) {
      throw new McpToolError(
        'rate_limited',
        `Đã chạy quá ${matchLimit} lần trong 15 phút — thử lại sau hoặc dùng /match trong app.`
      );
    }
    const budget = await guardLlmBudget(env.DB, env as unknown as CloudflareEnv);
    if (!budget.ok) throw new McpToolError(budget.code, budget.message);
    // ADR-189 + F19 (ADR-212): credit dùng chung với web, tiêu TRƯỚC khi chạy —
    // statement atomic gộp điều kiện lượt-đầu-miễn-phí, chặn TOCTOU web×MCP.
    const owned = await getOwnedParsedProfile(env.DB, auth.userId, null);
    if (!owned.ok) throw new McpToolError(owned.code, owned.message ?? 'Chưa có hồ sơ hợp lệ.');
    const { profileId, profile } = owned;

    // Run-3 REG2: consume ĐẶT SAU bước validate rẻ (ownership profile) —
    // trước đây exit sớm ở trên làm mất credit đã trừ mà không hoàn.
    const entitlement = await consumeMatchCreditOrFirstRun(env.DB, auth.userId);
    if (!entitlement.ok) {
      throw new McpToolError('credits_exhausted', CREDITS_EXHAUSTED_MESSAGE);
    }
    let runFailed = entitlement.usedCredit;
    try {

    // ADR-188: lọc pool theo loại hình việc user quan tâm (onboarding basic_info.jobInterest)
    const bundle = await getWalletBundle(env.DB, auth.userId);
    const interest = bundle.basicInfo?.data.jobInterest ?? null;
    const employmentType = interest === 'freelance' || interest === 'full_time' ? interest : null;

    const candidates = await selectCandidateJobs(env.DB, profile, { limit: MAX_JOBS_PER_RUN, employmentType });
    const recentJobIds = await filterRecentlyMatched(
      env.DB,
      profileId,
      candidates.map((c) => c.id)
    );
    const toMatch = candidates.filter((c) => !recentJobIds.has(c.id));
    const { matches, failed, usage } = await matchProfileToJobs(env, profile, toMatch, undefined, auth.userId);
    await recordUsage(env.DB, auth.userId, usage);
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
    // F19: hoàn credit khi đã tiêu nhưng không chấm được việc mới (toàn cache / LLM hỏng hết)
    if (entitlement.usedCredit && !(toMatch.length > 0 && matches.length > 0)) {
      await refundMatchCredit(env.DB, auth.userId);
    }
    runFailed = false; // đã xử lý refund theo kết quả run xong
    const creditsLeft = await getMatchCredits(env.DB, auth.userId);
    return {
      processed: candidates.length,
      updated: matches.length,
      skipped: candidates.length - toMatch.length,
      failed,
      provider: matches[0]?.provider ?? null,
      creditsLeft,
    };
    } finally {
      // Run-3 REG2: throw bất kỳ sau consume → hoàn credit (runFailed=false nghĩa
      // là refund theo kết quả đã xử lý ở trên, không hoàn lại lần nữa)
      if (runFailed) {
        await refundMatchCredit(env.DB, auth.userId).catch(() => {});
      }
    }
  },
};

export const MCP_TOOLS: readonly McpTool[] = [listJobs, getJob, listMatches, getProfile, getWallet, addWalletItem, runMatch];
