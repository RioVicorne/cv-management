// Orchestration Assessment Run (ADR-139, Phase 2): đọc snapshot ví + evidence →
// calculators → ghi run + kết quả trong MỘT db.batch (atomic như pattern
// upsertJobs). Idempotent: fingerprint chưa đổi → trả run hiện hành không tính lại.

import {
  assessCompetency,
  assessLevel,
  assessSkill,
  bundleToAssessmentInput,
  loadActiveRuleSet,
  loadFramework,
  overallConfidence,
  walletFingerprint,
  type AssessmentInput,
  type RuleConfig,
} from './engine';
import { getWalletBundle } from '@/lib/wallet';
import { getOccupationSkillNames } from '@/lib/careers';
import type { RuleConfig as RC } from './engine';

export interface RunResult {
  ok: boolean;
  status: number;
  code?: string;
  message?: string;
  runId?: string;
  reused?: boolean;
}

interface EvidenceLinkRow {
  skill_id: string | null;
  tier: string;
}

async function loadEvidenceLite(db: D1Database, userId: string): Promise<Array<{ skillName: string | null; tier: string }>> {
  const { results } = await db
    .prepare(
      `SELECT el.skill_id, el.tier, s.name AS skill_name, wi.data_json
       FROM evidence_links el
       LEFT JOIN skills s ON s.id = el.skill_id
       JOIN wallet_items wi ON wi.id = el.wallet_item_id
       WHERE el.user_id = ? AND el.status = 'active'`
    )
    .bind(userId)
    .all<EvidenceLinkRow & { skill_name: string | null; data_json: string }>();
  return (results ?? []).map((r) => ({
    // Ưu tiên tên chuẩn catalog; fallback tên skill trong item ví (link gắn item)
    skillName: r.skill_name ?? safeSkillName(r.data_json),
    tier: r.tier,
  }));
}

function safeSkillName(dataJson: string): string | null {
  try {
    const data = JSON.parse(dataJson) as { name?: unknown };
    return typeof data.name === 'string' ? data.name : null;
  } catch {
    return null;
  }
}

export async function runAssessment(
  db: D1Database,
  userId: string,
  occupationId: string,
  trackId: string
): Promise<RunResult> {
  const [ruleSet, framework] = await Promise.all([loadActiveRuleSet(db), loadFramework(db, occupationId)]);
  if (!ruleSet) return { ok: false, status: 503, code: 'no_rule_set', message: 'Chưa có bộ quy tắc đánh giá đang hoạt động.' };
  if (framework.length === 0) {
    return { ok: false, status: 422, code: 'no_framework', message: 'Nghề này chưa có khung năng lực — chưa thể đánh giá (ADR-138: không chấm mù).' };
  }

  let rules: RuleConfig;
  try {
    rules = JSON.parse(ruleSet.config_json) as RuleConfig;
  } catch {
    return { ok: false, status: 503, code: 'rule_set_invalid', message: 'Bộ quy tắc đánh giá hỏng cấu hình.' };
  }

  const track = await db.prepare('SELECT id, code FROM career_tracks WHERE id = ?').bind(trackId).first<{ id: string; code: string }>();
  if (!track) return { ok: false, status: 400, code: 'invalid_track', message: 'Hướng nghề không hợp lệ.' };

  const occ = await db
    .prepare("SELECT id FROM occupations WHERE id = ? AND kind = 'occupation' AND status = 'active'")
    .bind(occupationId)
    .first<{ id: string }>();
  if (!occ) return { ok: false, status: 400, code: 'invalid_occupation', message: 'Nghề nghiệp không hợp lệ.' };

  const [bundle, evidence, occupationSkillNames] = await Promise.all([
    getWalletBundle(db, userId),
    loadEvidenceLite(db, userId),
    getOccupationSkillNames(db, occupationId),
  ]);

  const input: AssessmentInput = { ...bundleToAssessmentInput(bundle, evidence), occupationSkillNames };
  const fingerprint = walletFingerprint(input, occupationId, trackId);

  // Idempotent (ADR-139): run hiện hành cùng rule_set + fingerprint còn hiệu lực
  const existing = await db
    .prepare(
      `SELECT id FROM assessment_runs
       WHERE user_id = ? AND occupation_id = ? AND track_id = ? AND rule_set_id = ?
         AND wallet_fingerprint = ? AND invalidated_at IS NULL
       ORDER BY evaluated_at DESC LIMIT 1`
    )
    .bind(userId, occupationId, trackId, ruleSet.id, fingerprint)
    .first<{ id: string }>();
  if (existing) return { ok: true, status: 200, runId: existing.id, reused: true };

  // Calculators
  const skillOutcomes = input.claims.map((claim) => assessSkill(claim, evidenceTiersFor(input, claim.name), rules));
  const dims = framework.filter((d) => d.trackScope.length === 0 || d.trackScope.includes(track.code));
  const competencyOutcomes = dims.map((d) => assessCompetency(d.code, input, rules));
  const gates = rules.levelGates[track.code] ?? {};
  const level = assessLevel(track.code, competencyOutcomes, gates, rules);
  const confidence = overallConfidence(skillOutcomes, rules);
  const coverage = level.coverage;
  const runStatus =
    level.status === 'insufficient_data' ? 'insufficient_data' : level.status === 'assessed' ? 'assessed' : 'provisional';

  // Ghi atomic: invalidate run cũ + insert run mới + kết quả
  const runId = crypto.randomUUID();
  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `UPDATE assessment_runs SET invalidated_at = datetime('now')
         WHERE user_id = ? AND occupation_id = ? AND track_id = ? AND invalidated_at IS NULL`
      )
      .bind(userId, occupationId, trackId),
    db
      .prepare(
        `INSERT INTO assessment_runs (id, user_id, occupation_id, track_id, rule_set_id, wallet_fingerprint, status, level_code, overall_confidence, evidence_coverage, evaluated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
      )
      .bind(runId, userId, occupationId, trackId, ruleSet.id, fingerprint, runStatus, level.levelCode, confidence, coverage),
    ...skillOutcomes.map((s) =>
      db
        .prepare(
          `INSERT INTO skill_assessments (run_id, skill_name, proficiency, status, confidence, evidence_tier_max)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
        .bind(runId, s.skillName, s.proficiency, s.status, s.confidence, s.evidenceTierMax)
    ),
    ...competencyOutcomes.map((c, i) =>
      db
        .prepare(
          `INSERT INTO competency_results (run_id, dimension_id, score, status, evidence_count)
           VALUES (?, ?, ?, ?, ?)`
        )
        .bind(runId, dims[i]!.id, c.score, c.status, c.evidenceCount)
    ),
    db
      .prepare(`INSERT INTO career_level_result (run_id, level_code, next_level_gaps_json, decision_trace_json) VALUES (?, ?, ?, ?)`)
      .bind(runId, level.levelCode, JSON.stringify(level.nextGaps), JSON.stringify(level.trace)),
  ];
  await db.batch(statements);
  return { ok: true, status: 200, runId, reused: false };
}

function evidenceTiersFor(input: AssessmentInput, skillName: string): string[] {
  const lower = skillName.toLowerCase();
  return input.evidence.filter((e) => e.skillName && e.skillName.toLowerCase() === lower).map((e) => e.tier);
}

// ---- Đọc kết quả hiện hành (DTO user — ADR-144: không trả weights/trace) ----

export interface CurrentRunDto {
  runId: string;
  status: string;
  levelCode: string | null;
  confidence: number | null;
  evidenceCoverage: number | null;
  evaluatedAt: string | null;
  needsReassessment: boolean;
  skills: Array<{ name: string; proficiency: number | null; status: string; confidence: number | null }>;
  dimensions: Array<{ code: string; name: string | null; status: string }>;
  nextGaps: string[];
}

interface RunRow {
  id: string;
  status: string;
  level_code: string | null;
  overall_confidence: number | null;
  evidence_coverage: number | null;
  evaluated_at: string | null;
  invalidated_at: string | null;
}

export async function getCurrentRun(
  db: D1Database,
  userId: string,
  occupationId: string,
  trackId: string
): Promise<CurrentRunDto | null> {
  const run = await db
    .prepare(
      `SELECT id, status, level_code, overall_confidence, evidence_coverage, evaluated_at, invalidated_at
       FROM assessment_runs
       WHERE user_id = ? AND occupation_id = ? AND track_id = ?
       ORDER BY evaluated_at DESC LIMIT 1`
    )
    .bind(userId, occupationId, trackId)
    .first<RunRow>();
  if (!run) return null;

  const [skillRows, dimRows, levelRow] = await Promise.all([
    db
      .prepare('SELECT skill_name, proficiency, status, confidence FROM skill_assessments WHERE run_id = ? ORDER BY skill_name')
      .bind(run.id)
      .all<{ skill_name: string; proficiency: number | null; status: string; confidence: number | null }>(),
    db
      .prepare(
        `SELECT d.code, d.name, cr.status FROM competency_results cr
         JOIN competency_dimensions d ON d.id = cr.dimension_id WHERE cr.run_id = ? ORDER BY d.code`
      )
      .bind(run.id)
      .all<{ code: string; name: string | null; status: string }>(),
    db.prepare('SELECT next_level_gaps_json FROM career_level_result WHERE run_id = ?').bind(run.id).first<{ next_level_gaps_json: string }>(),
  ]);

  return {
    runId: run.id,
    status: run.status,
    levelCode: run.level_code,
    confidence: run.overall_confidence,
    evidenceCoverage: run.evidence_coverage,
    evaluatedAt: run.evaluated_at,
    needsReassessment: run.invalidated_at !== null,
    skills: (skillRows.results ?? []).map((s) => ({
      name: s.skill_name,
      proficiency: s.proficiency,
      status: s.status,
      confidence: s.confidence,
    })),
    dimensions: (dimRows.results ?? []).map((d) => ({ code: d.code, name: d.name, status: d.status })),
    nextGaps: (() => {
      try {
        return JSON.parse(levelRow?.next_level_gaps_json ?? '[]') as string[];
      } catch {
        return [];
      }
    })(),
  };
}

export type { RC };
