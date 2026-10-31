-- Migration 0016: Phase 2 Assessment Engine (ADR-138/139).
-- Runs idempotent theo wallet_fingerprint; kết quả tách skill / competency /
-- level; KHÔNG năm kinh nghiệm trong công thức level. Rule set v1 seed thẳng
-- (calibration: initial-heuristic — chỉnh = migration mới, admin UI Phase 7).

CREATE TABLE assessment_rule_sets (
  id TEXT PRIMARY KEY,
  version INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','retired')),
  calculator_version TEXT NOT NULL,
  config_json TEXT NOT NULL,
  published_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(id, version)
);

CREATE TABLE assessment_runs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  occupation_id TEXT NOT NULL REFERENCES occupations(id),
  specialization_id TEXT REFERENCES occupations(id),
  track_id TEXT NOT NULL REFERENCES career_tracks(id),
  rule_set_id TEXT NOT NULL REFERENCES assessment_rule_sets(id),
  wallet_fingerprint TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('assessed','provisional','insufficient_data','needs_review','needs_reassessment')),
  level_code TEXT,
  overall_confidence REAL,
  evidence_coverage REAL,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  evaluated_at TEXT,
  invalidated_at TEXT,
  UNIQUE(user_id, occupation_id, track_id, rule_set_id)
);
CREATE INDEX idx_assessment_runs_current ON assessment_runs(user_id, occupation_id, track_id, invalidated_at, evaluated_at DESC);

CREATE TABLE skill_assessments (
  run_id TEXT NOT NULL REFERENCES assessment_runs(id) ON DELETE CASCADE,
  skill_id TEXT REFERENCES skills(id),
  skill_name TEXT NOT NULL,
  proficiency INTEGER CHECK (proficiency BETWEEN 1 AND 5),
  status TEXT NOT NULL CHECK (status IN ('assessed','provisional','insufficient_evidence')),
  confidence REAL,
  evidence_tier_max TEXT,
  rationale_codes_json TEXT NOT NULL DEFAULT '[]',
  PRIMARY KEY (run_id, skill_name)
);

CREATE TABLE competency_results (
  run_id TEXT NOT NULL REFERENCES assessment_runs(id) ON DELETE CASCADE,
  dimension_id TEXT NOT NULL REFERENCES competency_dimensions(id),
  score REAL,
  status TEXT NOT NULL CHECK (status IN ('scored','insufficient','gated')),
  evidence_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (run_id, dimension_id)
);

CREATE TABLE career_level_result (
  run_id TEXT PRIMARY KEY REFERENCES assessment_runs(id) ON DELETE CASCADE,
  level_code TEXT,
  next_level_gaps_json TEXT NOT NULL DEFAULT '[]',
  decision_trace_json TEXT NOT NULL DEFAULT '{}'
);

-- Rule set v1 cho mọi occupation (gates theo band IC/freelancer — đọc từ config;
-- dimension weight lấy từ competency_dimensions của từng occupation).
INSERT INTO assessment_rule_sets (id, version, status, calculator_version, config_json, published_at) VALUES (
  'rules-career-v1', 1, 'active', 'career-level@1',
  '{"calibration":"initial-heuristic","skillProficiency":{"claimMap":{"beginner":1.5,"intermediate":2.5,"advanced":3.5},"evidenceBonus":{"self_reported":0,"document_extracted":0.5,"supporting":1,"externally_verified":1,"assessed":1.5},"proficiencyCapWithoutEvidence":2,"selfOnlyConfidenceCap":0.4},"competency":{"minEvidenceCount":1,"missingDataScore":null},"levelGates":{"ic":{"entry":{"minDimensions":2,"threshold":1.5,"minCoverage":0.0},"junior":{"minDimensions":3,"threshold":2.0,"minCoverage":0.2},"mid":{"minDimensions":4,"threshold":2.5,"minCoverage":0.3},"senior":{"minDimensions":5,"threshold":3.0,"minCoverage":0.5,"gateDimensions":["prof_capability","autonomy"]},"staff":{"minDimensions":6,"threshold":3.5,"minCoverage":0.6,"gateDimensions":["prof_capability","autonomy","scope_resp"]}},"freelancer":{"emerging":{"minDimensions":2,"threshold":1.5,"minCoverage":0.0},"established":{"minDimensions":4,"threshold":2.5,"minCoverage":0.3},"expert":{"minDimensions":5,"threshold":3.0,"minCoverage":0.5,"gateDimensions":["prof_capability","service_delivery"]}}},"confidence":{"evidenceMixWeight":0.6,"volumeWeight":0.4,"volumeSaturate":6}}',
  datetime('now')
);
