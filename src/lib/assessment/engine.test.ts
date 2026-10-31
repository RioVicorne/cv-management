import { describe, expect, it } from 'vitest';
import { createAuthDb } from '@/testing/d1';
import {
  assessCompetency,
  assessLevel,
  assessSkill,
  overallConfidence,
  walletFingerprint,
  type AssessmentInput,
  type LevelGate,
  type SkillClaim,
} from './engine';
import { getCurrentRun, runAssessment } from './runs';
import type { RuleConfig } from './engine';

// Rule v1 seed trong migration 0016 — tái tạo y hệt để unit test calculator
const rules: RuleConfig = {
  calibration: 'initial-heuristic',
  skillProficiency: {
    claimMap: { beginner: 1.5, intermediate: 2.5, advanced: 3.5 },
    evidenceBonus: { self_reported: 0, document_extracted: 0.5, supporting: 1, externally_verified: 1, assessed: 1.5 },
    proficiencyCapWithoutEvidence: 2,
    selfOnlyConfidenceCap: 0.4,
  },
  competency: { minEvidenceCount: 1, missingDataScore: null },
  levelGates: {},
  confidence: { evidenceMixWeight: 0.6, volumeWeight: 0.4, volumeSaturate: 6 },
};

const GATES: Record<string, LevelGate> = {
  entry: { minDimensions: 2, threshold: 1.5, minCoverage: 0 },
  junior: { minDimensions: 3, threshold: 2, minCoverage: 0.2 },
  mid: { minDimensions: 4, threshold: 2.5, minCoverage: 0.3 },
  senior: { minDimensions: 5, threshold: 3, minCoverage: 0.5, gateDimensions: ['prof_capability', 'autonomy'] },
  staff: { minDimensions: 6, threshold: 3.5, minCoverage: 0.6, gateDimensions: ['prof_capability', 'autonomy', 'scope_resp'] },
};

describe('SkillAssessmentCalculator (06 §2)', () => {
  it('Scenario 6: 20 skill tự khai KHÔNG evidence → trần provisional, không tự Advanced', () => {
    const claims: SkillClaim[] = Array.from({ length: 20 }, (_, i) => ({
      name: `Skill ${i}`,
      level: 'advanced',
      confirmed: false,
    }));
    for (const c of claims) {
      const out = assessSkill(c, [], rules);
      expect(out.status).toBe('provisional');
      expect(out.proficiency ?? 0).toBeLessThanOrEqual(rules.skillProficiency.proficiencyCapWithoutEvidence);
      expect(out.confidence).toBeLessThanOrEqual(rules.skillProficiency.selfOnlyConfidenceCap + 0.01);
    }
  });

  it('có evidence tier cao hơn → mức cao hơn + status assessed', () => {
    const claim: SkillClaim = { name: 'React', level: 'advanced', confirmed: true };
    const selfOnly = assessSkill(claim, ['self_reported'], rules);
    const withDoc = assessSkill(claim, ['self_reported', 'document_extracted'], rules);
    expect((withDoc.proficiency ?? 0) > (selfOnly.proficiency ?? 0)).toBe(true);
    expect(withDoc.status).toBe('assessed');
  });

  it('không khai báo + không evidence → insufficient_evidence (không phải Beginner)', () => {
    const out = assessSkill({ name: 'Go', confirmed: false }, [], rules);
    expect(out.status).toBe('insufficient_evidence');
    expect(out.proficiency).toBeNull();
  });
});

describe('CareerLevelCalculator (06 §4) — scenario 1 & 2 master task', () => {
  const dims = ['exp_relevance', 'prof_capability', 'autonomy', 'problem_complexity', 'scope_resp', 'consistency_quality', 'collab_leadership'];

  function outcomes(scores: Record<string, number | null>) {
    return dims.map((code) =>
      scores[code] === null || scores[code] === undefined
        ? { dimensionCode: code, score: null, status: 'insufficient' as const, evidenceCount: 0 }
        : { dimensionCode: code, score: scores[code], status: 'scored' as const, evidenceCount: 1 }
    );
  }

  it('Scenario 1: 8 năm nhưng mọi dimension chỉ 2.0 → KHÔNG Senior', () => {
    // 7/7 dimension scored ở mức thấp (mô phỏng kinh nghiệm dài nhưng việc đơn giản)
    const level = assessLevel('ic', outcomes(Object.fromEntries(dims.map((d) => [d, 2.0]))), GATES, rules);
    expect(level.levelCode).not.toBe('senior');
    expect(['junior', 'mid']).toContain(level.levelCode);
  });

  it('Scenario 2: dimension cao đồng loạt → Senior được (không trần theo năm — engine không nhận số năm)', () => {
    const level = assessLevel(
      'ic',
      outcomes({ exp_relevance: 3.5, prof_capability: 3.5, autonomy: 3.2, problem_complexity: 3.5, scope_resp: 3.0, consistency_quality: 3.5, collab_leadership: 3.0 }),
      GATES,
      rules
    );
    expect(level.levelCode).toBe('senior');
  });

  it('gate dimension thiếu (autonomy thấp) → không đạt Senior dù đủ số dimension', () => {
    const level = assessLevel(
      'ic',
      outcomes({ exp_relevance: 3.5, prof_capability: 3.5, autonomy: 2.0, problem_complexity: 3.5, scope_resp: 3.5, consistency_quality: 3.5, collab_leadership: 3.5 }),
      GATES,
      rules
    );
    expect(level.levelCode).not.toBe('senior');
  });

  it('mọi dimension insufficient → insufficient_data, không gán level', () => {
    const level = assessLevel('ic', outcomes({}), GATES, rules);
    expect(level.levelCode).toBeNull();
    expect(level.status).toBe('insufficient_data');
  });
});

describe('overallConfidence — tách competency score (06 §6)', () => {
  it('confidence thấp khi không evidence, dù skill nhiều', () => {
    const many = Array.from({ length: 10 }, (_, i) => ({
      skillName: `S${i}`,
      proficiency: 3,
      status: 'provisional' as const,
      confidence: 0.4,
      evidenceTierMax: null,
    }));
    expect(overallConfidence(many, rules)).toBeLessThan(0.5);
  });
});

describe('runAssessment — integration (ADR-139)', () => {
  const USER = 'u-assess-1';

  async function seed(db: D1Database, skills: Array<{ name: string; level?: string }>): Promise<void> {
    await db
      .prepare("INSERT INTO users (id, primary_auth_key, email, name, onboarded) VALUES (?, ?, ?, 'An', 1)")
      .bind(USER, `google:${USER}`, `${USER}@example.com`)
      .run();
    for (const s of skills) {
      await db
        .prepare("INSERT INTO wallet_items (id, user_id, kind, data_json) VALUES (?, ?, 'skill', ?)")
        .bind(crypto.randomUUID(), USER, JSON.stringify({ name: s.name, level: s.level, source: 'user_confirmed' }))
        .run();
    }
  }

  it('chạy được cho SWE/IC, ghi run + idempotent theo fingerprint (reused)', async () => {
    const db = createAuthDb();
    await seed(db, [
      { name: 'TypeScript', level: 'intermediate' },
      { name: 'React', level: 'intermediate' },
      { name: 'Node.js' },
    ]);
    const first = await runAssessment(db, USER, 'occ-swe', 'track-ic');
    expect(first.ok).toBe(true);
    expect(first.reused).toBe(false);
    const second = await runAssessment(db, USER, 'occ-swe', 'track-ic');
    expect(second.reused).toBe(true);

    const current = await getCurrentRun(db, USER, 'occ-swe', 'track-ic');
    expect(current).not.toBeNull();
    expect(current!.skills.length).toBe(3);
    expect(current!.dimensions.length).toBe(7); // service_delivery chỉ freelancer
    expect(['provisional', 'insufficient_data', 'assessed']).toContain(current!.status);
  });

  it('nghề không có framework → từ chối rõ ràng (không chấm mù)', async () => {
    const db = createAuthDb();
    await seed(db, []);
    // occ-tech là node industry — không framework, không phải occupation hợp lệ
    const res = await runAssessment(db, USER, 'occ-tech', 'track-ic');
    expect(res.ok).toBe(false);
    if (!res.ok) expect(['no_framework', 'invalid_occupation']).toContain(res.code);
  });

  it('fingerprint khác nhau khi dữ liệu ví đổi (Flow D nền tảng)', () => {
    const base: AssessmentInput = { claims: [{ name: 'React', confirmed: true }], evidence: [], experiences: [], projects: [], occupationSkillNames: [] };
    const changed: AssessmentInput = { ...base, claims: [{ name: 'React', confirmed: true, level: 'advanced' }] };
    expect(walletFingerprint(base, 'occ-swe', 'track-ic')).not.toBe(walletFingerprint(changed, 'occ-swe', 'track-ic'));
    expect(walletFingerprint(base, 'occ-swe', 'track-ic')).toBe(walletFingerprint(base, 'occ-swe', 'track-ic'));
  });
});

describe('assessCompetency — v1 heuristic', () => {
  const empty: AssessmentInput = { claims: [], evidence: [], experiences: [], projects: [], occupationSkillNames: [] };
  it('ví rỗng → mọi dimension insufficient', () => {
    for (const code of ['exp_relevance', 'prof_capability', 'autonomy', 'problem_complexity', 'scope_resp', 'consistency_quality', 'collab_leadership', 'service_delivery']) {
      expect(assessCompetency(code, empty, rules).status).toBe('insufficient');
    }
  });
});
