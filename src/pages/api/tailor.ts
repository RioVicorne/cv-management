// POST /api/tailor — tạo CV tối ưu theo vị trí (FDD 5.1, US-10).
// requireUser (401) → owner check profile qua user_id → load job → LLM tier premium
// (ADR-007, tự fallback bulk) → INSERT tailored_cvs (template 'classic', ghi created_at).
// Các tầng trước khi đốt tiền premium:
//   1. reuse 24h theo input_hash (CV+JD+template+prompt version) — cache hit 0 call,
//      không tốn vé việc (forceNew để tạo lại);
//   2. vé "việc" (ADR-197): lần đầu tạo CV cho một việc = xé 1 credit → sinh vé
//      30 ngày cho (user, job); mỗi lần sinh mới thành công đếm gen_tailor,
//      tối đa 3 lần/vé (1 gốc + 2 tạo lại). Thay quota tháng 5 lượt (P1 §4).
//   3. ngân sách tháng toàn hệ (LLM_MONTHLY_BUDGET_USD) + burst 10/15p giữ nguyên (ADR-054).
// Mọi attempt (kể cả fail) ghi llm_usage để tính chi phí.

import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin, parseJsonBody } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { allowUserAction } from '@/lib/auth/rate-limit';
import { getOwnedParsedProfile } from '@/lib/profiles';
import { parseStringArray } from '@/lib/json';
import { findReusableTailoredCv, saveTailoredCv, unwrapTailoredContent } from '@/lib/tailored';
import type { TailoredCV } from '@/lib/schemas/tailored';
import { TAILOR_CACHE_VERSION, tailorCvForJob } from '@/lib/llm/tailor-cv';
import { LlmError } from '@/lib/llm/client';
import { recordUsage, toUsageAttempts } from '@/lib/llm/usage';
import { guardLlmBudget } from '@/lib/llm/quota';
import {
  bumpTicketGen,
  ensureTicket,
  FOLLOWUP_CREDITS_EXHAUSTED_MESSAGE,
  TICKET_GENS_EXHAUSTED_MESSAGE,
  ticketAllowsGen,
} from '@/lib/credits';

const TAILOR_ATTEMPT_LIMIT = 10;

/** Cache key 24h: hash (structured profile + JD + template + prompt/model version). */
async function tailorInputHash(structuredProfileJson: string, jobDescription: string): Promise<string> {
  const data = new TextEncoder().encode(`${TAILOR_CACHE_VERSION}\n${structuredProfileJson}\n${jobDescription}\nclassic`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const POST: APIRoute = async ({ request, locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);

  if (!(await allowUserAction(env.DB, 'llm-tailor', user.id, TAILOR_ATTEMPT_LIMIT))) {
    return apiError(429, 'rate_limited', 'Bạn đã tạo quá nhiều CV trong thời gian ngắn — vui lòng thử lại sau ít phút.');
  }

  const parsed = await parseJsonBody<{ profileId?: unknown; jobId?: unknown; forceNew?: unknown }>(request);
  if (!parsed.ok) return parsed.response;
  const { profileId: profileIdRaw, jobId, forceNew } = parsed.body;
  if (typeof jobId !== 'string') {
    return apiError(400, 'missing_jobId', 'Cần jobId (string).');
  }
  const isForceNew = forceNew === true;

  // profileId tuỳ chọn — thiếu thì dùng profile active (nhất quán với /api/match)
  const requestedProfileId = typeof profileIdRaw === 'string' ? profileIdRaw : null;
  const owned = await getOwnedParsedProfile(env.DB, user.id, requestedProfileId);
  if (!owned.ok) return apiError(owned.status, owned.code, owned.message);
  const { profileId, profile } = owned;

  const jobRow = await env.DB.prepare('SELECT title, skills_json, description FROM jobs WHERE id = ?')
    .bind(jobId)
    .first<{ title: string; skills_json: string; description: string }>();
  if (!jobRow) return apiError(404, 'job_not_found', 'Không tìm thấy việc làm.');

  // ---- Tầng 1: reuse 24h theo input_hash (0 call LLM, 0 quota) ----
  const inputHash = await tailorInputHash(JSON.stringify(profile), jobRow.description);
  if (!isForceNew) {
    const reusable = await findReusableTailoredCv(env.DB, profileId, inputHash);
    if (reusable) {
      const unwrapped = unwrapTailoredContent(reusable.content_json);
      await recordUsage(env.DB, user.id, [], { task: 'tailor' }); // cache_hit=1 — đo tỷ lệ hit
      return Response.json(
        { id: reusable.id, cv: unwrapped.cv, provider: unwrapped.provider ?? 'cache', reused: true },
        { status: 200 }
      );
    }
  }

  // ---- Tầng 2: vé "việc" (ADR-197) — xé vé lần đầu cho việc, đếm lần sinh mới ----
  const ensure = await ensureTicket(env.DB, user.id, jobId);
  if (!ensure.ok) return apiError(429, 'followup_credits_exhausted', FOLLOWUP_CREDITS_EXHAUSTED_MESSAGE);
  const ticket = ensure.ticket;
  if (!(await ticketAllowsGen(env.DB, ticket.id, 'tailor'))) {
    return apiError(429, 'ticket_gens_exhausted', TICKET_GENS_EXHAUSTED_MESSAGE);
  }

  // ---- Tầng 3: ngân sách tháng toàn hệ ----
  const budget = await guardLlmBudget(env.DB, env);
  if (!budget.ok) return apiError(429, budget.code, budget.message);

  // skills_json hỏng → mảng rỗng, vẫn tailor theo description
  const skills = parseStringArray(jobRow.skills_json);

  let tailored: { cv: TailoredCV; provider: string; usage: Awaited<ReturnType<typeof tailorCvForJob>>['usage'] };
  try {
    tailored = await tailorCvForJob(env, {
      profile,
      job: { title: jobRow.title, skills, description: jobRow.description },
      userId: user.id,
    });
  } catch (err) {
    if (err instanceof LlmError) {
      console.error('[tailor] LLM thất bại:', err.attempts);
      await recordUsage(env.DB, user.id, toUsageAttempts('tailor', err.attempts)); // fail vẫn tốn tiền thật
      return apiError(502, 'llm_failed', 'Không tạo được CV tối ưu lúc này — AI provider gặp lỗi. Vui lòng thử lại.', {
        detail: err.message,
      });
    }
    throw err;
  }

  const id = await saveTailoredCv(env.DB, profileId, jobId, tailored.cv, tailored.provider, inputHash);
  await recordUsage(env.DB, user.id, tailored.usage);
  await bumpTicketGen(env.DB, ticket.id, 'tailor'); // sinh mới thành công mới đếm (ADR-197)

  return Response.json({ id, cv: tailored.cv, provider: tailored.provider }, { status: 201 });
};
