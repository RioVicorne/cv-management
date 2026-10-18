// ADR-015 — hoàn tất onboarding: tạo profile thủ công từ form (không có file CV)
// hoặc đánh dấu bỏ qua. Profile tạo ở đây được trỏ thành active_profile_id (nếu chưa
// có) nên matching/roadmap/tailoring dùng được ngay như profile từ CV upload —
// cả ba tính năng chỉ đọc structured_json.

import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { requireUser } from '@/lib/auth/session';
import { cvProfileSchema } from '@/lib/schemas/profile';
import { personalFileName, profileToText } from '@/lib/profile-text';

export const POST: APIRoute = async ({ request, locals }) => {
  const user = requireUser(locals);
  if (!user) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const env = getEnv(locals);

  let body: { profile?: unknown; skip?: unknown };
  try {
    body = (await request.json()) as { profile?: unknown; skip?: unknown };
  } catch {
    return Response.json({ error: 'Body phải là JSON' }, { status: 400 });
  }

  // Bỏ qua onboarding: chỉ đánh dấu đã hoàn tất, không tạo profile
  if (body.skip === true) {
    await env.DB.prepare('UPDATE users SET onboarded = 1 WHERE id = ?').bind(user.id).run();
    return Response.json({ ok: true, skipped: true });
  }

  const parsed = cvProfileSchema.safeParse(body.profile);
  if (!parsed.success) {
    return Response.json(
      { error: 'Hồ sơ không hợp lệ', issues: parsed.error.issues.slice(0, 5) },
      { status: 400 }
    );
  }
  const profile = parsed.data;

  const id = crypto.randomUUID();
  // file_name mô tả rõ nguồn gốc (trang /profiles hiển thị nhãn này thay cho tên file)
  const fileName = personalFileName(profile.fullName, user.name || user.email);
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO profiles (id, user_id, file_key, file_name, raw_text, structured_json)
       VALUES (?, ?, NULL, ?, ?, ?)`
    ).bind(id, user.id, fileName, profileToText(profile), JSON.stringify(profile)),
    // profile đầu tiên → thành active (giống POST /api/cv); đánh dấu đã onboarding
    env.DB.prepare(
      `UPDATE users SET onboarded = 1, active_profile_id = COALESCE(active_profile_id, ?)
       WHERE id = ?`
    ).bind(id, user.id),
  ]);

  return Response.json({ id, profile }, { status: 201 });
};
