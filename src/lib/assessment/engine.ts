// Module 4 — Assessment Engine (ADR-138/139, Phase 2).
// Rules-first: KHÔNG LLM call; deterministic theo (ví, rule_set) — replay cùng
// fingerprint cho cùng kết quả (test khóa bất biến này). Số năm kinh nghiệm
// KHÔNG nằm trong công thức level — chỉ là tín hiệu phụ của confidence.
//
// Trọng số/ngưỡng nằm trong assessment_rule_sets.config_json (seed v1 ghi rõ
// calibration: initial-heuristic — chỉnh = migration mới, không sửa code).

import { getWalletBundle } from '@/lib/wallet';
import { parseStringArray } from '@/lib/json';
import type { WalletBundle } from '@/lib/schemas/wallet';

// ---- Rule set ----

export interface LevelGate {
  minDimensions: number;
  threshold: number;
  minCoverage: number;
  gateDimensions?: string[];
}
export interface RuleConfig {
  calibration: string;
  skillProficiency: {
    claimMap: Record<string, number>;
    evidenceBonus: Record<string, number>;
    proficiencyCapWithoutEvidence: number;
    selfOnlyConfidenceCap: number;
  };
  competency: { minEvidenceCount: number; missingDataScore: number | null };
  levelGates: Record<string, Record<string, LevelGate>>;
  confidence: { evidenceMixWeight: number; volumeWeight: number; volumeSaturate: number };
}

interface RuleSetRow {
  id: string;
  calculator_version: string;
  config_json: string;
}

export async function loadActiveRuleSet(db: D1Database): Promise<RuleSetRow | null> {
  return db
    .prepare("SELECT id, calculator_version, config_json FROM assessment_rule_sets WHERE status = 'active' ORDER BY version DESC LIMIT 1")
    .first<RuleSetRow>();
}

// ---- Framework ----

export interface DimensionSpec {
  id: string;
  code: string;
  name: string;
  nameVi: string | null;
  weight: number;
  trackScope: string[];
  minEvidenceTier: string;
}

export async function loadFramework(db: D1Database, occupationId: string): Promise<DimensionSpec[]> {
  const { results } = await db
    .prepare(
      `SELECT d.id, d.code, d.name, d.weight, d.track_scope_json, d.min_evidence_tier
       FROM competency_frameworks f JOIN competency_dimensions d ON d.framework_id = f.id
       WHERE f.occupation_id = ? AND f.status = 'active'
       ORDER BY d.code`
    )
    .bind(occupationId)
    .all<{
      id: string;
      code: string;
      name: string;
      weight: number;
      track_scope_json: string;
      min_evidence_tier: string;
    }>();
  return (results ?? []).map((d) => ({
    id: d.id,
    code: d.code,
    name: d.name,
    nameVi: null,
    weight: d.weight,
    trackScope: parseStringArray(d.track_scope_json),
    minEvidenceTier: d.min_evidence_tier,
  }));
}

// ---- Input snapshot ----

export interface SkillClaim {
  name: string;
  level?: string;
  confirmed: boolean;
  years?: number;
}

export interface EvidenceLite {
  skillName: string | null;
  tier: string;
}

export interface ExperienceLite {
  title: string;
  description: string;
  highlights: string[];
  scope?: string;
  impact?: string;
}

export interface AssessmentInput {
  claims: SkillClaim[];
  evidence: EvidenceLite[];
  experiences: ExperienceLite[];
  projects: Array<{ name: string; role?: string; outcome?: string; tech: string[] }>;
  occupationSkillNames: string[];
}

export function bundleToAssessmentInput(bundle: WalletBundle, evidence: EvidenceLite[]): AssessmentInput {
  return {
    claims: bundle.skills.map((s) => ({
      name: s.data.name,
      level: s.data.level,
      confirmed: s.data.source === 'user_confirmed',
      years: s.data.years,
    })),
    evidence,
    experiences: bundle.experiences.map((e) => ({
      title: e.data.title,
      description: e.data.description,
      highlights: e.data.highlights,
    })),
    projects: bundle.projects.map((p) => ({ name: p.data.name, tech: p.data.tech, role: undefined, outcome: undefined })),
    occupationSkillNames: [],
  };
}

/** Fingerprint dữ liệu liên quan — hash chuỗi hóa deterministic ( Flow D / ADR-139). */
export function walletFingerprint(input: AssessmentInput, occupationId: string, trackId: string): string {
  const payload = JSON.stringify({ occupationId, trackId, input });
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < payload.length; i++) {
    h1 = Math.imul(h1 ^ payload.charCodeAt(i), 0x01000193) >>> 0;
    h2 = Math.imul(h2 + payload.charCodeAt(i) * (i + 1), 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16)}${h2.toString(16)}`;
}

// ---- Calculator 1: Skill proficiency (06 §2) ----

export interface SkillAssessmentOutcome {
  skillName: string;
  proficiency: number | null;
  status: 'assessed' | 'provisional' | 'insufficient_evidence';
  confidence: number;
  evidenceTierMax: string | null;
}

const TIER_ORDER = ['self_reported', 'document_extracted', 'supporting', 'externally_verified', 'assessed'];

function evidenceForSkill(input: AssessmentInput, skillName: string): string[] {
  const lower = skillName.toLowerCase();
  return input.evidence.filter((e) => e.skillName && e.skillName.toLowerCase() === lower).map((e) => e.tier);
}

export function assessSkill(claim: SkillClaim, tiers: string[], rules: RuleConfig): SkillAssessmentOutcome {
  const bestTier = tiers.reduce<string | null>((best, t) => {
    if (best === null) return t;
    return TIER_ORDER.indexOf(t) > TIER_ORDER.indexOf(best) ? t : best;
  }, null);

  if (!claim.level && tiers.length === 0) {
    return { skillName: claim.name, proficiency: null, status: 'insufficient_evidence', confidence: 0, evidenceTierMax: null };
  }

  const claimBase = claim.level ? (rules.skillProficiency.claimMap[claim.level] ?? 2) : 1;
  const bonus = bestTier ? (rules.skillProficiency.evidenceBonus[bestTier] ?? 0) : 0;
  let proficiency = Math.min(5, claimBase + bonus);
  const capped = !bestTier && proficiency > rules.skillProficiency.proficiencyCapWithoutEvidence;
  if (capped) proficiency = rules.skillProficiency.proficiencyCapWithoutEvidence;

  // Confidence: tự khai không evidence → trần selfOnlyConfidenceCap; có evidence tăng theo tier
  const tierConf = bestTier ? 0.4 + 0.15 * TIER_ORDER.indexOf(bestTier) : rules.skillProficiency.selfOnlyConfidenceCap;
  const volumeConf = Math.min(1, 0.5 + 0.1 * Math.min(tiers.length, 5));
  let confidence = Math.min(1, Math.round((tierConf * 0.6 + volumeConf * 0.4) * 100) / 100);
  // trần self-only áp CUỐI CÙNG (06 §6: chỉ tự khai → Provisional, confidence thấp)
  if (!bestTier) confidence = Math.min(confidence, rules.skillProficiency.selfOnlyConfidenceCap);

  return {
    skillName: claim.name,
    proficiency: Math.round(proficiency * 2) / 2, // bước 0.5 rồi scale về 1–5 int khi hiển thị
    status: bestTier ? 'assessed' : 'provisional',
    confidence,
    evidenceTierMax: bestTier,
  };
}

// ---- Calculator 2: Competency dimensions (06 §3) — v1 heuristic từ dữ liệu cấu trúc ----

export interface CompetencyOutcome {
  dimensionCode: string;
  score: number | null;
  status: 'scored' | 'insufficient';
  evidenceCount: number;
}

function occupationSkillScore(input: AssessmentInput, rules: RuleConfig): number | null {
  const occ = new Set(input.occupationSkillNames.map((s) => s.toLowerCase()));
  const relevant = input.claims.filter((c) => occ.has(c.name.toLowerCase()));
  if (relevant.length === 0) return null;
  const scores = relevant.map((c) => assessSkill(c, evidenceForSkill(input, c.name), rules).proficiency ?? 1);
  return scores.reduce((a, b) => a + b, 0) / scores.length;
}

function textRichness(values: string[]): number | null {
  const filled = values.filter((v) => v && v.trim().length >= 10).length;
  if (filled === 0) return null;
  return Math.min(5, 1 + filled); // 1 mục mô tả tử tế = 2 … bão hòa 5
}

export function assessCompetency(code: string, input: AssessmentInput, rules: RuleConfig): CompetencyOutcome {
  switch (code) {
    case 'prof_capability': {
      const score = occupationSkillScore(input, rules);
      return score === null
        ? { dimensionCode: code, score: null, status: 'insufficient', evidenceCount: 0 }
        : { dimensionCode: code, score, status: 'scored', evidenceCount: input.claims.length };
    }
    case 'exp_relevance': {
      const score = textRichness(input.experiences.map((e) => `${e.title} ${e.description}`));
      return score === null
        ? { dimensionCode: code, score: null, status: 'insufficient', evidenceCount: 0 }
        : { dimensionCode: code, score, status: 'scored', evidenceCount: input.experiences.length };
    }
    case 'autonomy':
    case 'problem_complexity': {
      const score = textRichness(input.projects.map((p) => `${p.name} ${p.tech.join(' ')}`));
      return score === null
        ? { dimensionCode: code, score: null, status: 'insufficient', evidenceCount: 0 }
        : { dimensionCode: code, score, status: 'scored', evidenceCount: input.projects.length };
    }
    case 'scope_resp': {
      const score = textRichness(input.experiences.map((e) => e.highlights.join('; ')));
      return score === null
        ? { dimensionCode: code, score: null, status: 'insufficient', evidenceCount: 0 }
        : { dimensionCode: code, score, status: 'scored', evidenceCount: input.experiences.length };
    }
    case 'consistency_quality': {
      const docEvidence = input.evidence.filter((e) => TIER_ORDER.indexOf(e.tier) >= 1).length;
      if (docEvidence === 0 && input.experiences.length === 0) {
        return { dimensionCode: code, score: null, status: 'insufficient', evidenceCount: 0 };
      }
      return { dimensionCode: code, score: Math.min(5, 1 + docEvidence + input.experiences.length * 0.5), status: 'scored', evidenceCount: docEvidence };
    }
    case 'collab_leadership':
    case 'service_delivery': {
      const score = textRichness(input.experiences.map((e) => e.highlights.join('; ')));
      return score === null
        ? { dimensionCode: code, score: null, status: 'insufficient', evidenceCount: 0 }
        : { dimensionCode: code, score, status: 'scored', evidenceCount: input.experiences.length };
    }
    default:
      return { dimensionCode: code, score: null, status: 'insufficient', evidenceCount: 0 };
  }
}

// ---- Calculator 3: Career level qua gates (06 §4) — KHÔNG dùng số năm ----

export interface LevelOutcome {
  levelCode: string | null;
  status: 'assessed' | 'provisional' | 'insufficient_data';
  coverage: number;
  nextGaps: string[];
  trace: Record<string, unknown>;
}

export function assessLevel(
  trackCode: string,
  outcomes: CompetencyOutcome[],
  gates: Record<string, LevelGate>,
  rules: RuleConfig
): LevelOutcome {
  const scored = outcomes.filter((o) => o.status === 'scored' && o.score !== null);
  const coverage = outcomes.length === 0 ? 0 : scored.length / outcomes.length;

  const bandEntries = Object.entries(gates).sort((a, b) => ordinalOf(a[0]) - ordinalOf(b[0]));
  let chosen: { code: string; gate: LevelGate } | null = null;
  const trace: Record<string, unknown> = { tried: [] as string[] };

  for (const [code, gate] of bandEntries) {
    const meetThreshold = scored.filter((o) => (o.score as number) >= gate.threshold);
    const gatesOk = (gate.gateDimensions ?? []).every((g) =>
      scored.some((o) => o.dimensionCode === g && (o.score as number) >= gate.threshold)
    );
    const ok = meetThreshold.length >= gate.minDimensions && gatesOk && coverage >= gate.minCoverage;
    (trace.tried as string[]).push(`${code}: dims=${meetThreshold.length}/${gate.minDimensions} gates=${gatesOk} coverage=${coverage.toFixed(2)} ≥ ${gate.minCoverage}`);
    if (ok) chosen = { code, gate };
  }

  if (!chosen) {
    if (outcomes.every((o) => o.status === 'insufficient')) {
      return { levelCode: null, status: 'insufficient_data', coverage, nextGaps: gapsFor(scored, bandEntries[0]?.[1]), trace };
    }
    return { levelCode: null, status: 'insufficient_data', coverage, nextGaps: gapsFor(scored, bandEntries[0]?.[1]), trace };
  }

  const nextBand = bandEntries.find(([code]) => ordinalOf(code) > ordinalOf(chosen!.code));
  return {
    levelCode: chosen.code,
    status: coverage >= 0.5 ? 'assessed' : 'provisional',
    coverage,
    nextGaps: nextBand ? gapsFor(scored, nextBand[1]) : [],
    trace,
  };
}

function gapsFor(scored: CompetencyOutcome[], gate: LevelGate | undefined): string[] {
  if (!gate) return [];
  return scored.filter((o) => (o.score as number) < gate.threshold).slice(0, 4).map((o) => o.dimensionCode);
}

function ordinalOf(levelCode: string): number {
  return { entry: 1, junior: 2, mid: 3, senior: 4, staff: 5, 'team-lead': 1, manager: 2, 'senior-manager': 3, associate: 1, specialist: 2, expert: 3, emerging: 1, established: 2 }[levelCode] ?? 0;
}

// ---- Calculator 4: overall confidence (06 §6) — tách biệt competency score ----

export function overallConfidence(skillOutcomes: SkillAssessmentOutcome[], rules: RuleConfig): number {
  if (skillOutcomes.length === 0) return 0;
  const withEvidence = skillOutcomes.filter((s) => s.evidenceTierMax).length;
  const mix = withEvidence / skillOutcomes.length;
  const volume = Math.min(1, skillOutcomes.length / rules.confidence.volumeSaturate);
  return Math.round((rules.confidence.evidenceMixWeight * mix + rules.confidence.volumeWeight * volume) * 100) / 100;
}
