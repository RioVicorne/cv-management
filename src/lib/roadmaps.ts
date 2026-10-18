// Service tầng roadmaps (D1) — TTL cache + lưu + lookup cho route (review P2-1).

import { ROADMAP_TTL_DAYS } from '@/lib/matching/constants';
import { parseRoadmap, type Roadmap } from '@/lib/schemas/roadmap';

/** Roadmap của match còn mới hơn `ttlDays` ngày (cache hit) — null nếu chưa có/hết hạn/hỏng. */
export async function getFreshRoadmap(
  db: D1Database,
  matchId: string,
  ttlDays: number = ROADMAP_TTL_DAYS
): Promise<{ id: string; roadmap: Roadmap } | null> {
  const row = await db
    .prepare(
      `SELECT id, plan_json FROM roadmaps
       WHERE match_id = ? AND created_at > datetime('now', '-' || ? || ' days')
       ORDER BY created_at DESC LIMIT 1`
    )
    .bind(matchId, ttlDays)
    .first<{ id: string; plan_json: string }>();
  if (!row) return null;
  const roadmap = parseRoadmap(row.plan_json);
  return roadmap ? { id: row.id, roadmap } : null;
}

export async function saveRoadmap(db: D1Database, matchId: string, roadmap: Roadmap): Promise<string> {
  const id = crypto.randomUUID();
  await db.prepare('INSERT INTO roadmaps (id, match_id, plan_json) VALUES (?, ?, ?)').bind(id, matchId, JSON.stringify(roadmap)).run();
  return id;
}

/** Roadmap mới nhất của match thuộc sở hữu user (GET) — null nếu không có quyền/không có. */
export async function getOwnedLatestRoadmap(
  db: D1Database,
  userId: string,
  matchId: string
): Promise<{ id: string; roadmap: Roadmap } | null> {
  const row = await db
    .prepare(
      `SELECT r.id, r.plan_json
       FROM roadmaps r
       JOIN matches m ON m.id = r.match_id
       JOIN profiles p ON p.id = m.profile_id
       WHERE r.match_id = ? AND p.user_id = ?
       ORDER BY r.created_at DESC LIMIT 1`
    )
    .bind(matchId, userId)
    .first<{ id: string; plan_json: string }>();
  if (!row) return null;
  const roadmap = parseRoadmap(row.plan_json);
  return roadmap ? { id: row.id, roadmap } : null;
}
