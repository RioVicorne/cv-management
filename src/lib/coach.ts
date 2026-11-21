// Service tầng interview_coach (D1) — cache playbook chiến lược phỏng vấn
// (ADR-163) theo pattern roadmaps: append-only, latest-wins. Cache hit khi
// còn mới hơn TTL 7 ngày VÀ khớp input_hash (JD/đối chiếu/profile/label vòng
// đổi → hash đổi → sinh lại). Đọc lại luôn parse zod — dữ liệu rác trả null.
// ADR-308: lần sinh chạy trong job llm_jobs (runCoachJob) — tim đập trong lúc
// chờ LLM, mọi lối ra chốt job; client tải lại trang giữa chừng theo dõi tiếp
// job cũ qua GET /coach thay vì sinh mới.

import { sha256Hex } from '@/lib/auth/codec';
import { listSteps, seedSteps } from '@/lib/applications';
import { completeJob, heartbeatJob, releaseJob, LLM_JOB_HEARTBEAT_MS } from '@/lib/llm-jobs';
import { LlmError } from '@/lib/llm/client';
import { generateInterviewCoach } from '@/lib/llm/generate-interview-coach';
import { recordUsage, toUsageAttempts } from '@/lib/llm/usage';
import { interviewCoachSchema, type InterviewCoachPrep } from '@/lib/schemas/application';

export const COACH_TTL_DAYS = 7;
/** Bump khi đổi prompt/schema làm playbook cũ không còn tương thích. */
export const COACH_CACHE_VERSION = 'v1';

export interface CoachPrepRow {
  id: string;
  prep: InterviewCoachPrep;
  provider: string | null;
  createdAt: string;
}

export function parseCoachPrep(json: string): InterviewCoachPrep | null {
  try {
    const result = interviewCoachSchema.safeParse(JSON.parse(json));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

/** Cache key: mọi đầu vào ảnh hưởng nội dung playbook — đổi cái nào cũng sinh lại. */
export async function coachInputHash(parts: {
  jobId: string;
  jdExcerpt: string;
  score: number | null;
  matchedSkills: string[];
  missingSkills: string[];
  profileSkills: string[];
  profileHeadline: string;
  stepLabels: string[];
}): Promise<string> {
  const payload = JSON.stringify([
    COACH_CACHE_VERSION,
    parts.jobId,
    parts.jdExcerpt,
    parts.score,
    [...parts.matchedSkills].sort(),
    [...parts.missingSkills].sort(),
    [...parts.profileSkills].sort(),
    parts.profileHeadline,
    parts.stepLabels,
  ]);
  return sha256Hex(payload);
}

/** Playbook còn mới (≤ttlDays) + đúng input_hash hiện tại — null nếu hết hạn/hỏng/changes. */
export async function getFreshCoachPrep(
  db: D1Database,
  applicationId: string,
  inputHash: string,
  ttlDays: number = COACH_TTL_DAYS
): Promise<CoachPrepRow | null> {
  const row = await db
    .prepare(
      `SELECT id, content_json, llm_provider, created_at FROM interview_coach
       WHERE application_id = ? AND input_hash = ? AND created_at > datetime('now', '-' || ? || ' days')
       ORDER BY created_at DESC LIMIT 1`
    )
    .bind(applicationId, inputHash, ttlDays)
    .first<{ id: string; content_json: string; llm_provider: string | null; created_at: string }>();
  if (!row) return null;
  const prep = parseCoachPrep(row.content_json);
  return prep ? { id: row.id, prep, provider: row.llm_provider, createdAt: row.created_at } : null;
}

/** Playbook mới nhất của application (GET apply-brief) — không quan tâm hash/TTL. */
export async function getCoachByApplication(db: D1Database, applicationId: string): Promise<CoachPrepRow | null> {
  const row = await db
    .prepare(
      `SELECT id, content_json, llm_provider, created_at FROM interview_coach
       WHERE application_id = ? ORDER BY created_at DESC LIMIT 1`
    )
    .bind(applicationId)
    .first<{ id: string; content_json: string; llm_provider: string | null; created_at: string }>();
  if (!row) return null;
  const prep = parseCoachPrep(row.content_json);
  return prep ? { id: row.id, prep, provider: row.llm_provider, createdAt: row.created_at } : null;
}

export async function saveCoachPrep(
  db: D1Database,
  applicationId: string,
  userId: string,
  inputHash: string,
  prep: InterviewCoachPrep,
  provider: string
): Promise<string> {
  const id = crypto.randomUUID();
  await db
    .prepare('INSERT INTO interview_coach (id, application_id, user_id, input_hash, content_json, llm_provider) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, applicationId, userId, inputHash, JSON.stringify(prep), provider)
    .run();
  return id;
}

/**
 * Statement lưu playbook CHỈ KHI job vẫn running — nhúng vào completeJob
 * (ADR-308): job đã bị chốt chết (tải lại trang làm runtime huỷ invocation)
 * thì BỎ kết quả, không lưu — không tồn tại đường vừa hoàn credit vừa có kết quả.
 */
export function coachPrepInsertStmt(
  db: D1Database,
  job: { id: string; applicationId: string; userId: string },
  inputHash: string,
  prep: InterviewCoachPrep,
  provider: string,
  prepId: string
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO interview_coach (id, application_id, user_id, input_hash, content_json, llm_provider)
       SELECT ?, ?, ?, ?, ?, ?
       WHERE EXISTS (SELECT 1 FROM llm_jobs WHERE id = ? AND status = 'running')`
    )
    .bind(prepId, job.applicationId, job.userId, inputHash, JSON.stringify(prep), provider, job.id);
}

/** Đầu vào cho một lần sinh playbook — route gom từ job/match/profile/steps. */
export interface CoachGenerationInput {
  jobTitle: string;
  company: string | null;
  jobSkills: string[];
  jdExcerpt: string;
  matchedSkills: string[];
  missingSkills: string[];
  score: number | null;
  profileHeadline: string;
  profileSkills: string[];
  existingStepLabels: string[];
}

export type CoachJobOutcome =
  | { ok: true; id: string; prep: InterviewCoachPrep; provider: string; stepsSeeded: boolean }
  | { ok: false; reason: 'llm_failed' | 'internal_error' | 'superseded'; detail?: string };

/**
 * Chạy TRỌN một lần sinh playbook trong job đã claim (ADR-308): tim đập quanh
 * LLM; mọi lối ra đều chốt job — done kèm kết quả (lưu + chốt cùng một batch,
 * chỉ khi job còn running), hoặc failed + hoàn credit đúng một lần. Không bao
 * giờ throw: trả outcome cho route dựng response.
 */
export async function runCoachJob(deps: {
  db: D1Database;
  env: CloudflareEnv;
  jobId: string;
  applicationId: string;
  userId: string;
  inputHash: string;
  input: CoachGenerationInput;
  /** Đã có application_steps trước lúc gọi LLM — có thì không seed lại. */
  hadSteps: boolean;
  /** Inject cho test; mặc định dùng LLM thật. */
  generate?: typeof generateInterviewCoach;
  heartbeatMs?: number;
}): Promise<CoachJobOutcome> {
  const generate = deps.generate ?? generateInterviewCoach;
  const beat = setInterval(
    () => void heartbeatJob(deps.db, deps.jobId).catch(() => undefined),
    deps.heartbeatMs ?? LLM_JOB_HEARTBEAT_MS
  );
  try {
    let generated: Awaited<ReturnType<typeof generateInterviewCoach>>;
    try {
      generated = await generate(deps.env, { ...deps.input, userId: deps.userId });
    } catch (err) {
      if (err instanceof LlmError) {
        console.error('[coach] LLM thất bại:', err.attempts);
        await recordUsage(deps.db, deps.userId, toUsageAttempts('coach', err.attempts));
        await releaseJob(deps.db, deps.jobId, 'llm_failed');
        return { ok: false, reason: 'llm_failed', detail: err.message };
      }
      throw err;
    }

    await recordUsage(deps.db, deps.userId, generated.usage);

    const prepId = crypto.randomUUID();
    const kept = await completeJob(
      deps.db,
      deps.jobId,
      prepId,
      coachPrepInsertStmt(
        deps.db,
        { id: deps.jobId, applicationId: deps.applicationId, userId: deps.userId },
        deps.inputHash,
        generated.prep,
        generated.provider,
        prepId
      )
    );
    // Job bị chốt chết giữa chừng (client rời + runtime huỷ, ai đó reclaimed)
    // → không có kết quả, credit đã được hoàn bởi bên chốt — báo superseded.
    if (!kept) return { ok: false, reason: 'superseded' };

    // Chưa có lộ trình → seed application_steps từ các vòng playbook (label/
    // focus=goal/prep/timelineHint; seedSteps tự thêm bước "Kết quả cuối").
    // List lại SAU call LLM (~30s): user có thể đã bấm "Tạo lộ trình" song
    // song trong lúc chờ — tránh seed đúp. Best-effort: playbook đã lưu +
    // credit đã đúng chỗ, lỗi seed chỉ bỏ qua steps.
    let stepsSeeded = false;
    if (!deps.hadSteps && (await listSteps(deps.db, deps.userId, deps.applicationId)).length === 0) {
      try {
        await seedSteps(
          deps.db,
          deps.applicationId,
          generated.prep.stages.map((stage) => ({
            label: stage.label,
            focus: stage.goal,
            prep: stage.prep,
            timelineHint: stage.timelineHint,
          }))
        );
        stepsSeeded = true;
      } catch (err) {
        console.error('[coach] seed application_steps thất bại (bỏ qua — playbook đã lưu):', err);
      }
    }

    return { ok: true, id: prepId, prep: generated.prep, provider: generated.provider, stepsSeeded };
  } catch (err) {
    console.error('[coach] lỗi ngoài LLM — chốt job + hoàn credit:', err);
    await releaseJob(deps.db, deps.jobId, 'internal_error').catch((releaseErr) => {
      // Lỗi cả lệnh chốt (D1 giật): tim đã ngừng → job chết sẽ được POST kế/
      // cron chốt + hoàn (abandonDeadJobs).
      console.error('[coach] không chốt được job lỗi (đợi cron/POST kế tiếp hoàn credit):', releaseErr);
    });
    return { ok: false, reason: 'internal_error', detail: err instanceof Error ? err.message : String(err) };
  } finally {
    clearInterval(beat);
  }
}
