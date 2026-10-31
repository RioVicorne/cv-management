// Module 2 — Occupation & Career Taxonomy + user contexts (ADR-134/135, Phase 1).
// Taxonomy là MỘT bảng occupations tự tham chiếu; service chỉ đọc/ghi qua đây,
// không biết nghề cụ thể nào (seed là dữ liệu thuần trong migration 0014).
// Matching/assessment sau này đọc occupation_skills/user_occupation_contexts
// từ module này — KHÔNG lặp logic catalog ở chỗ khác.

export interface OccupationNode {
  id: string;
  parentId: string | null;
  kind: 'industry' | 'family' | 'occupation' | 'specialization';
  code: string;
  name: string;
  nameVi: string | null;
  defaultTrackId: string | null;
}

interface OccupationRow {
  id: string;
  parent_id: string | null;
  kind: string;
  code: string;
  name: string;
  name_vi: string | null;
  default_track_id: string | null;
  aliases_json: string;
  description: string | null;
}

function toNode(row: OccupationRow): OccupationNode {
  return {
    id: row.id,
    parentId: row.parent_id,
    kind: row.kind as OccupationNode['kind'],
    code: row.code,
    name: row.name,
    nameVi: row.name_vi,
    defaultTrackId: row.default_track_id,
  };
}

export interface OccupationSearchParams {
  q?: string;
  kind?: string;
  parentId?: string;
  limit?: number;
  offset?: number;
}

/** Tìm node taxonomy active (public catalog — không trả rubric/weights). */
export async function searchOccupations(db: D1Database, params: OccupationSearchParams): Promise<OccupationNode[]> {
  const conditions = ["o.status = 'active'"];
  const binds: unknown[] = [];
  if (params.q) {
    conditions.push("(o.name LIKE ? ESCAPE '\\' OR o.name_vi LIKE ? ESCAPE '\\' OR o.aliases_json LIKE ? ESCAPE '\\')");
    const like = `%${params.q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    binds.push(like, like, like);
  }
  if (params.kind) {
    conditions.push('o.kind = ?');
    binds.push(params.kind);
  }
  if (params.parentId) {
    conditions.push('o.parent_id = ?');
    binds.push(params.parentId);
  }
  const limit = Math.min(Math.max(params.limit ?? 20, 1), 50);
  const offset = Math.max(params.offset ?? 0, 0);
  const { results } = await db
    .prepare(
      `SELECT o.id, o.parent_id, o.kind, o.code, o.name, o.name_vi, o.default_track_id, o.aliases_json, o.description
       FROM occupations o WHERE ${conditions.join(' AND ')}
       ORDER BY o.kind, o.name LIMIT ? OFFSET ?`
    )
    .bind(...binds, limit, offset)
    .all<OccupationRow>();
  return (results ?? []).map(toNode);
}

export interface OccupationDetail {
  node: OccupationNode;
  parent: OccupationNode | null;
  specializations: OccupationNode[];
  skills: Array<{ skillId: string; slug: string; name: string; importance: string; typicalLevel: number | null }>;
  framework: { id: string; name: string; dimensions: Array<{ code: string; name: string }> } | null;
}

/** Chi tiết 1 node occupation: con, kỹ năng, framework TÓM TẮT công khai (không weights/rubric — ADR-144). */
export async function getOccupationDetail(db: D1Database, id: string): Promise<OccupationDetail | null> {
  const row = await db
    .prepare(
      `SELECT o.id, o.parent_id, o.kind, o.code, o.name, o.name_vi, o.default_track_id, o.aliases_json, o.description
       FROM occupations o WHERE o.id = ? AND o.status = 'active'`
    )
    .bind(id)
    .first<OccupationRow>();
  if (!row) return null;

  const [parentRes, specRes, skillRes, fwRes] = await Promise.all([
    row.parent_id
      ? db
          .prepare(
            `SELECT id, parent_id, kind, code, name, name_vi, default_track_id, aliases_json, description
             FROM occupations WHERE id = ?`
          )
          .bind(row.parent_id)
          .first<OccupationRow>()
      : Promise.resolve(null),
    db
      .prepare(
        `SELECT id, parent_id, kind, code, name, name_vi, default_track_id, aliases_json, description
         FROM occupations WHERE parent_id = ? AND kind = 'specialization' AND status = 'active' ORDER BY name`
      )
      .bind(id)
      .all<OccupationRow>(),
    db
      .prepare(
        `SELECT os.skill_id, s.slug, s.name, os.importance, os.typical_level
         FROM occupation_skills os JOIN skills s ON s.id = os.skill_id
         WHERE os.occupation_id = ? AND os.specialization_id IS NULL
         ORDER BY CASE os.importance WHEN 'core' THEN 0 WHEN 'common' THEN 1 ELSE 2 END, s.name`
      )
      .bind(id)
      .all<{ skill_id: string; slug: string; name: string; importance: string; typical_level: number | null }>(),
    db
      .prepare(
        `SELECT f.id, f.name, f.published_at FROM competency_frameworks f
         WHERE f.occupation_id = ? AND f.status = 'active'
         ORDER BY f.version DESC LIMIT 1`
      )
      .bind(id)
      .first<{ id: string; name: string; published_at: string | null }>(),
  ]);

  let framework: OccupationDetail['framework'] = null;
  if (fwRes) {
    const { results: dims } = await db
      .prepare('SELECT code, name FROM competency_dimensions WHERE framework_id = ? ORDER BY code')
      .bind(fwRes.id)
      .all<{ code: string; name: string }>();
    framework = { id: fwRes.id, name: fwRes.name, dimensions: dims ?? [] };
  }

  return {
    node: toNode(row),
    parent: parentRes ? toNode(parentRes) : null,
    specializations: (specRes.results ?? []).map(toNode),
    skills: (skillRes.results ?? []).map((s) => ({
      skillId: s.skill_id,
      slug: s.slug,
      name: s.name,
      importance: s.importance,
      typicalLevel: s.typical_level,
    })),
    framework,
  };
}

// ---- User occupation contexts (ADR-134: N ngữ cảnh / user, dùng chung ví) ----

export const OCCUPATION_INTENTS = ['active_job_hunt', 'passive', 'freelance_active', 'exploring'] as const;
export type OccupationIntent = (typeof OCCUPATION_INTENTS)[number];

export const INTENT_LABELS_VI: Record<OccupationIntent, string> = {
  active_job_hunt: 'Đang tìm việc',
  passive: 'Mở cơ hội nếu hợp',
  freelance_active: 'Nhận dự án freelance',
  exploring: 'Đang khám phá hướng đi',
};

export interface ContextInput {
  occupationId: string;
  specializationId?: string;
  trackId: string;
  intent: OccupationIntent;
  isPrimary?: boolean;
}

export interface UserContext {
  id: string;
  occupationId: string;
  occupationName: string;
  occupationNameVi: string | null;
  specializationId: string | null;
  specializationName: string | null;
  trackId: string;
  trackNameVi: string;
  intent: OccupationIntent;
  isPrimary: boolean;
  createdAt: string;
}

interface ContextRow {
  id: string;
  occupation_id: string;
  occ_name: string;
  occ_name_vi: string | null;
  specialization_id: string | null;
  spec_name: string | null;
  track_id: string;
  track_name_vi: string;
  intent: string;
  is_primary: number;
  created_at: string;
}

function toContext(row: ContextRow): UserContext {
  return {
    id: row.id,
    occupationId: row.occupation_id,
    occupationName: row.occ_name,
    occupationNameVi: row.occ_name_vi,
    specializationId: row.specialization_id,
    specializationName: row.spec_name,
    trackId: row.track_id,
    trackNameVi: row.track_name_vi,
    intent: row.intent as OccupationIntent,
    isPrimary: row.is_primary === 1,
    createdAt: row.created_at,
  };
}

const CONTEXT_SELECT = `SELECT c.id, c.occupation_id, o.name AS occ_name, o.name_vi AS occ_name_vi,
  c.specialization_id, sp.name AS spec_name, c.track_id, t.name_vi AS track_name_vi,
  c.intent, c.is_primary, c.created_at
  FROM user_occupation_contexts c
  JOIN occupations o ON o.id = c.occupation_id
  LEFT JOIN occupations sp ON sp.id = c.specialization_id
  JOIN career_tracks t ON t.id = c.track_id`;

export async function listUserContexts(db: D1Database, userId: string): Promise<UserContext[]> {
  const { results } = await db
    .prepare(`${CONTEXT_SELECT} WHERE c.user_id = ? ORDER BY c.is_primary DESC, c.sort_order, c.created_at`)
    .bind(userId)
    .all<ContextRow>();
  return (results ?? []).map(toContext);
}

export type ContextResult = { ok: true; id: string } | { ok: false; status: number; code: string; message: string };

/** Tạo ngữ cảnh nghề. Validate node taxonomy + track; primary mới tắt primary cũ trong cùng batch. */
export async function createUserContext(db: D1Database, userId: string, input: ContextInput): Promise<ContextResult> {
  const occ = await db
    .prepare("SELECT id FROM occupations WHERE id = ? AND kind = 'occupation' AND status = 'active'")
    .bind(input.occupationId)
    .first<{ id: string }>();
  if (!occ) return { ok: false, status: 400, code: 'invalid_occupation', message: 'Nghề nghiệp không tồn tại hoặc không hoạt động.' };

  const track = await db
    .prepare('SELECT id FROM career_tracks WHERE id = ?')
    .bind(input.trackId)
    .first<{ id: string }>();
  if (!track) return { ok: false, status: 400, code: 'invalid_track', message: 'Hướng nghề nghiệp không hợp lệ.' };

  if (input.specializationId) {
    const spec = await db
      .prepare("SELECT id FROM occupations WHERE id = ? AND kind = 'specialization' AND parent_id = ? AND status = 'active'")
      .bind(input.specializationId, input.occupationId)
      .first<{ id: string }>();
    if (!spec) return { ok: false, status: 400, code: 'invalid_specialization', message: 'Chuyên môn hẹp không thuộc nghề đã chọn.' };
  }

  const dup = await db
    .prepare('SELECT id FROM user_occupation_contexts WHERE user_id = ? AND occupation_id = ? AND track_id = ?')
    .bind(userId, input.occupationId, input.trackId)
    .first<{ id: string }>();
  if (dup) return { ok: false, status: 409, code: 'context_exists', message: 'Bạn đã có ngữ cảnh này rồi — hãy sửa thay vì tạo lại.' };

  const id = crypto.randomUUID();
  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO user_occupation_contexts (id, user_id, occupation_id, specialization_id, track_id, intent, is_primary, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM user_occupation_contexts WHERE user_id = ?))`
      )
      .bind(id, userId, input.occupationId, input.specializationId ?? null, input.trackId, input.intent, input.isPrimary ? 1 : 0, userId),
  ];
  if (input.isPrimary) {
    statements.push(
      db
        .prepare('UPDATE user_occupation_contexts SET is_primary = 0, updated_at = datetime(\'now\') WHERE user_id = ? AND id != ?')
        .bind(userId, id)
    );
  }
  await db.batch(statements);
  return { ok: true, id };
}

export interface ContextPatch {
  specializationId?: string | null;
  trackId?: string;
  intent?: OccupationIntent;
  isPrimary?: boolean;
}

export async function updateUserContext(
  db: D1Database,
  userId: string,
  contextId: string,
  patch: ContextPatch
): Promise<ContextResult> {
  const existing = await db
    .prepare('SELECT id, occupation_id FROM user_occupation_contexts WHERE id = ? AND user_id = ?')
    .bind(contextId, userId)
    .first<{ id: string; occupation_id: string }>();
  if (!existing) return { ok: false, status: 404, code: 'not_found', message: 'Không tìm thấy ngữ cảnh.' };

  if (patch.trackId) {
    const track = await db.prepare('SELECT id FROM career_tracks WHERE id = ?').bind(patch.trackId).first<{ id: string }>();
    if (!track) return { ok: false, status: 400, code: 'invalid_track', message: 'Hướng nghề nghiệp không hợp lệ.' };
    const dup = await db
      .prepare('SELECT id FROM user_occupation_contexts WHERE user_id = ? AND occupation_id = ? AND track_id = ? AND id != ?')
      .bind(userId, existing.occupation_id, patch.trackId, contextId)
      .first<{ id: string }>();
    if (dup) return { ok: false, status: 409, code: 'context_exists', message: 'Đã có ngữ cảnh trùng nghề + hướng này.' };
  }
  if (patch.specializationId) {
    const spec = await db
      .prepare("SELECT id FROM occupations WHERE id = ? AND kind = 'specialization' AND parent_id = ?")
      .bind(patch.specializationId, existing.occupation_id)
      .first<{ id: string }>();
    if (!spec) return { ok: false, status: 400, code: 'invalid_specialization', message: 'Chuyên môn hẹp không thuộc nghề đã chọn.' };
  }

  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `UPDATE user_occupation_contexts SET
           specialization_id = COALESCE(?, specialization_id),
           track_id = COALESCE(?, track_id),
           intent = COALESCE(?, intent),
           updated_at = datetime('now')
         WHERE id = ? AND user_id = ?`
      )
      .bind(patch.specializationId ?? null, patch.trackId ?? null, patch.intent ?? null, contextId, userId),
  ];
  if (patch.isPrimary) {
    statements.push(
      db.prepare("UPDATE user_occupation_contexts SET is_primary = 0 WHERE user_id = ? AND id != ?").bind(userId, contextId),
      db.prepare("UPDATE user_occupation_contexts SET is_primary = 1 WHERE id = ? AND user_id = ?").bind(contextId, userId)
    );
  }
  await db.batch(statements);
  return { ok: true, id: contextId };
}

export async function deleteUserContext(db: D1Database, userId: string, contextId: string): Promise<boolean> {
  const res = await db
    .prepare('DELETE FROM user_occupation_contexts WHERE id = ? AND user_id = ?')
    .bind(contextId, userId)
    .run();
  return (res.meta?.changes ?? 0) > 0;
}

// ---- Skill catalog (ADR-136) ----

export async function listCareerTracks(db: D1Database): Promise<Array<{ id: string; code: string; nameVi: string }>> {
  const { results } = await db
    .prepare('SELECT id, code, name_vi AS name_vi FROM career_tracks ORDER BY code')
    .all<{ id: string; code: string; name_vi: string }>();
  return (results ?? []).map((t) => ({ id: t.id, code: t.code, nameVi: t.name_vi }));
}

export async function searchSkills(db: D1Database, q: string, limit = 10): Promise<Array<{ id: string; slug: string; name: string }>> {
  const like = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
  const { results } = await db
    .prepare(
      `SELECT id, slug, name FROM skills
       WHERE status = 'active' AND (name LIKE ? ESCAPE '\\' OR aliases_json LIKE ? ESCAPE '\\')
       ORDER BY name LIMIT ?`
    )
    .bind(like, like, Math.min(Math.max(limit, 1), 25))
    .all<{ id: string; slug: string; name: string }>();
  return results ?? [];
}

/** Context chính của user (dùng cho matching Phase 1.5) — primary ưu tiên, không có thì bản đầu. */
export async function getPrimaryContext(db: D1Database, userId: string): Promise<UserContext | null> {
  const row = await db
    .prepare(`${CONTEXT_SELECT} WHERE c.user_id = ? ORDER BY c.is_primary DESC, c.sort_order LIMIT 1`)
    .bind(userId)
    .first<ContextRow>();
  return row ? toContext(row) : null;
}

/** Tên kỹ năng chuẩn của một occupation (prefilter Phase 1.5 dùng làm token boost — ADR-148). */
export async function getOccupationSkillNames(db: D1Database, occupationId: string): Promise<string[]> {
  const { results } = await db
    .prepare(
      `SELECT s.name FROM occupation_skills os JOIN skills s ON s.id = os.skill_id
       WHERE os.occupation_id = ? AND os.specialization_id IS NULL`
    )
    .bind(occupationId)
    .all<{ name: string }>();
  return (results ?? []).map((r) => r.name);
}
