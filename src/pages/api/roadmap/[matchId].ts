// API lộ trình học (FDD 4.2, US-08):
// - POST /api/roadmap/:matchId — sinh lộ trình cho match (yêu cầu đăng nhập + sở hữu);
//   roadmap tạo trong 7 ngày thì trả lại cái mới nhất, không tốn tiền LLM.
// - GET  /api/roadmap/:matchId — trả roadmap mới nhất của match (404 nếu chưa có).
// Quyền sở hữu xác minh qua JOIN matches → profiles → user_id (mọi dữ liệu user
// đều khóa bởi user_id theo ADR-006).

import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { parseCVProfile } from '@/lib/schemas/profile';
import { generateRoadmap } from '@/lib/llm/generate-roadmap';
import { allowUserAction } from '@/lib/auth/rate-limit';
import { recordUsage, toUsageAttempts } from '@/lib/llm/usage';
import { guardLlmBudget, llmLimits } from '@/lib/llm/quota';
import { LlmError } from '@/lib/llm/client';
import type { Roadmap } from '@/lib/schemas/roadmap';
import { getOwnedMatch } from '@/lib/matches';
import { getFreshRoadmap, getOwnedLatestRoadmap, saveRoadmap } from '@/lib/roadmaps';
import {
  bumpTicketGen,
  ensureTicket,
  FOLLOWUP_CREDITS_EXHAUSTED_MESSAGE,
  TICKET_GENS_EXHAUSTED_MESSAGE,
  ticketAllowsGen,
} from '@/lib/credits';

export const POST: APIRoute = async ({ params, locals, request, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');
  const env = getEnv(locals);
  const matchId = params.matchId!;

  // Xác minh quyền sở hữu: match phải thuộc profile của user này
  const match = await getOwnedMatch(env.DB, user.id, matchId);
  if (!match) return apiError(404, 'not_found', 'Không tìm thấy match.');

  // Audit LLM: burst theo user + ngân sách tháng — ĐẶT TRƯỚC cache check để
  // spam route bị chặn cả khi chỉ nhận lại bản cache (cache vẫn 0 call LLM).
  if (!(await allowUserAction(env.DB, 'llm-roadmap', user.id, llmLimits(env).roadmap15m))) {
    return apiError(429, 'rate_limited', 'Bạn đã tạo quá nhiều lộ trình trong thời gian ngắn — thử lại sau ít phút.');
  }
  const budget = await guardLlmBudget(env.DB, env);
  if (!budget.ok) return apiError(429, budget.code, budget.message);

  // Roadmap còn "mới" (≤ TTL) → trả lại cái mới nhất, không tốn tiền LLM
  const cached = await getFreshRoadmap(env.DB, matchId);
  if (cached) {
    // bảng roadmaps không lưu provider — đánh dấu 'cache' để client biết là tái sử dụng
    return Response.json({ id: cached.id, roadmap: cached.roadmap, provider: 'cache' });
  }

  // ADR-269: bấm công cụ nào trước thì công cụ đó xé vé — chưa có vé cho việc
  // này thì xé ngay (trừ 1 credit việc); hết credit mới chặn kèm CTA nạp.
  const ensure = await ensureTicket(env.DB, user.id, match.jobId);
  if (!ensure.ok) return apiError(429, 'followup_credits_exhausted', FOLLOWUP_CREDITS_EXHAUSTED_MESSAGE);
  const ticket = ensure.ticket;
  if (!(await ticketAllowsGen(env.DB, ticket.id, 'roadmap'))) {
    return apiError(429, 'ticket_gens_exhausted', TICKET_GENS_EXHAUSTED_MESSAGE);
  }

  const profile = parseCVProfile(match.profile);

  // Sinh lộ trình mới (missingSkills rỗng → generateRoadmap tự trả steps rỗng, không gọi LLM).
  // `usage` khai báo ở function scope: dòng bumpTicketGen dưới try cần đọc sau khối —
  // để `generated` trong try thì ngoài scope → TS2304 + ReferenceError runtime (F12).
  let roadmap: Roadmap;
  let provider: string;
  let generatedUsage: Awaited<ReturnType<typeof generateRoadmap>>['usage'] = [];
  try {
    const generated = await generateRoadmap(env, {
      jobTitle: match.jobTitle,
      jobSkills: match.jobSkills,
      missingSkills: match.missingSkills,
      // D1 không tách "bắt buộc" vs "nên có" trong skills_json → coi cả list JD là yêu cầu,
      // để LLM tự phân loại priority theo ngữ cảnh (xấp xỉ chấp nhận được ở MVP)
      requiredSkills: match.jobSkills,
      profileSummary: profile?.summary ?? '',
      profileSkills: profile?.skills ?? [],
      userId: user.id,
    });
    roadmap = generated.roadmap;
    provider = generated.provider;
    generatedUsage = generated.usage;
    await recordUsage(env.DB, user.id, generated.usage);
  } catch (err) {
    console.error('[roadmap] generate failed:', err);
    if (err instanceof LlmError) {
      await recordUsage(env.DB, user.id, toUsageAttempts('roadmap', err.attempts));
    }
    return apiError(502, 'llm_failed', 'Không sinh được lộ trình lúc này — AI provider gặp lỗi. Vui lòng thử lại.', {
      detail: (err as Error).message,
    });
  }

  const id = await saveRoadmap(env.DB, matchId, roadmap);
  // ADR-197: đếm lần sinh mới khi LLM thực sự chạy — missingSkills rỗng thì
  // generateRoadmap trả steps rỗng 0 call, không tốn lượt.
  if (generatedUsage.length > 0) await bumpTicketGen(env.DB, ticket.id, 'roadmap');

  return Response.json({ id, roadmap, provider }, { status: 201 });
};

export const GET: APIRoute = async ({ params, locals }) => {
  // GET cũng yêu cầu đăng nhập + sở hữu — roadmap là dữ liệu user, không leak qua matchId đoán được
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  const env = getEnv(locals);

  const row = await getOwnedLatestRoadmap(env.DB, user.id, params.matchId!);
  if (!row) return apiError(404, 'not_found', 'Chưa có lộ trình cho match này.');

  return Response.json({ id: row.id, roadmap: row.roadmap });
};
