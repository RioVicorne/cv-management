import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { allowUserAction } from '@/lib/auth/rate-limit';
import { normalizeText, parseCvFile } from '@/lib/parsers';
import { parseCVProfile, type CVProfile } from '@/lib/schemas/profile';
import { extractProfile } from '@/lib/llm/extract-profile';
import { LlmError } from '@/lib/llm/client';
import { toUsageAttempts } from '@/lib/llm/usage';
import { recordUsage } from '@/lib/llm/usage';
import { guardLlmBudget } from '@/lib/llm/quota';
import { cvFileKey, putCvFile } from '@/lib/r2';

// ADR-048: cap kích thước đầu vào — chống đốt R2/quota LLM bằng file/text khổng lồ
// (hard constraint #3). Text sau parse cũng cắt theo cùng trần trước khi đưa vào LLM.
const MAX_CV_FILE_BYTES = 5 * 1024 * 1024; // 5MB — đủ cho CV pdf/docx thật
const MAX_CV_TEXT_CHARS = 200_000; // ~200KB text — dư ngữ cảnh cho một CV
// ADR-054: mỗi lần gọi = 1 call LLM bulk → rate limit theo user (ADR-056 tách
// riêng action 'cv-upload' thay vì chung 'llm-extract' với /api/wallet/import).
const EXTRACT_ATTEMPT_LIMIT = 5;

export const POST: APIRoute = async ({ request, locals, url }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();
  if (!assertSameOrigin(request, url)) return apiError(403, 'origin_mismatch', 'Yêu cầu không hợp lệ.');

  const env = getEnv(locals);

  if (!(await allowUserAction(env.DB, 'cv-upload', user.id, EXTRACT_ATTEMPT_LIMIT))) {
    return apiError(429, 'rate_limited', 'Bạn đã tải lên quá nhiều CV trong thời gian ngắn — vui lòng thử lại sau ít phút.');
  }

  // F29 (ADR-213): budget tháng cũng phải chặn extract — 2 route extract là 2 trong
  // 3 đường LLM duy nhất thiếu guard (kẹt ngân sách vẫn tiêu tiếp, audit run-2)
  const cvBudget = await guardLlmBudget(env.DB, env);
  if (!cvBudget.ok) return apiError(429, cvBudget.code, cvBudget.message);

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return apiError(400, 'invalid_request', 'Yêu cầu phải là multipart/form-data.');
  }

  // FDD 1.1: nhận file (pdf/docx/txt) HOẶC văn bản dán trực tiếp
  const file = formData.get('file');
  const pastedText = formData.get('text');
  let rawText: string;
  let fileKey: string | null = null;
  let fileName: string | null = null;

  try {
    if (file instanceof File && file.size > 0) {
      if (file.size > MAX_CV_FILE_BYTES) {
        return apiError(413, 'cv_file_too_large', 'File CV quá lớn — tối đa 5MB.');
      }
      fileName = file.name;
      rawText = normalizeText(await parseCvFile(file)).slice(0, MAX_CV_TEXT_CHARS);
      // lưu file gốc vào R2
      fileKey = cvFileKey(user.id, file.name);
      await putCvFile(env.STORAGE, fileKey, file);
    } else if (typeof pastedText === 'string' && pastedText.trim().length > 0) {
      if (pastedText.length > MAX_CV_TEXT_CHARS) {
        return apiError(413, 'cv_text_too_long', 'Nội dung dán quá dài — tối đa 200.000 ký tự.');
      }
      rawText = normalizeText(pastedText);
    } else {
      return apiError(400, 'missing_input', 'Thiếu file hoặc nội dung văn bản CV.');
    }
  } catch (err) {
    return apiError(400, 'parse_failed', `Parse CV thất bại: ${(err as Error).message}`);
  }

  // FDD 1.3: LLM trích xuất structured profile
  let profile: CVProfile;
  let provider: string;
  try {
    const extracted = await extractProfile(rawText, env, user.id);
    await recordUsage(env.DB, user.id, extracted.usage);
    profile = extracted.profile;
    provider = extracted.provider;
  } catch (err) {
    console.error('[cv] extract failed:', err);
    // F27 (ADR-213): attempt lỗi vẫn đốt token thật — ghi đủ để budget/dashboard không đếm thiếu
    if (err instanceof LlmError) {
      await recordUsage(env.DB, user.id, toUsageAttempts('extract', err.attempts));
    }
    return apiError(502, 'llm_failed', `Trích xuất bằng AI thất bại: ${(err as Error).message}`);
  }

  const id = crypto.randomUUID();
  await env.DB.prepare(
    `INSERT INTO profiles (id, user_id, file_key, file_name, raw_text, structured_json)
     VALUES (?, ?, ?, ?, ?, ?)`
  )
    .bind(id, user.id, fileKey, fileName, rawText, JSON.stringify(profile))
    .run();

  // profile đầu tiên tự thành active
  await env.DB.prepare(
    `UPDATE users SET active_profile_id = ? WHERE id = ? AND active_profile_id IS NULL`
  )
    .bind(id, user.id)
    .run();

  return Response.json({ id, profile, provider }, { status: 201 });
};

export const GET: APIRoute = async ({ locals }) => {
  const user = requireUser(locals);
  if (!user) return apiUnauthorized();

  const env = getEnv(locals);
  const { results } = await env.DB.prepare(
    `SELECT id, file_name, structured_json, created_at FROM profiles
     WHERE user_id = ? ORDER BY created_at DESC`
  )
    .bind(user.id)
    .all<{ id: string; file_name: string | null; structured_json: string; created_at: string }>();

  const profiles = results.map((r) => {
    const profile = parseCVProfile(r.structured_json);
    return {
      id: r.id,
      fileName: r.file_name,
      fullName: profile?.fullName ?? '',
      headline: profile?.headline ?? '',
      skillsCount: profile?.skills.length ?? 0,
      createdAt: r.created_at,
    };
  });
  return Response.json({ profiles });
};
