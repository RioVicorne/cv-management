// Service Hành trình ứng tuyển (ADR-080, migration 0010) — CRUD board_columns +
// job_applications + application_events cho 3 khối /dashboard: Quyết định (todo),
// Tiến độ (kanban custom cột kiểu Trello), Lịch (sự kiện). Ownership luôn qua
// WHERE user_id (user khác không thấy sự tồn tại — 404 chung, như wallet).
// Trạng thái nằm ở đây, KHÔNG nằm trong matches (matches gắn profile và bị
// re-run ghi đè; quyết định ứng tuyển là của user — xem ADR-080).

import type {
  ApplicationAction,
  CreateEventInput,
  InterviewPlanStage,
  MoveApplicationInput,
  StepOutcome,
  StepState,
  UpdateEventInput,
} from '@/lib/schemas/application';
import { abandonRunningJobsForApplication } from '@/lib/llm-jobs';
import { parseStringArray } from '@/lib/json';

export type ApplicationMutationResult =
  | { ok: true; id?: string }
  | { ok: false; status: number; code: string; message: string };

/** 6 cột chuẩn seed lần đầu user mở board (ADR-080 #3) — user đổi tự do sau đó. */
export const DEFAULT_BOARD_COLUMNS = [
  'Quan tâm',
  'Đã lên lịch',
  'Đã nộp',
  'Phỏng vấn',
  'Thư mời',
  'Đã đóng',
] as const;

export interface BoardColumn {
  id: string;
  label: string;
  position: number;
}

export interface ApplicationRow {
  id: string;
  jobId: string;
  columnId: string;
  position: number;
  note: string | null;
  dismissedAt: string | null;
  createdAt: string;
  /** Hiển thị card (JOIN jobs) + điểm đối chiếu hiện hành (LEFT JOIN matches). */
  jobTitle: string;
  jobCompany: string;
  jobUrl: string;
  score: number | null;
  /** Tiến độ lộ trình (subselect application_steps) cho thẻ SSR. */
  stepsTotal: number;
  stepsDone: number;
  outcome: StepOutcome | null;
}

export interface ApplicationEventRow {
  id: string;
  applicationId: string | null;
  kind: string;
  title: string;
  startsAt: string;
  notes: string | null;
  done: boolean;
  /** Tiêu đề việc làm ứng với application (LEFT JOIN) — null với sự kiện tự do. */
  jobTitle: string | null;
  jobCompany: string | null;
}

interface ColumnRow {
  id: string;
  label: string;
  position: number;
}

const notFoundColumn = (message = 'Không tìm thấy cột.') =>
  ({ ok: false, status: 404, code: 'column_not_found', message }) as const;

/** JSON seed 6 cột chuẩn: [[label, position], …] — tránh UNION ALL compound SELECT (D1/workerd giới hạn số term). */
const DEFAULT_COLUMN_SEED = JSON.stringify(DEFAULT_BOARD_COLUMNS.map((label, position) => [label, position]));

/**
 * Đảm bảo user đã có cột board. Seed 6 cột chuẩn bằng MỘT statement
 * INSERT … SELECT từ json_each + WHERE NOT EXISTS — nguyên tố, an toàn khi 2
 * request lần-đầu-tiên đua nhau (không thể nhân đôi cột như check-then-insert).
 * Gotcha: D1/workerd chặn compound SELECT nhiều term (SQLITE_MAX_COMPOUND_SELECT
 * thấp) nên KHÔNG dùng chuỗi UNION ALL 6 dòng — node:sqlite trong test vẫn chạy
 * được nên chỉ lỗi này lộ ở runtime thật.
 */
export async function getBoardColumns(db: D1Database, userId: string): Promise<BoardColumn[]> {
  await db
    .prepare(
      `INSERT INTO board_columns (id, user_id, label, position)
       SELECT lower(hex(randomblob(16))), ?, json_extract(j.value, '$[0]'), CAST(json_extract(j.value, '$[1]') AS INTEGER)
       FROM json_each(?) j
       WHERE NOT EXISTS (SELECT 1 FROM board_columns WHERE user_id = ?)`
    )
    .bind(userId, DEFAULT_COLUMN_SEED, userId)
    .run();

  const { results } = await db
    .prepare('SELECT id, label, position FROM board_columns WHERE user_id = ? ORDER BY position, created_at')
    .bind(userId)
    .all<ColumnRow>();
  return results.map((r) => ({ id: r.id, label: r.label, position: r.position }));
}

/**
 * Danh sách application của user (kể cả dismissed — khối Quyết định lọc phía
 * dashboard). profileId để LEFT JOIN matches lấy điểm hiện hành của từng job.
 */
export async function listApplications(
  db: D1Database,
  userId: string,
  profileId: string | null
): Promise<ApplicationRow[]> {
  const { results } = await db
    .prepare(
      `SELECT a.id, a.job_id, a.column_id, a.position, a.note, a.dismissed_at, a.created_at,
              j.title AS job_title, j.company AS job_company, j.url AS job_url,
              (SELECT m.score FROM matches m WHERE m.job_id = a.job_id AND m.profile_id = ? LIMIT 1) AS score,
              (SELECT COUNT(*) FROM application_steps s WHERE s.application_id = a.id) AS steps_total,
              (SELECT COUNT(*) FROM application_steps s WHERE s.application_id = a.id AND s.state = 'done') AS steps_done,
              (SELECT so.outcome FROM application_steps so WHERE so.application_id = a.id AND so.outcome IS NOT NULL ORDER BY so.done_at DESC LIMIT 1) AS outcome
       FROM job_applications a
       JOIN jobs j ON j.id = a.job_id
       WHERE a.user_id = ?
       ORDER BY a.position, a.created_at LIMIT 500`  /* PERF-06: cap an toàn */
    )
    .bind(profileId, userId)
    .all<{
      id: string;
      job_id: string;
      column_id: string;
      position: number;
      note: string | null;
      dismissed_at: string | null;
      created_at: string;
      job_title: string;
      job_company: string;
      job_url: string;
      score: number | null;
      steps_total: number;
      steps_done: number;
      outcome: StepOutcome | null;
    }>();
  return results.map((r) => ({
    id: r.id,
    jobId: r.job_id,
    columnId: r.column_id,
    position: r.position,
    note: r.note,
    dismissedAt: r.dismissed_at,
    createdAt: r.created_at,
    jobTitle: r.job_title,
    jobCompany: r.job_company,
    jobUrl: r.job_url,
    score: r.score,
    stepsTotal: r.steps_total,
    stepsDone: r.steps_done,
    outcome: r.outcome,
  }));
}

/**
 * Một application của user theo id (JOIN jobs + điểm match profile ACTIVE) —
 * cho GET /api/applications/[id] (apply-brief của thẻ kanban).
 */
export async function getApplication(
  db: D1Database,
  userId: string,
  applicationId: string
): Promise<ApplicationRow | null> {
  const row = await db
    .prepare(
      `SELECT a.id, a.job_id, a.column_id, a.position, a.note, a.dismissed_at, a.created_at,
              j.title AS job_title, j.company AS job_company, j.url AS job_url,
              (SELECT m.score FROM matches m
               JOIN profiles p ON p.id = m.profile_id
               JOIN users u ON u.active_profile_id = p.id
               WHERE m.job_id = a.job_id AND u.id = ? LIMIT 1) AS score,
              (SELECT COUNT(*) FROM application_steps s WHERE s.application_id = a.id) AS steps_total,
              (SELECT COUNT(*) FROM application_steps s WHERE s.application_id = a.id AND s.state = 'done') AS steps_done,
              (SELECT so.outcome FROM application_steps so WHERE so.application_id = a.id AND so.outcome IS NOT NULL ORDER BY so.done_at DESC LIMIT 1) AS outcome
       FROM job_applications a
       JOIN jobs j ON j.id = a.job_id
       WHERE a.id = ? AND a.user_id = ?`
    )
    .bind(userId, applicationId, userId)
    .first<{
      id: string;
      job_id: string;
      column_id: string;
      position: number;
      note: string | null;
      dismissed_at: string | null;
      created_at: string;
      job_title: string;
      job_company: string;
      job_url: string;
      score: number | null;
      steps_total: number;
      steps_done: number;
      outcome: StepOutcome | null;
    }>();
  if (!row) return null;
  return {
    id: row.id,
    jobId: row.job_id,
    columnId: row.column_id,
    position: row.position,
    note: row.note,
    dismissedAt: row.dismissed_at,
    createdAt: row.created_at,
    jobTitle: row.job_title,
    jobCompany: row.job_company,
    jobUrl: row.job_url,
    score: row.score,
    stepsTotal: row.steps_total,
    stepsDone: row.steps_done,
    outcome: row.outcome,
  };
}

/** Sự kiện lịch của user, kèm tên việc làm khi gắn application (khối Lịch). */
export async function listEvents(db: D1Database, userId: string): Promise<ApplicationEventRow[]> {
  const { results } = await db
    .prepare(
      `SELECT e.id, e.application_id, e.kind, e.title, e.starts_at, e.notes, e.done,
              j.title AS job_title, j.company AS job_company
       FROM application_events e
       LEFT JOIN job_applications a ON a.id = e.application_id
       LEFT JOIN jobs j ON j.id = a.job_id
       WHERE e.user_id = ?
       ORDER BY e.starts_at LIMIT 500`  /* PERF-06: cap an toàn */
    )
    .bind(userId)
    .all<{
      id: string;
      application_id: string | null;
      kind: string;
      title: string;
      starts_at: string;
      notes: string | null;
      done: number;
      job_title: string | null;
      job_company: string | null;
    }>();
  return results.map((r) => ({
    id: r.id,
    applicationId: r.application_id,
    kind: r.kind,
    title: r.title,
    startsAt: r.starts_at,
    notes: r.notes,
    done: r.done === 1,
    jobTitle: r.job_title,
    jobCompany: r.job_company,
  }));
}

/**
 * Quyết định ở khối Quyết định (ADR-080 #4):
 * - shortlist: đưa việc lên cột đầu board (revive nếu từng bỏ qua);
 * - dismiss: đánh dấu "Bỏ qua" (ẩn khỏi board + todo, hoàn tác bằng shortlist lại).
 */
export async function decideMatch(
  db: D1Database,
  userId: string,
  jobId: string,
  action: ApplicationAction
): Promise<ApplicationMutationResult> {
  const job = await db.prepare('SELECT id FROM jobs WHERE id = ?').bind(jobId).first<{ id: string }>();
  if (!job) return { ok: false, status: 404, code: 'job_not_found', message: 'Không tìm thấy việc làm.' };

  const columns = await getBoardColumns(db, userId);
  const firstColumn = columns[0];
  if (!firstColumn) return { ok: false, status: 500, code: 'board_unavailable', message: 'Bảng ứng tuyển chưa sẵn sàng.' };

  if (action === 'dismiss') {
    await db
      .prepare(
        `INSERT INTO job_applications (id, user_id, job_id, column_id, position, dismissed_at)
         VALUES (?, ?, ?, ?, 0, datetime('now'))
         ON CONFLICT(user_id, job_id) DO UPDATE SET
           dismissed_at = datetime('now'),
           updated_at = datetime('now')`
      )
      .bind(crypto.randomUUID(), userId, jobId, firstColumn.id)
      .run();
    return { ok: true };
  }

  // shortlist: nối cuối cột đầu; revive_reset về cột đầu nếu từng bị bỏ qua.
  const next = await db
    .prepare(
      'SELECT COALESCE(MAX(position), -1) + 1 AS next FROM job_applications WHERE column_id = ? AND dismissed_at IS NULL'
    )
    .bind(firstColumn.id)
    .first<{ next: number }>();
  await db
    .prepare(
      `INSERT INTO job_applications (id, user_id, job_id, column_id, position, dismissed_at)
       VALUES (?, ?, ?, ?, ?, NULL)
       ON CONFLICT(user_id, job_id) DO UPDATE SET
         dismissed_at = NULL,
         column_id = excluded.column_id,
         position = excluded.position,
         updated_at = datetime('now')`
    )
    .bind(crypto.randomUUID(), userId, jobId, firstColumn.id, next?.next ?? 0)
    .run();
  return { ok: true };
}

/**
 * Kéo card giữa cột / sắp xếp lại trong cột / sửa ghi chú (khối Tiến độ).
 * Renumber toàn bộ cột đích theo thứ tự mới để tự chữa lệch position cũ.
 */
export async function moveApplication(
  db: D1Database,
  userId: string,
  applicationId: string,
  patch: MoveApplicationInput
): Promise<ApplicationMutationResult> {
  const app = await db
    .prepare('SELECT id, column_id FROM job_applications WHERE id = ? AND user_id = ?')
    .bind(applicationId, userId)
    .first<{ id: string; column_id: string }>();
  if (!app) return { ok: false, status: 404, code: 'application_not_found', message: 'Không tìm thấy vị trí trên bảng.' };

  if (patch.columnId === undefined && patch.position === undefined) {
    if (patch.note === undefined) return { ok: true, id: applicationId };
    await db
      .prepare("UPDATE job_applications SET note = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?")
      .bind(patch.note, applicationId, userId)
      .run();
    return { ok: true, id: applicationId };
  }

  const targetColumnId = patch.columnId ?? app.column_id;
  if (patch.columnId !== undefined) {
    const column = await db
      .prepare('SELECT id FROM board_columns WHERE id = ? AND user_id = ?')
      .bind(patch.columnId, userId)
      .first<{ id: string }>();
    if (!column) return notFoundColumn();
  }

  const { results } = await db
    .prepare(
      `SELECT id FROM job_applications
       WHERE column_id = ? AND user_id = ? AND dismissed_at IS NULL AND id != ?
       ORDER BY position, created_at`
    )
    .bind(targetColumnId, userId, applicationId)
    .all<{ id: string }>();
  const ids = results.map((r) => r.id);
  const index = Math.min(Math.max(patch.position ?? ids.length, 0), ids.length);
  ids.splice(index, 0, applicationId);

  await db.batch([
    db
      .prepare("UPDATE job_applications SET column_id = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?")
      .bind(targetColumnId, applicationId, userId),
    ...ids.map((id, i) =>
      db
        .prepare("UPDATE job_applications SET position = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?")
        .bind(i, id, userId)
    ),
  ]);
  return { ok: true, id: applicationId };
}

/** Bỏ khỏi bảng (DELETE row) — việc quay lại khối Quyết định nếu còn khớp. */
export async function deleteApplication(
  db: D1Database,
  userId: string,
  applicationId: string
): Promise<ApplicationMutationResult> {
  const app = await db
    .prepare('SELECT id FROM job_applications WHERE id = ? AND user_id = ?')
    .bind(applicationId, userId)
    .first<{ id: string }>();
  if (!app) return { ok: false, status: 404, code: 'application_not_found', message: 'Không tìm thấy vị trí trên bảng.' };
  // ADR-308: có job sinh AI đang chạy cho vị trí này thì chốt + hoàn credit
  // TRƯỚC khi xoá — không để credit đã trừ bốc hơi cùng job row (FK cascade).
  await abandonRunningJobsForApplication(db, applicationId);
  await db.prepare('DELETE FROM job_applications WHERE id = ? AND user_id = ?').bind(applicationId, userId).run();
  return { ok: true, id: applicationId };
}

export async function createBoardColumn(
  db: D1Database,
  userId: string,
  label: string
): Promise<ApplicationMutationResult> {
  const next = await db
    .prepare('SELECT COALESCE(MAX(position), -1) + 1 AS next FROM board_columns WHERE user_id = ?')
    .bind(userId)
    .first<{ next: number }>();
  const id = crypto.randomUUID();
  await db
    .prepare('INSERT INTO board_columns (id, user_id, label, position) VALUES (?, ?, ?, ?)')
    .bind(id, userId, label, next?.next ?? 0)
    .run();
  return { ok: true, id };
}

export async function renameBoardColumn(
  db: D1Database,
  userId: string,
  columnId: string,
  label: string
): Promise<ApplicationMutationResult> {
  const column = await db
    .prepare('SELECT id FROM board_columns WHERE id = ? AND user_id = ?')
    .bind(columnId, userId)
    .first<{ id: string }>();
  if (!column) return notFoundColumn();
  await db.prepare('UPDATE board_columns SET label = ? WHERE id = ?').bind(label, columnId).run();
  return { ok: true, id: columnId };
}

/** Xóa cột: chỉ khi trống và không phải cột cuối cùng (luôn giữ ≥1 cột). */
export async function deleteBoardColumn(
  db: D1Database,
  userId: string,
  columnId: string
): Promise<ApplicationMutationResult> {
  const column = await db
    .prepare('SELECT id FROM board_columns WHERE id = ? AND user_id = ?')
    .bind(columnId, userId)
    .first<{ id: string }>();
  if (!column) return notFoundColumn();

  const count = await db
    .prepare('SELECT COUNT(*) AS n FROM board_columns WHERE user_id = ?')
    .bind(userId)
    .first<{ n: number }>();
  if ((count?.n ?? 0) <= 1) {
    return { ok: false, status: 400, code: 'last_column', message: 'Bảng cần ít nhất một cột.' };
  }

  const apps = await db
    .prepare('SELECT COUNT(*) AS n FROM job_applications WHERE column_id = ?')
    .bind(columnId)
    .first<{ n: number }>();
  if ((apps?.n ?? 0) > 0) {
    return { ok: false, status: 400, code: 'column_not_empty', message: 'Cột còn chứa vị trí — di chuyển hoặc bỏ khỏi bảng trước.' };
  }

  await db.prepare('DELETE FROM board_columns WHERE id = ? AND user_id = ?').bind(columnId, userId).run();
  return { ok: true, id: columnId };
}

/** Sắp xếp lại cột (kéo header): order là danh sách id đủ của user. */
export async function reorderBoardColumns(
  db: D1Database,
  userId: string,
  order: string[]
): Promise<ApplicationMutationResult> {
  const { results } = await db
    .prepare('SELECT id FROM board_columns WHERE user_id = ?')
    .bind(userId)
    .all<{ id: string }>();
  const owned = new Set(results.map((r) => r.id));
  if (order.length !== owned.size || order.some((id) => !owned.has(id))) {
    return { ok: false, status: 400, code: 'order_mismatch', message: 'Danh sách cột không khớp bảng hiện tại.' };
  }
  await db.batch(
    order.map((id, i) => db.prepare('UPDATE board_columns SET position = ? WHERE id = ? AND user_id = ?').bind(i, id, userId))
  );
  return { ok: true };
}

export async function createEvent(
  db: D1Database,
  userId: string,
  input: CreateEventInput
): Promise<ApplicationMutationResult> {
  if (input.applicationId) {
    const app = await db
      .prepare('SELECT id FROM job_applications WHERE id = ? AND user_id = ?')
      .bind(input.applicationId, userId)
      .first<{ id: string }>();
    if (!app) return { ok: false, status: 404, code: 'application_not_found', message: 'Không tìm thấy vị trí trên bảng.' };
  }
  const id = crypto.randomUUID();
  await db
    .prepare(
      'INSERT INTO application_events (id, user_id, application_id, kind, title, starts_at, notes) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    .bind(id, userId, input.applicationId ?? null, input.kind, input.title, input.startsAt, input.notes ?? null)
    .run();
  return { ok: true, id };
}

export async function updateEvent(
  db: D1Database,
  userId: string,
  eventId: string,
  input: UpdateEventInput
): Promise<ApplicationMutationResult> {
  const event = await db
    .prepare('SELECT id FROM application_events WHERE id = ? AND user_id = ?')
    .bind(eventId, userId)
    .first<{ id: string }>();
  if (!event) return { ok: false, status: 404, code: 'event_not_found', message: 'Không tìm thấy sự kiện.' };

  const sets: string[] = [];
  const values: unknown[] = [];
  if (input.kind !== undefined) {
    sets.push('kind = ?');
    values.push(input.kind);
  }
  if (input.title !== undefined) {
    sets.push('title = ?');
    values.push(input.title);
  }
  if (input.startsAt !== undefined) {
    sets.push('starts_at = ?');
    values.push(input.startsAt);
  }
  if (input.notes !== undefined) {
    sets.push('notes = ?');
    values.push(input.notes);
  }
  if (input.done !== undefined) {
    sets.push('done = ?');
    values.push(input.done ? 1 : 0);
  }
  if (sets.length === 0) return { ok: true, id: eventId };

  await db
    .prepare(`UPDATE application_events SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`)
    .bind(...values, eventId, userId)
    .run();
  return { ok: true, id: eventId };
}

export async function deleteEvent(
  db: D1Database,
  userId: string,
  eventId: string
): Promise<ApplicationMutationResult> {
  const event = await db
    .prepare('SELECT id FROM application_events WHERE id = ? AND user_id = ?')
    .bind(eventId, userId)
    .first<{ id: string }>();
  if (!event) return { ok: false, status: 404, code: 'event_not_found', message: 'Không tìm thấy sự kiện.' };
  await db.prepare('DELETE FROM application_events WHERE id = ? AND user_id = ?').bind(eventId, userId).run();
  return { ok: true, id: eventId };
}

// ===== Lộ trình ứng tuyển (application_steps) =====

export interface ApplicationStep {
  id: string;
  applicationId: string;
  label: string;
  position: number;
  focus: string | null;
  prep: string[];
  timelineHint: string | null;
  state: StepState;
  doneAt: string | null;
  outcome: StepOutcome | null;
}

interface StepRowRaw {
  id: string;
  application_id: string;
  label: string;
  position: number;
  focus: string | null;
  prep_json: string;
  timeline_hint: string | null;
  state: StepState;
  done_at: string | null;
  outcome: StepOutcome | null;
}

const mapStep = (r: StepRowRaw): ApplicationStep => ({
  id: r.id,
  applicationId: r.application_id,
  label: r.label,
  position: r.position,
  focus: r.focus,
  prep: parseStringArray(r.prep_json),
  timelineHint: r.timeline_hint,
  state: r.state,
  doneAt: r.done_at,
  outcome: r.outcome,
});

/** Bước cuối của lộ trình (position cao nhất) — nơi chốt kết quả Đậu/Rớt. */
export const FINAL_STEP_LABEL = 'Kết quả cuối';

const notFoundStep = () =>
  ({ ok: false, status: 404, code: 'step_not_found', message: 'Không tìm thấy bước lộ trình.' }) as const;

export async function listSteps(
  db: D1Database,
  userId: string,
  applicationId: string
): Promise<ApplicationStep[]> {
  const { results } = await db
    .prepare(
      `SELECT s.id, s.application_id, s.label, s.position, s.focus, s.prep_json, s.timeline_hint,
              s.state, s.done_at, s.outcome
       FROM application_steps s
       JOIN job_applications a ON a.id = s.application_id
       WHERE s.application_id = ? AND a.user_id = ?
       ORDER BY s.position, s.created_at`
    )
    .bind(applicationId, userId)
    .all<StepRowRaw>();
  return results.map(mapStep);
}

/** Sự kiện lịch gắn với một application (cho dải "Lịch đã đặt" trong dialog). */
export async function listEventsForApplication(
  db: D1Database,
  userId: string,
  applicationId: string
): Promise<ApplicationEventRow[]> {
  const { results } = await db
    .prepare(
      `SELECT e.id, e.application_id, e.kind, e.title, e.starts_at, e.notes, e.done,
              j.title AS job_title, j.company AS job_company
       FROM application_events e
       LEFT JOIN job_applications a ON a.id = e.application_id
       LEFT JOIN jobs j ON j.id = a.job_id
       WHERE e.application_id = ? AND e.user_id = ?
       ORDER BY e.starts_at LIMIT 200`  /* PERF-06: cap an toàn */
    )
    .bind(applicationId, userId)
    .all<{
      id: string;
      application_id: string | null;
      kind: string;
      title: string;
      starts_at: string;
      notes: string | null;
      done: number;
      job_title: string | null;
      job_company: string | null;
    }>();
  return results.map((r) => ({
    id: r.id,
    applicationId: r.application_id,
    kind: r.kind,
    title: r.title,
    startsAt: r.starts_at,
    notes: r.notes,
    done: r.done === 1,
    jobTitle: r.job_title,
    jobCompany: r.job_company,
  }));
}

/** Seed các bước từ kế hoạch AI + bước "Kết quả cuối" ở cuối — một batch. */
export async function seedSteps(
  db: D1Database,
  applicationId: string,
  stages: InterviewPlanStage[]
): Promise<void> {
  const rows = [...stages, null].map((stage, index) =>
    db
      .prepare(
        `INSERT INTO application_steps (id, application_id, label, position, focus, prep_json, timeline_hint)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        crypto.randomUUID(),
        applicationId,
        stage?.label ?? FINAL_STEP_LABEL,
        index,
        stage?.focus ?? null,
        JSON.stringify(stage?.prep ?? []),
        stage?.timelineHint ?? null
      )
  );
  await db.batch(rows);
}

/** Xóa toàn bộ steps của application (force-regen kế hoạch). */
export async function clearSteps(db: D1Database, userId: string, applicationId: string): Promise<void> {
  await db
    .prepare(
      `DELETE FROM application_steps WHERE application_id = ?
       AND EXISTS (SELECT 1 FROM job_applications a WHERE a.id = application_id AND a.user_id = ?)`
    )
    .bind(applicationId, userId)
    .run();
}

export async function addStep(
  db: D1Database,
  userId: string,
  applicationId: string,
  label: string
): Promise<ApplicationMutationResult> {
  const app = await db
    .prepare('SELECT id FROM job_applications WHERE id = ? AND user_id = ?')
    .bind(applicationId, userId)
    .first<{ id: string }>();
  if (!app) return { ok: false, status: 404, code: 'application_not_found', message: 'Không tìm thấy vị trí trên bảng.' };
  const next = await db
    .prepare('SELECT COALESCE(MAX(position), -1) + 1 AS next FROM application_steps WHERE application_id = ?')
    .bind(applicationId)
    .first<{ next: number }>();
  const id = crypto.randomUUID();
  await db
    .prepare(
      `INSERT INTO application_steps (id, application_id, label, position) VALUES (?, ?, ?, ?)`
    )
    .bind(id, applicationId, label, next?.next ?? 0)
    .run();
  return { ok: true, id };
}

export interface StepMutationResult {
  ok: boolean;
  status: number;
  code: string;
  message?: string;
  step?: ApplicationStep;
  /** Label cột đã tự chuyển khi chốt kết quả (null = không chuyển được). */
  movedToColumnLabel?: string | null;
}

async function ownedStep(
  db: D1Database,
  userId: string,
  stepId: string
): Promise<StepRowRaw | null> {
  return db
    .prepare(
      `SELECT s.id, s.application_id, s.label, s.position, s.focus, s.prep_json, s.timeline_hint,
              s.state, s.done_at, s.outcome
       FROM application_steps s
       JOIN job_applications a ON a.id = s.application_id
       WHERE s.id = ? AND a.user_id = ?`
    )
    .bind(stepId, userId)
    .first<StepRowRaw>();
}

export async function updateStep(
  db: D1Database,
  userId: string,
  stepId: string,
  patch: { state?: StepState; label?: string }
): Promise<StepMutationResult> {
  const row = await ownedStep(db, userId, stepId);
  if (!row) return notFoundStep();
  await db
    .prepare(
      `UPDATE application_steps SET
         state = COALESCE(?, state),
         label = COALESCE(?, label),
         done_at = CASE WHEN ? = 'done' THEN datetime('now') WHEN ? = 'pending' THEN NULL ELSE done_at END
       WHERE id = ?`
    )
    .bind(patch.state ?? null, patch.label ?? null, patch.state ?? '', patch.state ?? '', stepId)
    .run();
  const updated = await ownedStep(db, userId, stepId);
  return { ok: true, status: 200, code: 'ok', step: updated ? mapStep(updated) : undefined };
}

/**
 * Chốt kết quả cuối: đánh dấu bước done + outcome (offer/reject) và TỰ CHUYỂN
 * thẻ sang cột "Thư mời" / "Đã đóng" nếu user còn giữ cột tên chuẩn (seed
 * DEFAULT_BOARD_COLUMNS) — đổi tên/xóa cột rồi thì chỉ stamp, không chuyển.
 */
export async function setStepOutcome(
  db: D1Database,
  userId: string,
  stepId: string,
  outcome: StepOutcome
): Promise<StepMutationResult> {
  const row = await ownedStep(db, userId, stepId);
  if (!row) return notFoundStep();

  const targetLabel = outcome === 'offer' ? 'Thư mời' : 'Đã đóng';
  const column = await db
    .prepare('SELECT id FROM board_columns WHERE user_id = ? AND label = ? ORDER BY position LIMIT 1')
    .bind(userId, targetLabel)
    .first<{ id: string }>();

  let movedToColumnLabel: string | null = null;
  if (column) {
    const next = await db
      .prepare(
        `SELECT COALESCE(MAX(position), -1) + 1 AS next
         FROM job_applications WHERE column_id = ? AND dismissed_at IS NULL`
      )
      .bind(column.id)
      .first<{ next: number }>();
    await db
      .prepare(
        `UPDATE job_applications SET column_id = ?, position = ?, updated_at = datetime('now')
         WHERE id = ? AND user_id = ?`
      )
      .bind(column.id, next?.next ?? 0, row.application_id, userId)
      .run();
    movedToColumnLabel = targetLabel;
  }

  await db
    .prepare(
      `UPDATE application_steps SET state = 'done', done_at = datetime('now'), outcome = ? WHERE id = ?`
    )
    .bind(outcome, stepId)
    .run();

  const updated = await ownedStep(db, userId, stepId);
  return { ok: true, status: 200, code: 'ok', step: updated ? mapStep(updated) : undefined, movedToColumnLabel };
}

export async function deleteStep(
  db: D1Database,
  userId: string,
  stepId: string
): Promise<ApplicationMutationResult> {
  const row = await ownedStep(db, userId, stepId);
  if (!row) return { ...notFoundStep() };
  await db.prepare('DELETE FROM application_steps WHERE id = ?').bind(stepId).run();
  return { ok: true, id: stepId };
}
