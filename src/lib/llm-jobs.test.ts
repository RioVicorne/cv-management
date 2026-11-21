import { describe, expect, it } from 'vitest';
import { createAuthDb } from '@/testing/d1';
import { consumeCreditForJob } from './credits';
import {
  abandonDeadJobs,
  abandonRunningJobsForApplication,
  claimJob,
  completeJob,
  getJobById,
  getLatestJob,
  getRunningJob,
  heartbeatJob,
  releaseJob,
} from './llm-jobs';

// ADR-308: llm_jobs — ghi lại quá trình sinh AI: claim chặn đôi (không trừ
// credit lần 2 khi reload/2 tab), tim đập phân biệt chạy/chết, hoàn credit
// đúng MỘT lần qua batch tương quan, kết quả chỉ lưu khi job còn running.

const USER = 'u-jobs-1';
const APP = 'app-jobs-1';
const PREP_JSON = JSON.stringify({ processOverview: 'ok' });

async function seed(db: D1Database): Promise<void> {
  await db
    .prepare("INSERT INTO users (id, primary_auth_key, email, name, onboarded) VALUES (?, 'google:j1', ?, 'An', 1)")
    .bind(USER, `${USER}@example.com`)
    .run();
  await db.prepare("INSERT INTO board_columns (id, user_id, label, position) VALUES ('col-j1', ?, 'Quan tâm', 0)").bind(USER).run();
  await db
    .prepare("INSERT INTO jobs (id, source, external_id, title, url, description) VALUES ('j-j1', 'remoteok', 'ext-j1', 'React dev', 'https://example.com/j', 'React')")
    .run();
  await db
    .prepare("INSERT INTO job_applications (id, user_id, job_id, column_id, position) VALUES (?, ?, 'j-j1', 'col-j1', 0)")
    .bind(APP, USER)
    .run();
}

async function credits(db: D1Database): Promise<number> {
  const row = await db.prepare('SELECT match_credits AS c FROM users WHERE id = ?').bind(USER).first<{ c: number }>();
  return row?.c ?? -1;
}

async function ledger(db: D1Database): Promise<Array<{ id: string; delta: number; reason: string; related_tx_id: string | null }>> {
  const { results } = await db
    .prepare('SELECT id, delta, reason, related_tx_id FROM credit_transactions WHERE user_id = ? ORDER BY rowid')
    .bind(USER)
    .all<{ id: string; delta: number; reason: string; related_tx_id: string | null }>();
  return results;
}

/** Giả lập job đã claim + đã trả credit — trạng thái "đang sinh" thật. */
async function runningChargedJob(db: D1Database, inputHash = 'hash-1'): Promise<string> {
  const claim = await claimJob(db, { applicationId: APP, userId: USER, task: 'coach', inputHash });
  expect(claim.claimed).toBe(true);
  const jobId = claim.job!.id;
  const spend = await consumeCreditForJob(db, USER, jobId, 'coach');
  expect(spend.ok).toBe(true);
  return jobId;
}

/** Làm tim ngưng — job coi như chết (runtime đã huỷ invocation). */
async function killHeartbeat(db: D1Database, jobId: string): Promise<void> {
  await db.prepare("UPDATE llm_jobs SET heartbeat_at = datetime('now', '-60 seconds') WHERE id = ?").bind(jobId).run();
}

/** Statement lưu kết quả có guard "job vẫn running" — như coachPrepInsertStmt. */
function prepSaveStmt(db: D1Database, prepId: string, jobId: string): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO interview_coach (id, application_id, user_id, input_hash, content_json, llm_provider)
       SELECT ?, ?, ?, 'h', ?, 'gemini'
       WHERE EXISTS (SELECT 1 FROM llm_jobs WHERE id = ? AND status = 'running')`
    )
    .bind(prepId, APP, USER, PREP_JSON, jobId);
}

describe('llm-jobs', () => {
  it('claimJob: nhận job đầu; job sống chặn job thứ hai (reload/2 tab không sinh đôi)', async () => {
    const db = createAuthDb();
    await seed(db);

    const first = await claimJob(db, { applicationId: APP, userId: USER, task: 'coach', inputHash: 'h1' });
    expect(first.claimed).toBe(true);
    expect(first.job!.status).toBe('running');
    expect(first.job!.alive).toBe(true);

    const second = await claimJob(db, { applicationId: APP, userId: USER, task: 'coach', inputHash: 'h1' });
    expect(second.claimed).toBe(false);
    expect(second.job!.id).toBe(first.job!.id);
  });

  it('consumeCreditForJob: trừ 1 + debit gắn job + 1 dòng sổ cái; hết credit → không đụng gì', async () => {
    const db = createAuthDb();
    await seed(db);
    const claim = await claimJob(db, { applicationId: APP, userId: USER, task: 'coach', inputHash: 'h1' });
    const jobId = claim.job!.id;

    const spend = await consumeCreditForJob(db, USER, jobId, 'coach');
    expect(spend.ok).toBe(true);
    expect(await credits(db)).toBe(19);
    const afterCharge = await ledger(db);
    expect(afterCharge).toHaveLength(1);
    expect(afterCharge[0]).toMatchObject({ delta: -1, reason: 'usage' });
    expect((await getJobById(db, jobId))!.creditTxId).toBe(spend.txId);

    // Hết credit (job 1 đã hoàn + chốt): job mới claim được nhưng charge từ chối —
    // không trừ, không debit, không sổ cái, job giữ running sạch để route chốt 429.
    await releaseJob(db, jobId, 'llm_failed');
    await db.prepare('UPDATE users SET match_credits = 0 WHERE id = ?').bind(USER).run();
    const claim2 = await claimJob(db, { applicationId: APP, userId: USER, task: 'coach', inputHash: 'h2' });
    expect(claim2.claimed).toBe(true);
    const spend2 = await consumeCreditForJob(db, USER, claim2.job!.id, 'coach');
    expect(spend2.ok).toBe(false);
    expect(spend2.txId).toBeNull();
    expect(await credits(db)).toBe(0);
    const untouched = await getJobById(db, claim2.job!.id);
    expect(untouched!.creditTxId).toBeNull();
    expect(untouched!.status).toBe('running');
    expect((await ledger(db)).filter((r) => r.reason === 'usage')).toHaveLength(1);
  });

  it('releaseJob: hoàn đúng 1 lần khi gọi lặp; job chưa trả tiền → chỉ chốt, không hoàn', async () => {
    const db = createAuthDb();
    await seed(db);
    const jobId = await runningChargedJob(db);
    expect(await credits(db)).toBe(19);

    const first = await releaseJob(db, jobId, 'llm_failed');
    expect(first).toEqual({ released: true, refunded: true });
    expect(await credits(db)).toBe(20);
    const rows = await ledger(db);
    const debit = rows.find((r) => r.reason === 'usage')!;
    const refund = rows.find((r) => r.reason === 'usage_refund')!;
    expect(refund.related_tx_id).toBe(debit.id);

    // Gọi lặp (cron + POST kế tiếp đụng cùng job) — không hoàn thêm.
    const second = await releaseJob(db, jobId, 'llm_failed');
    expect(second).toEqual({ released: false, refunded: false });
    expect(await credits(db)).toBe(20);
    const job = await getJobById(db, jobId);
    expect(job!.status).toBe('failed');
    expect(job!.error).toBe('llm_failed');
    expect(job!.refundedAt).not.toBeNull();

    // Job chưa trả tiền → released nhưng refunded=false, không có dòng hoàn mới.
    const claim = await claimJob(db, { applicationId: APP, userId: USER, task: 'coach', inputHash: 'h9' });
    await releaseJob(db, claim.job!.id, 'credits_exhausted');
    expect(await credits(db)).toBe(20);
    expect((await ledger(db)).filter((r) => r.reason === 'usage_refund')).toHaveLength(1);
  });

  it('job chết (tim ngưng): claimJob chốt + hoàn job cũ rồi nhận job mới', async () => {
    const db = createAuthDb();
    await seed(db);
    const deadId = await runningChargedJob(db);
    await killHeartbeat(db, deadId);

    expect((await getJobById(db, deadId))!.alive).toBe(false);

    const next = await claimJob(db, { applicationId: APP, userId: USER, task: 'coach', inputHash: 'h2' });
    expect(next.claimed).toBe(true);
    expect(next.job!.id).not.toBe(deadId);

    const dead = await getJobById(db, deadId);
    expect(dead!.status).toBe('failed');
    expect(dead!.error).toBe('abandoned');
    expect(dead!.refundedAt).not.toBeNull();
    expect(await credits(db)).toBe(20); // hoàn job chết (+1); job mới chỉ claim, chưa charge
  });

  it('abandonDeadJobs: chỉ job chết trong scope; job khác app không đụng', async () => {
    const db = createAuthDb();
    await seed(db);
    const deadId = await runningChargedJob(db);
    await killHeartbeat(db, deadId);

    // Job của app khác (được claim nhưng không charge) — ngoài scope.
    await db
      .prepare("INSERT INTO jobs (id, source, external_id, title, url, description) VALUES ('j-j2', 'remoteok', 'ext-j2', 'Node dev', 'https://example.com/n', 'Node')")
      .run();
    await db
      .prepare("INSERT INTO job_applications (id, user_id, job_id, column_id, position) VALUES ('app-2', ?, 'j-j2', 'col-j1', 1)")
      .bind(USER)
      .run();
    await claimJob(db, { applicationId: 'app-2', userId: USER, task: 'coach', inputHash: 'x' });

    const reclaimed = await abandonDeadJobs(db, { applicationId: APP, task: 'coach' });
    expect(reclaimed).toBe(1);
    expect(await getRunningJob(db, 'app-2', 'coach')).not.toBeNull();
    expect(await credits(db)).toBe(20); // hoàn job chết +1; job app-2 chưa từng charge
  });

  it('completeJob: kết quả chỉ lưu khi job còn running — đã bị chốt thì bỏ, không lưu; job done không hoàn', async () => {
    const db = createAuthDb();
    await seed(db);
    const jobId = await runningChargedJob(db);

    expect(await completeJob(db, jobId, 'prep-1', prepSaveStmt(db, 'prep-1', jobId))).toBe(true);
    const done = await getJobById(db, jobId);
    expect(done!.status).toBe('done');
    expect(done!.resultId).toBe('prep-1');
    expect((await db.prepare('SELECT COUNT(*) AS n FROM interview_coach').first<{ n: number }>())!.n).toBe(1);

    // Job done: releaseJob no-op — không hoàn credit cho kết quả đã nhận.
    expect((await releaseJob(db, jobId, 'llm_failed')).refunded).toBe(false);
    expect(await credits(db)).toBe(19);

    // Job bị chốt chết giữa chừng → statement save bị guard chặn, complete=false.
    const jobId2 = await runningChargedJob(db, 'hash-2');
    await killHeartbeat(db, jobId2);
    await abandonDeadJobs(db, { applicationId: APP, task: 'coach' });
    expect(await completeJob(db, jobId2, 'prep-2', prepSaveStmt(db, 'prep-2', jobId2))).toBe(false);
    expect((await db.prepare('SELECT COUNT(*) AS n FROM interview_coach').first<{ n: number }>())!.n).toBe(1);
    expect(await credits(db)).toBe(19); // job1 done giữ −1; job2 chết được hoàn
  });

  it('heartbeatJob: tim đập lại → alive; job đã kết thúc thì tim không hồi sinh', async () => {
    const db = createAuthDb();
    await seed(db);
    const jobId = await runningChargedJob(db);
    await killHeartbeat(db, jobId);
    expect((await getJobById(db, jobId))!.alive).toBe(false);
    await heartbeatJob(db, jobId);
    expect((await getJobById(db, jobId))!.alive).toBe(true);

    await releaseJob(db, jobId, 'llm_failed');
    await killHeartbeat(db, jobId);
    await heartbeatJob(db, jobId);
    expect((await getJobById(db, jobId))!.status).toBe('failed');
  });

  it('abandonRunningJobsForApplication: hoàn job đang chạy (kể cả còn tim) khi xoá vị trí', async () => {
    const db = createAuthDb();
    await seed(db);
    const jobId = await runningChargedJob(db);
    expect(await abandonRunningJobsForApplication(db, APP)).toBe(1);
    const job = await getJobById(db, jobId);
    expect(job!.status).toBe('failed');
    expect(job!.error).toBe('application_deleted');
    expect(job!.refundedAt).not.toBeNull();
    expect(await credits(db)).toBe(20);
    expect(await getRunningJob(db, APP, 'coach')).toBeNull();
  });

  it('getLatestJob: bản mới nhất bất kể trạng thái (client poll cần thấy failed)', async () => {
    const db = createAuthDb();
    await seed(db);
    expect(await getLatestJob(db, APP, 'coach')).toBeNull();
    const jobId = await runningChargedJob(db);
    expect((await getLatestJob(db, APP, 'coach'))!.id).toBe(jobId);
    await releaseJob(db, jobId, 'llm_failed');
    expect((await getLatestJob(db, APP, 'coach'))!.status).toBe('failed');
    expect(await getRunningJob(db, APP, 'coach')).toBeNull();
  });
});
