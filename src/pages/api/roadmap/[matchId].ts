// API lộ trình học (FDD 4.2, US-08):
// - POST /api/roadmap/:matchId — sinh lộ trình cho match (yêu cầu đăng nhập + sở hữu);
//   roadmap tạo trong 7 ngày thì trả lại cái mới nhất, không tốn tiền LLM.
// - GET  /api/roadmap/:matchId — trả roadmap mới nhất của match (404 nếu chưa có).
// Quyền sở hữu xác minh qua JOIN matches → profiles → user_id (mọi dữ liệu user
// đều khóa bởi user_id theo ADR-006).

import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { requireUser } from '@/lib/auth/session';
import { parseCVProfile } from '@/lib/schemas/profile';
import { parseRoadmap, type Roadmap } from '@/lib/schemas/roadmap';
import { generateRoadmap } from '@/lib/llm/generate-roadmap';

// Tuổi thọ cache roadmap: còn mới hơn 7 ngày → tái sử dụng thay vì gọi LLM lại.
const ROADMAP_TTL_DAYS = 7;

interface OwnedMatchRow {
  missing_skills_json: string;
  job_title: string;
  job_skills_json: string;
  profile_structured_json: string;
}

/** Parse JSON mảng chuỗi an toàn (skills_json / missing_skills_json từ D1). */
function parseStringArray(json: string): string[] {
  try {
    const parsed: unknown = JSON.parse(json);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

export const POST: APIRoute = async ({ params, locals }) => {
  const user = requireUser(locals);
  if (!user) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const env = getEnv(locals);
  const matchId = params.matchId!;

  // Xác minh quyền sở hữu: match phải thuộc profile của user này
  const match = await env.DB.prepare(
    `SELECT m.missing_skills_json,
            j.title AS job_title, j.skills_json AS job_skills_json,
            p.structured_json AS profile_structured_json
     FROM matches m
     JOIN profiles p ON p.id = m.profile_id
     JOIN jobs j ON j.id = m.job_id
     WHERE m.id = ? AND p.user_id = ?`
  )
    .bind(matchId, user.id)
    .first<OwnedMatchRow>();
  if (!match) return Response.json({ error: 'not_found' }, { status: 404 });

  // Roadmap còn "mới" (≤ 7 ngày) → trả lại cái mới nhất, không tốn tiền LLM
  const cached = await env.DB.prepare(
    `SELECT id, plan_json FROM roadmaps
     WHERE match_id = ? AND created_at > datetime('now', '-' || ? || ' days')
     ORDER BY created_at DESC LIMIT 1`
  )
    .bind(matchId, ROADMAP_TTL_DAYS)
    .first<{ id: string; plan_json: string }>();
  if (cached) {
    const roadmap = parseRoadmap(cached.plan_json);
    if (roadmap) {
      // bảng roadmaps không lưu provider — đánh dấu 'cache' để client biết là tái sử dụng
      return Response.json({ id: cached.id, roadmap, provider: 'cache' });
    }
  }

  const profile = parseCVProfile(match.profile_structured_json);
  const jobSkills = parseStringArray(match.job_skills_json);

  // Sinh lộ trình mới (missingSkills rỗng → generateRoadmap tự trả steps rỗng, không gọi LLM)
  let roadmap: Roadmap;
  let provider: string;
  try {
    const generated = await generateRoadmap(env, {
      jobTitle: match.job_title,
      jobSkills,
      missingSkills: parseStringArray(match.missing_skills_json),
      // D1 không tách "bắt buộc" vs "nên có" trong skills_json → coi cả list JD là yêu cầu,
      // để LLM tự phân loại priority theo ngữ cảnh (xấp xỉ chấp nhận được ở MVP)
      requiredSkills: jobSkills,
      profileSummary: profile?.summary ?? '',
      profileSkills: profile?.skills ?? [],
    });
    roadmap = generated.roadmap;
    provider = generated.provider;
  } catch (err) {
    console.error('[roadmap] generate failed:', err);
    return Response.json(
      { error: `Sinh lộ trình bằng AI thất bại: ${(err as Error).message}` },
      { status: 502 }
    );
  }

  const id = crypto.randomUUID();
  await env.DB.prepare('INSERT INTO roadmaps (id, match_id, plan_json) VALUES (?, ?, ?)')
    .bind(id, matchId, JSON.stringify(roadmap))
    .run();

  return Response.json({ id, roadmap, provider }, { status: 201 });
};

export const GET: APIRoute = async ({ params, locals }) => {
  // GET cũng yêu cầu đăng nhập + sở hữu — roadmap là dữ liệu user, không leak qua matchId đoán được
  const user = requireUser(locals);
  if (!user) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const env = getEnv(locals);

  const row = await env.DB.prepare(
    `SELECT r.id, r.plan_json, r.created_at
     FROM roadmaps r
     JOIN matches m ON m.id = r.match_id
     JOIN profiles p ON p.id = m.profile_id
     WHERE r.match_id = ? AND p.user_id = ?
     ORDER BY r.created_at DESC LIMIT 1`
  )
    .bind(params.matchId!, user.id)
    .first<{ id: string; plan_json: string; created_at: string }>();
  if (!row) return Response.json({ error: 'not_found' }, { status: 404 });

  const roadmap = parseRoadmap(row.plan_json);
  if (!roadmap) return Response.json({ error: 'not_found' }, { status: 404 });

  return Response.json({ id: row.id, roadmap, createdAt: row.created_at });
};
