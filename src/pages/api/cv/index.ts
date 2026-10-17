import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { requireUser } from '@/lib/auth/session';
import { normalizeText, parseCvFile } from '@/lib/parsers';
import { parseCVProfile, type CVProfile } from '@/lib/schemas/profile';
import { extractProfile } from '@/lib/llm/extract-profile';
import { cvFileKey, putCvFile } from '@/lib/r2';

export const POST: APIRoute = async ({ request, locals }) => {
  const user = requireUser(locals);
  if (!user) return Response.json({ error: 'unauthorized' }, { status: 401 });

  const env = getEnv(locals);

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return Response.json({ error: 'Yêu cầu phải là multipart/form-data' }, { status: 400 });
  }

  // FDD 1.1: nhận file (pdf/docx/txt) HOẶC văn bản dán trực tiếp
  const file = formData.get('file');
  const pastedText = formData.get('text');
  let rawText: string;
  let fileKey: string | null = null;
  let fileName: string | null = null;

  try {
    if (file instanceof File && file.size > 0) {
      fileName = file.name;
      rawText = normalizeText(await parseCvFile(file));
      // lưu file gốc vào R2
      fileKey = cvFileKey(user.id, file.name);
      await putCvFile(env.STORAGE, fileKey, file);
    } else if (typeof pastedText === 'string' && pastedText.trim().length > 0) {
      rawText = normalizeText(pastedText);
    } else {
      return Response.json({ error: 'Thiếu file hoặc nội dung văn bản CV' }, { status: 400 });
    }
  } catch (err) {
    return Response.json(
      { error: `Parse CV thất bại: ${(err as Error).message}` },
      { status: 400 }
    );
  }

  // FDD 1.3: LLM trích xuất structured profile
  let profile: CVProfile;
  let provider: string;
  try {
    const extracted = await extractProfile(rawText, env);
    profile = extracted.profile;
    provider = extracted.provider;
  } catch (err) {
    console.error('[cv] extract failed:', err);
    return Response.json(
      { error: `Trích xuất bằng AI thất bại: ${(err as Error).message}` },
      { status: 502 }
    );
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
  if (!user) return Response.json({ error: 'unauthorized' }, { status: 401 });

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
