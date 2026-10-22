import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, apiUnauthorized, assertSameOrigin } from '@/lib/api';
import { requireUser } from '@/lib/auth/session';
import { allowUserAction } from '@/lib/auth/rate-limit';
import { normalizeText, parseCvFile } from '@/lib/parsers';
import { extractProfile } from '@/lib/llm/extract-profile';
import { getWalletBundle, planWalletImport, saveWalletItem } from '@/lib/wallet';

// POST /api/wallet/import (ADR-049) — nhập CV file (pdf/docx/txt) rồi TÁCH thành
// các giấy tờ trong ví: LLM extract (tier bulk, 1 call) → planWalletImport điền
// các phần còn trống (không đè dữ liệu user đã có) → saveWalletItem từng mục để
// hưởng validate + write-through projection sẵn có. Cap theo ADR-048 (file 5MB,
// text 200k ký tự) — chống đốt quota LLM/R2.
// ADR-054: mỗi lần gọi = 1 call LLM bulk → rate limit chung 'llm-extract' với
// POST /api/cv, 5 lượt / 15 phút / user.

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

  if (!(await allowUserAction(env.DB, 'llm-extract', user.id, EXTRACT_ATTEMPT_LIMIT))) {
    return apiError(429, 'rate_limited', 'Bạn đã nhập quá nhiều CV trong thời gian ngắn — vui lòng thử lại sau ít phút.');
  }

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
    const extracted = await extractProfile(rawText, env);
    profile = extracted.profile;
    provider = extracted.provider;
  } catch (err) {
    console.error('[wallet-import] extract failed:', err);
    return apiError(502, 'llm_failed', 'Trích xuất bằng AI thất bại — vui lòng thử lại sau.');
  }

  const bundle = await getWalletBundle(env.DB, user.id);
  const plan = planWalletImport(profile, bundle);

  const imported: Record<string, number> = {};
  const push = (kind: string) => {
    imported[KIND_LABELS[kind] ?? kind] = (imported[KIND_LABELS[kind] ?? kind] ?? 0) + 1;
  };

  try {
    if (plan.basic) {
      const r = await saveWalletItem(env.DB, user.id, 'basic_info', plan.basic);
      if (!r.ok) return apiError(r.status, r.code, r.message, r.issues ? { issues: r.issues } : undefined);
      push('basic_info');
    }
    for (const item of plan.items) {
      const r = await saveWalletItem(env.DB, user.id, item.kind, item.data);
      if (!r.ok) {
        // Một mục schema lệch (dữ liệu cũ/lạ) không chặn phần còn lại — ghi skip.
        plan.skipped.push(`${KIND_LABELS[item.kind] ?? item.kind}: một mục không hợp lệ bị bỏ qua`);
        continue;
      }
      push(item.kind);
    }
  } catch (err) {
    console.error('[wallet-import] save failed:', err);
    return apiError(500, 'db_failed', 'Lưu vào ví thất bại.');
  }

  return Response.json({ ok: true, imported, skipped: plan.skipped, provider });
};
