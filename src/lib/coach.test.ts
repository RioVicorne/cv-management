import { describe, expect, it } from 'vitest';
import { createAuthDb } from '@/testing/d1';
import {
  coachInputHash,
  getCoachByApplication,
  getFreshCoachPrep,
  parseCoachPrep,
  runCoachJob,
  saveCoachPrep,
  type CoachGenerationInput,
} from './coach';
import { abandonDeadJobs, claimJob, getJobById } from '@/lib/llm-jobs';
import { consumeCreditForJob } from '@/lib/credits';
import { LlmError } from '@/lib/llm/client';
import type { InterviewCoachPrep } from '@/lib/schemas/application';

// CODE-003 (audit run-4): service interview_coach — cache TTL 7 ngày theo
// input_hash, latest-wins cho GET, zod parse khi đọc lại (dữ liệu rác → null).

const USER = 'u-coach-1';

const PREP: InterviewCoachPrep = {
  processOverview: 'Quy trình 3 vòng: screen → kỹ thuật → VP',
  stages: [
    {
      label: 'Vòng kỹ thuật',
      timelineHint: 'tuần 2',
      goal: 'Chứng minh nền tảng React',
      winStrategy: 'Đi sâu hook + state',
      prep: ['Ôn hook', 'Làm 1 demo'],
      questions: [
        {
          question: 'useEffect chạy khi nào?',
          kind: 'technical',
          star: { situation: 'Dự án A', task: 'Tối ưu re-render', action: 'Memo hoá', result: 'Giảm 40%' },
          tip: null,
        },
      ],
    },
  ],
  blueprint: {
    hiringManagerProfile: 'Team lead thích practical',
    valueProps: [
      { label: 'React sâu', detail: '5 năm sản phẩm thật', evidenceSkills: ['React'] },
      { label: 'Teamwork', detail: 'Cross-team shipping', evidenceSkills: ['Communication'] },
      { label: 'Ownership', detail: 'Tự chủ end-to-end', evidenceSkills: ['Product'] },
    ],
  },
  reverseQuestions: [
    { question: 'Team code review thế nào?', why: 'Đo văn hoá chất lượng' },
    { question: '6 tháng tới team ưu tiên gì?', why: 'Khớp mục tiêu cá nhân' },
    { question: 'Ai thành công ở đây?', why: 'Hiểu kỳ vọng ngầm' },
  ],
};

async function seed(db: D1Database): Promise<string> {
  await db
    .prepare("INSERT INTO users (id, primary_auth_key, email, name, onboarded) VALUES (?, 'google:c1', ?, 'An', 1)")
    .bind(USER, `${USER}@example.com`)
    .run();
  await db.prepare("INSERT INTO board_columns (id, user_id, label, position) VALUES ('col-1', ?, 'Quan tâm', 0)").bind(USER).run();
  await db
    .prepare("INSERT INTO jobs (id, source, external_id, title, url, description) VALUES ('j-c1', 'remoteok', 'ext-c1', 'React dev', 'https://example.com/j', 'React')")
    .run();
  await db
    .prepare("INSERT INTO job_applications (id, user_id, job_id, column_id, position) VALUES ('app-1', ?, 'j-c1', 'col-1', 0)")
    .bind(USER)
    .run();
  return 'app-1';
}

describe('coach service', () => {
  it('coachInputHash: deterministic, thứ tự mảng skill không đổi hash', async () => {
    const base = {
      jobId: 'j-1',
      jdExcerpt: 'React node',
      score: 80,
      matchedSkills: ['React', 'CSS'],
      missingSkills: ['Go'],
      profileSkills: ['React', 'SQL'],
      profileHeadline: 'FE dev',
      stepLabels: ['Vòng 1'],
    };
    const a = await coachInputHash(base);
    const b = await coachInputHash({ ...base, matchedSkills: ['CSS', 'React'], profileSkills: ['SQL', 'React'] });
    expect(a).toBe(b);
    expect(a).not.toBe(await coachInputHash({ ...base, score: 81 }));
    expect(a).not.toBe(await coachInputHash({ ...base, stepLabels: ['Vòng 2'] }));
  });

  it('saveCoachPrep → getFreshCoachPrep khớp hash + TTL; sai hash / hết hạn → null', async () => {
    const db = createAuthDb();
    const appId = await seed(db);
    await saveCoachPrep(db, appId, USER, 'hash-1', PREP, 'gemini');

    const fresh = await getFreshCoachPrep(db, appId, 'hash-1');
    expect(fresh).not.toBeNull();
    expect(fresh!.prep.processOverview).toContain('3 vòng');
    expect(fresh!.provider).toBe('gemini');

    expect(await getFreshCoachPrep(db, appId, 'hash-khac')).toBeNull();

    await db.prepare("UPDATE interview_coach SET created_at = datetime('now', '-8 days')").run();
    expect(await getFreshCoachPrep(db, appId, 'hash-1')).toBeNull();
    expect(await getFreshCoachPrep(db, appId, 'hash-1', 30)).not.toBeNull();
  });

  it('getCoachByApplication: latest-wins bất kể hash/TTL; content rác → null', async () => {
    const db = createAuthDb();
    const appId = await seed(db);
    await saveCoachPrep(db, appId, USER, 'hash-1', PREP, 'gemini');
    await saveCoachPrep(db, appId, USER, 'hash-2', { ...PREP, processOverview: 'Bản mới' }, 'groq');
    // created_at chỉ đến giây — backdate bản cũ để latest-wins xác định
    await db.prepare("UPDATE interview_coach SET created_at = datetime('now', '-1 minute') WHERE llm_provider = 'gemini'").run();

    const latest = await getCoachByApplication(db, appId);
    expect(latest!.prep.processOverview).toBe('Bản mới');
    expect(latest!.provider).toBe('groq');

    await db.prepare("UPDATE interview_coach SET content_json = 'rác' WHERE llm_provider = 'groq'").run();
    // bản mới nhất hỏng schema → null (không tự rơi về bản cũ — caller quyết định regenerate)
    expect(await getCoachByApplication(db, appId)).toBeNull();
  });

  it('parseCoachPrep: JSON rác / sai schema → null', () => {
    expect(parseCoachPrep('not-json')).toBeNull();
    expect(parseCoachPrep(JSON.stringify({ processOverview: 'thiếu field' }))).toBeNull();
    expect(parseCoachPrep(JSON.stringify(PREP))).not.toBeNull();
  });
});

// ADR-308: runCoachJob — chạy trọn lần sinh trong job llm_jobs: mọi lối ra đều
// chốt job (done kèm kết quả / failed + hoàn credit đúng một lần), kết quả bị
// bỏ khi job đã chết giữa chừng (superseded — không có đường vừa hoàn vừa có).

const GEN_INPUT: CoachGenerationInput = {
  jobTitle: 'React dev',
  company: 'Acme',
  jobSkills: ['React'],
  jdExcerpt: 'React + Node',
  matchedSkills: ['React'],
  missingSkills: ['Go'],
  score: 80,
  profileHeadline: 'FE dev',
  profileSkills: ['React'],
  existingStepLabels: [],
};

async function creditsOf(db: D1Database): Promise<number> {
  const row = await db.prepare('SELECT match_credits AS c FROM users WHERE id = ?').bind(USER).first<{ c: number }>();
  return row?.c ?? -1;
}

/** Job đã claim + đã trả credit — như route làm trước khi gọi runCoachJob. */
async function claimedChargedJob(db: D1Database, appId: string): Promise<string> {
  const claim = await claimJob(db, { applicationId: appId, userId: USER, task: 'coach', inputHash: 'hash-t' });
  expect(claim.claimed).toBe(true);
  const spend = await consumeCreditForJob(db, USER, claim.job!.id, 'coach');
  expect(spend.ok).toBe(true);
  return claim.job!.id;
}

function fakeGenerate(
  impl: (env: CloudflareEnv, input: { userId?: string }) => Promise<{ prep: InterviewCoachPrep; provider: string; usage: [] }>
) {
  return impl;
}

describe('runCoachJob (ADR-308)', () => {
  it('thành công: lưu playbook + chốt done + seed steps khi chưa có lộ trình', async () => {
    const db = createAuthDb();
    const appId = await seed(db);
    const jobId = await claimedChargedJob(db, appId);
    expect(await creditsOf(db)).toBe(19);

    const outcome = await runCoachJob({
      db,
      env: {} as CloudflareEnv,
      jobId,
      applicationId: appId,
      userId: USER,
      inputHash: 'hash-t',
      input: GEN_INPUT,
      hadSteps: false,
      generate: fakeGenerate(async () => ({ prep: PREP, provider: 'gemini', usage: [] })),
      heartbeatMs: 60_000, // không đập tim trong test
    });

    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.provider).toBe('gemini');
      expect(outcome.stepsSeeded).toBe(true);
    }
    const job = await getJobById(db, jobId);
    expect(job!.status).toBe('done');
    expect(job!.resultId).toBe(outcome.ok ? outcome.id : null);
    const saved = await getCoachByApplication(db, appId);
    expect(saved!.prep.processOverview).toContain('3 vòng');
    // stages (1 vòng) + "Kết quả cuối"
    expect((await db.prepare('SELECT COUNT(*) AS n FROM application_steps').first<{ n: number }>())!.n).toBe(2);
    expect(await creditsOf(db)).toBe(19); // thành công → giữ nguyên
  });

  it('hadSteps: không seed đè lộ trình user đã có', async () => {
    const db = createAuthDb();
    const appId = await seed(db);
    await db
      .prepare("INSERT INTO application_steps (id, application_id, label, position) VALUES ('st-1', ?, 'Sơ duyệt', 0)")
      .bind(appId)
      .run();
    const jobId = await claimedChargedJob(db, appId);

    const outcome = await runCoachJob({
      db,
      env: {} as CloudflareEnv,
      jobId,
      applicationId: appId,
      userId: USER,
      inputHash: 'hash-t',
      input: GEN_INPUT,
      hadSteps: true,
      generate: fakeGenerate(async () => ({ prep: PREP, provider: 'gemini', usage: [] })),
    });

    expect(outcome.ok && outcome.stepsSeeded).toBe(false);
    expect((await db.prepare('SELECT COUNT(*) AS n FROM application_steps').first<{ n: number }>())!.n).toBe(1);
  });

  it('LlmError: chốt failed/llm_failed + hoàn credit + ghi llm_usage attempts', async () => {
    const db = createAuthDb();
    const appId = await seed(db);
    const jobId = await claimedChargedJob(db, appId);

    const outcome = await runCoachJob({
      db,
      env: {} as CloudflareEnv,
      jobId,
      applicationId: appId,
      userId: USER,
      inputHash: 'hash-t',
      input: GEN_INPUT,
      hadSteps: false,
      generate: fakeGenerate(async () => {
        throw new LlmError('Tất cả LLM provider đều thất bại', [
          { providerId: 'gemini', model: 'gemini-2.5-flash', status: 'http_error', tokensIn: null, tokensOut: null, estimated: 0, durationMs: 12 },
        ]);
      }),
    });

    expect(outcome).toMatchObject({ ok: false, reason: 'llm_failed' });
    const job = await getJobById(db, jobId);
    expect(job!.status).toBe('failed');
    expect(job!.error).toBe('llm_failed');
    expect(job!.refundedAt).not.toBeNull();
    expect(await creditsOf(db)).toBe(20);
    expect((await db.prepare("SELECT COUNT(*) AS n FROM llm_usage WHERE status = 'http_error'").first<{ n: number }>())!.n).toBe(1);
    expect(await getCoachByApplication(db, appId)).toBeNull();
  });

  it('exception ngoài LLM (vd. D1): chốt failed/internal_error + hoàn credit, không throw', async () => {
    const db = createAuthDb();
    const appId = await seed(db);
    const jobId = await claimedChargedJob(db, appId);

    const outcome = await runCoachJob({
      db,
      env: {} as CloudflareEnv,
      jobId,
      applicationId: appId,
      userId: USER,
      inputHash: 'hash-t',
      input: GEN_INPUT,
      hadSteps: false,
      generate: fakeGenerate(async () => {
        throw new Error('boom ngoài LLM');
      }),
    });

    expect(outcome).toMatchObject({ ok: false, reason: 'internal_error' });
    const job = await getJobById(db, jobId);
    expect(job!.error).toBe('internal_error');
    expect(await creditsOf(db)).toBe(20);
  });

  it('job chết giữa chừng (reload): kết quả bị bỏ (superseded) — không lưu, không đụng credit đã hoàn', async () => {
    const db = createAuthDb();
    const appId = await seed(db);
    const jobId = await claimedChargedJob(db, appId);
    // Giả lập worker bị huỷ sau khi client rời: tim ngưng → bị chốt + hoàn.
    await db.prepare("UPDATE llm_jobs SET heartbeat_at = datetime('now', '-60 seconds') WHERE id = ?").bind(jobId).run();
    await abandonDeadJobs(db, { applicationId: appId, task: 'coach' });
    expect(await creditsOf(db)).toBe(20);

    const outcome = await runCoachJob({
      db,
      env: {} as CloudflareEnv,
      jobId,
      applicationId: appId,
      userId: USER,
      inputHash: 'hash-t',
      input: GEN_INPUT,
      hadSteps: false,
      generate: fakeGenerate(async () => ({ prep: PREP, provider: 'gemini', usage: [] })),
    });

    expect(outcome).toMatchObject({ ok: false, reason: 'superseded' });
    expect(await getCoachByApplication(db, appId)).toBeNull();
    expect((await db.prepare('SELECT COUNT(*) AS n FROM llm_jobs WHERE status = \'failed\'').first<{ n: number }>())!.n).toBe(1);
    expect(await creditsOf(db)).toBe(20); // hoàn đúng một lần, không đụng thêm
  });
});
