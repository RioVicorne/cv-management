// Quá trình sinh AI được GHI LẠI (ADR-308) — mỗi lần sinh mới (task `coach`
// trước; plan/tailor/roadmap/rescore chuyển sau cùng cơ chế vì task là cột)
// là MỘT dòng llm_jobs `running` kèm "tim đập": server cập nhật heartbeat_at
// mỗi LLM_JOB_HEARTBEAT_MS trong lúc chờ LLM. Client tải lại trang giữa
// chừng → hỏi lại job đang chạy thay vì sinh mới (không trừ credit lần 2);
// job mà tim ngưng quá LLM_JOB_STALE_SECONDS = worker đã bị runtime huỷ
// (Cloudflare chỉ giữ invocation tối đa 30s sau khi client ngắt) → chốt
// failed + hoàn credit đúng MỘT lần.
//
// Bất biến: một lần sinh HOẶC cho kết quả (đã charge) HOẶC được hoàn credit.
// Mọi chuyển trạng thái kèm tiền nằm trong MỘT db.batch tương quan
// (UPDATE ... WHERE EXISTS(SELECT ... FROM llm_jobs ...)) — batch D1 là
// transaction nguyên tố nên không có khe hở crash giữa "đã trừ/đã hoàn" và
// "đã ghi sổ" (đóng limitation consume rời statement của ADR-299 với đường này).

export type LlmJobStatus = 'running' | 'done' | 'failed';

/** Nhịp tim job — KHOẢNG CÁCH GIỮA 2 lần cập nhật heartbeat_at. */
export const LLM_JOB_HEARTBEAT_MS = 5_000;
/** Tim ngưng quá N giây = worker đã chết (4 nhịp lỡ — chịu được giật D1 ngắn). */
export const LLM_JOB_STALE_SECONDS = 20;

export interface LlmJobRow {
  id: string;
  applicationId: string;
  userId: string;
  task: string;
  status: LlmJobStatus;
  inputHash: string | null;
  creditTxId: string | null;
  refundedAt: string | null;
  resultId: string | null;
  error: string | null;
  startedAt: string;
  heartbeatAt: string;
  finishedAt: string | null;
  /** status='running' VÀ tim còn đập — tính bằng đồng hồ D1, không phải JS. */
  alive: boolean;
}

interface JobSqlRow {
  id: string;
  application_id: string;
  user_id: string;
  task: string;
  status: LlmJobStatus;
  input_hash: string | null;
  credit_tx_id: string | null;
  refunded_at: string | null;
  result_id: string | null;
  error: string | null;
  started_at: string;
  heartbeat_at: string;
  finished_at: string | null;
  alive: 0 | 1;
}

function rowToJob(row: JobSqlRow): LlmJobRow {
  return {
    id: row.id,
    applicationId: row.application_id,
    userId: row.user_id,
    task: row.task,
    status: row.status,
    inputHash: row.input_hash,
    creditTxId: row.credit_tx_id,
    refundedAt: row.refunded_at,
    resultId: row.result_id,
    error: row.error,
    startedAt: row.started_at,
    heartbeatAt: row.heartbeat_at,
    finishedAt: row.finished_at,
    alive: row.alive === 1,
  };
}

// alive tính ngay trong SQL bằng datetime('now') của D1 — mọi nơi (route,
// cron, test backdate) cùng một định nghĩa, không phụ thuộc đồng hồ JS.
const JOB_COLUMNS = `id, application_id, user_id, task, status, input_hash, credit_tx_id,
  refunded_at, result_id, error, started_at, heartbeat_at, finished_at,
  (status = 'running' AND heartbeat_at > datetime('now', ?)) AS alive`;

const STALE_MODIFIER = `-${LLM_JOB_STALE_SECONDS} seconds`;

/** Job MỚI NHẤT của (application, task) — bất kể trạng thái (client poll cần
 *  thấy cả failed để dừng vòng chờ đúng). */
export async function getLatestJob(db: D1Database, applicationId: string, task: string): Promise<LlmJobRow | null> {
  const row = await db
    .prepare(`SELECT ${JOB_COLUMNS} FROM llm_jobs WHERE application_id = ? AND task = ? ORDER BY rowid DESC LIMIT 1`)
    .bind(STALE_MODIFIER, applicationId, task)
    .first<JobSqlRow>();
  return row ? rowToJob(row) : null;
}

export async function getJobById(db: D1Database, jobId: string): Promise<LlmJobRow | null> {
  const row = await db
    .prepare(`SELECT ${JOB_COLUMNS} FROM llm_jobs WHERE id = ?`)
    .bind(STALE_MODIFIER, jobId)
    .first<JobSqlRow>();
  return row ? rowToJob(row) : null;
}

/** Job đang running (mới nhất) — GET apply-brief dùng để biết có lần sinh dang dở. */
export async function getRunningJob(db: D1Database, applicationId: string, task: string): Promise<LlmJobRow | null> {
  const row = await db
    .prepare(`SELECT ${JOB_COLUMNS} FROM llm_jobs WHERE application_id = ? AND task = ? AND status = 'running' ORDER BY rowid DESC LIMIT 1`)
    .bind(STALE_MODIFIER, applicationId, task)
    .first<JobSqlRow>();
  return row ? rowToJob(row) : null;
}

/** "Tim đập" — cập nhật mỗi LLM_JOB_HEARTBEAT_MS trong lúc job chạy. Best-effort:
 *  lỗi (D1 giật) chỉ làm tim trễ, nhịp kế bù lại; ngưng hẳn thì job bị coi chết. */
export async function heartbeatJob(db: D1Database, jobId: string): Promise<void> {
  await db
    .prepare(`UPDATE llm_jobs SET heartbeat_at = datetime('now') WHERE id = ? AND status = 'running'`)
    .bind(jobId)
    .run();
}

export interface JobClaim {
  claimed: boolean;
  /** claimed=true → job vừa nhận; claimed=false → job đang chạy chặn (caller trả 202 pending). */
  job: LlmJobRow | null;
}

/**
 * Nhận quyền sinh cho (application, task): job CHẾT từ lần trước bị chốt +
 * hoàn credit TRƯỚC (trang tải lại giữa chừng rồi quay lại); còn job running
 * sống nào thì TỪ CHỐI — caller trả 202 pending, không trừ credit lần 2.
 * INSERT có guard NOT EXISTS nên 2 request đồng thanh chỉ một bên thắng.
 */
export async function claimJob(
  db: D1Database,
  input: { applicationId: string; userId: string; task: string; inputHash: string }
): Promise<JobClaim> {
  await abandonDeadJobs(db, { applicationId: input.applicationId, task: input.task });
  const id = crypto.randomUUID();
  const res = await db
    .prepare(
      `INSERT INTO llm_jobs (id, application_id, user_id, task, input_hash)
       SELECT ?, ?, ?, ?, ?
       WHERE NOT EXISTS (
         SELECT 1 FROM llm_jobs WHERE application_id = ? AND task = ? AND status = 'running'
       )`
    )
    .bind(id, input.applicationId, input.userId, input.task, input.inputHash, input.applicationId, input.task)
    .run();
  if ((res.meta.changes ?? 0) === 1) return { claimed: true, job: await getJobById(db, id) };
  return { claimed: false, job: await getRunningJob(db, input.applicationId, input.task) };
}

export interface JobRelease {
  /** Job đã được chuyển sang failed bởi lần gọi này. */
  released: boolean;
  /** Đã hoàn 1 credit trong lần gọi này (false = job chưa từng trả tiền / đã hoàn rồi). */
  refunded: boolean;
}

/**
 * Chốt MỘT job là THẤT BẠI + hoàn credit nếu nó đã trả — MỘT batch 4 statement
 * tương quan: (1) running → failed; (2) hoàn users.match_credits chỉ khi job
 * failed + có debit + chưa hoàn; (3) dòng sổ cái usage_refund liên kết debit;
 * (4) đóng refunded_at. Gọi lặp / gọi trên job done / job chưa charge đều
 * no-op an toàn → hoàn đúng MỘT lần trong mọi thứ tự biến cố.
 */
export async function releaseJob(db: D1Database, jobId: string, error: string): Promise<JobRelease> {
  const results = await db.batch([
    db
      .prepare(
        `UPDATE llm_jobs SET status = 'failed', finished_at = datetime('now'), error = ?
         WHERE id = ? AND status = 'running'`
      )
      .bind(error, jobId),
    db.prepare(
      `UPDATE users SET match_credits = match_credits + 1
       WHERE id = (SELECT user_id FROM llm_jobs WHERE id = ?)
         AND EXISTS (
           SELECT 1 FROM llm_jobs
           WHERE id = ? AND status = 'failed' AND credit_tx_id IS NOT NULL AND refunded_at IS NULL
         )`
    ).bind(jobId, jobId),
    db.prepare(
      `INSERT INTO credit_transactions (id, user_id, delta, reason, task, related_tx_id, balance_after)
       SELECT ?, j.user_id, 1, 'usage_refund', j.task, j.credit_tx_id, u.match_credits
       FROM llm_jobs j JOIN users u ON u.id = j.user_id
       WHERE j.id = ? AND j.status = 'failed' AND j.credit_tx_id IS NOT NULL AND j.refunded_at IS NULL`
    ).bind(crypto.randomUUID(), jobId),
    db.prepare(
      `UPDATE llm_jobs SET refunded_at = datetime('now')
       WHERE id = ? AND status = 'failed' AND credit_tx_id IS NOT NULL AND refunded_at IS NULL`
    ).bind(jobId),
  ]);
  return {
    released: (results[0].meta.changes ?? 0) === 1,
    refunded: (results[1].meta.changes ?? 0) === 1,
  };
}

/**
 * Lưu kết quả + chốt done trong MỘT batch. saveResult do caller xây với guard
 * "job vẫn running" (kết quả chỉ lưu khi job chưa bị chốt chết — không tồn tại
 * đường vừa được hoàn credit vừa có kết quả). Trả false khi job không còn
 * running giữa chừng (đã bị chốt abandoned) — caller báo job_superseded.
 */
export async function completeJob(
  db: D1Database,
  jobId: string,
  resultId: string,
  saveResult: D1PreparedStatement
): Promise<boolean> {
  const results = await db.batch([
    saveResult,
    db
      .prepare(
        `UPDATE llm_jobs SET status = 'done', finished_at = datetime('now'), result_id = ?
         WHERE id = ? AND status = 'running'`
      )
      .bind(resultId, jobId),
  ]);
  return (results[0].meta.changes ?? 0) === 1 && (results[1].meta.changes ?? 0) === 1;
}

export interface JobScope {
  applicationId?: string;
  task?: string;
}

/**
 * Chốt MỘT loạt job CHẾT (running mà tim ngưng quá stale) → failed/abandoned +
 * hoàn credit. Route gọi scope theo application (bấm Thử lại / release từ
 * client); cron gọi không scope để quét toàn bảng cho ai không quay lại.
 */
export async function abandonDeadJobs(db: D1Database, scope: JobScope = {}): Promise<number> {
  const clauses = [`status = 'running'`, `heartbeat_at <= datetime('now', ?)`];
  const params: unknown[] = [STALE_MODIFIER];
  if (scope.applicationId) {
    clauses.push('application_id = ?');
    params.push(scope.applicationId);
  }
  if (scope.task) {
    clauses.push('task = ?');
    params.push(scope.task);
  }
  const { results } = await db
    .prepare(`SELECT id FROM llm_jobs WHERE ${clauses.join(' AND ')}`)
    .bind(...params)
    .all<{ id: string }>();
  for (const row of results) await releaseJob(db, row.id, 'abandoned');
  return results.length;
}

/**
 * Chốt + hoàn MỘT loạt job đang chạy của application KỂ CẢ còn tim — dùng khi
 * user chủ động xoá vị trí giữa chừng: kết quả không còn chỗ để đứng, hoàn
 * credit luôn (ADR-308).
 */
export async function abandonRunningJobsForApplication(db: D1Database, applicationId: string): Promise<number> {
  const { results } = await db
    .prepare(`SELECT id FROM llm_jobs WHERE application_id = ? AND status = 'running'`)
    .bind(applicationId)
    .all<{ id: string }>();
  for (const row of results) await releaseJob(db, row.id, 'application_deleted');
  return results.length;
}
