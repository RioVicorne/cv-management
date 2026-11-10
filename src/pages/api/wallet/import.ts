import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { allowUserAction } from '@/lib/auth/rate-limit';
import { normalizeText, parseCvFile } from '@/lib/parsers';
import { extractProfile } from '@/lib/llm/extract-profile';
import { LlmError } from '@/lib/llm/client';
import { toUsageAttempts } from '@/lib/llm/usage';
import { guardLlmBudget } from '@/lib/llm/quota';
import { recordUsage } from '@/lib/llm/usage';
import { getWalletBundle, planWalletImport, saveWalletImportBatch } from '@/lib/wallet';

// POST /api/wallet/import (ADR-049) — nhập CV file (pdf/docx/txt) rồi TÁCH thành
// các giấy tờ trong ví: LLM extract (tier bulk, 1 call) → planWalletImport điền
// các phần còn trống (không đè dữ liệu user đã có) → saveWalletImportBatch ghi
// CẢ LOẠT trong một db.batch (transaction) + một lần chiếu projection (ADR-054).
// Cap theo ADR-048 (file 5MB, text 200k ký tự) — chống đốt quota LLM/R2.
// Mỗi lần gọi = 1 call LLM bulk → rate limit theo user (ADR-054; ADR-056 tách
// riêng action 'wallet-import' thay vì chung 'llm-extract' với POST /api/cv).

const MAX_CV_FILE_BYTES = 5 * 1024 * 1024;
const MAX_CV_TEXT_CHARS = 200_000;
const EXTRACT_ATTEMPT_LIMIT = 5;

const KIND_LABELS: Record<string, string> = {
  basic_info: 'hồ sơ cơ bản',
  experience: 'kinh nghiệm',
  education: 'học vấn',
  certification: 'chứng chỉ',
  skill: 'kỹ năng',
  language: 'ngoại ngữ',
  project: 'dự án',
};

export const POST: APIRoute = async ({ request, locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');

  const env = getEnv(locals);

  if (!(await allowUserAction(env.DB, 'wallet-import', user.id, EXTRACT_ATTEMPT_LIMIT))) {
    return apiError(429, 'rate_limited', 'Bạn đã nhập quá nhiều CV trong thời gian ngắn — vui lòng thử lại sau ít phút.');
  }

  // F29 (ADR-213): budget tháng chặn cả đường extract này (trước đây thiếu guard)
  const budget = await guardLlmBudget(env.DB, env);
  if (!budget.ok) return apiError(429, budget.code, budget.message);

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return apiError(400, 'invalid_request', 'Yêu cầu phải là multipart/form-data.');
  }

  const file = formData.get('file');
  if (!(file instanceof File) || file.size === 0) {
    return apiError(400, 'missing_input', 'Thiếu file CV (pdf/docx/txt).');
  }
  if (file.size > MAX_CV_FILE_BYTES) {
    return apiError(413, 'cv_file_too_large', 'File CV quá lớn — tối đa 5MB.');
  }

  let rawText: string;
  try {
    rawText = normalizeText(await parseCvFile(file)).slice(0, MAX_CV_TEXT_CHARS);
  } catch (err) {
    return apiError(400, 'parse_failed', `Parse CV thất bại: ${(err as Error).message}`);
  }

  let profile;
  let provider: string;
  try {
    const extracted = await extractProfile(rawText, env, user.id);
    await recordUsage(env.DB, user.id, extracted.usage);
    profile = extracted.profile;
    provider = extracted.provider;
  } catch (err) {
    console.error('[wallet-import] extract failed:', err);
    // F27 (ADR-213): attempt lỗi vẫn đốt token thật — ghi để budget không đếm thiếu
    if (err instanceof LlmError) {
      await recordUsage(env.DB, user.id, toUsageAttempts('extract', err.attempts));
    }
    return apiError(502, 'llm_failed', 'Trích xuất bằng AI thất bại — vui lòng thử lại sau.');
  }

  const bundle = await getWalletBundle(env.DB, user.id);
  const plan = planWalletImport(profile, bundle);

  let result;
  try {
    result = await saveWalletImportBatch(env.DB, user.id, { basic: plan.basic, items: plan.items });
  } catch (err) {
    console.error('[wallet-import] save failed:', err);
    return apiError(500, 'db_failed', 'Lưu vào ví thất bại.');
  }

  const imported: Record<string, number> = {};
  for (const [kind, n] of Object.entries(result.saved)) {
    if (!n) continue;
    imported[KIND_LABELS[kind] ?? kind] = (imported[KIND_LABELS[kind] ?? kind] ?? 0) + n;
  }
  const skipped = [...plan.skipped];
  for (const [kind, n] of Object.entries(result.invalid)) {
    if (!n) continue;
    skipped.push(`${KIND_LABELS[kind] ?? kind}: ${n} mục không hợp lệ bị bỏ qua`);
  }

  return Response.json({ ok: true, imported, skipped, provider });
};
