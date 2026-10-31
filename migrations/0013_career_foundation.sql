-- Migration 0013: Career Intelligence — Domain Foundation (ADR-134→136, Phase 1).
-- Taxonomy MỘT bảng tự tham chiếu (ADR-135 rev 2): occupations.parent_id + kind
-- (industry|family|occupation|specialization). Skill catalog (ADR-136) khởi nguồn
-- từ từ điển ADR-051. Evidence layer (ADR-137) tái dùng documents + wallet_items.
-- User contexts (ADR-134): một user nhiều ngữ cảnh nghề — không có user_type.

CREATE TABLE occupations (
  id TEXT PRIMARY KEY,
  parent_id TEXT REFERENCES occupations(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('industry','family','occupation','specialization')),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  name_vi TEXT,
  aliases_json TEXT NOT NULL DEFAULT '[]',
  description TEXT,
  default_track_id TEXT,
  external_mappings_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('draft','active','deprecated')),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_occupations_parent ON occupations(parent_id, status);
CREATE INDEX idx_occupations_kind ON occupations(kind, status);

-- Catalog kỹ năng chuẩn hóa (ADR-136) — job ingest và ví cùng map về đây.
CREATE TABLE skills (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT,
  aliases_json TEXT NOT NULL DEFAULT '[]',
  description TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('draft','active','deprecated')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_skills_status ON skills(status);

CREATE TABLE occupation_skills (
  occupation_id TEXT NOT NULL REFERENCES occupations(id) ON DELETE CASCADE,
  skill_id TEXT NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
  importance TEXT NOT NULL DEFAULT 'common' CHECK (importance IN ('core','common','optional')),
  typical_level INTEGER CHECK (typical_level BETWEEN 1 AND 5),
  specialization_id TEXT REFERENCES occupations(id) ON DELETE CASCADE,
  PRIMARY KEY (occupation_id, skill_id)
);
CREATE INDEX idx_occupation_skills_skill ON occupation_skills(skill_id);

-- Competency framework theo occupation, có version (ADR-138).
CREATE TABLE competency_frameworks (
  id TEXT PRIMARY KEY,
  occupation_id TEXT NOT NULL REFERENCES occupations(id) ON DELETE CASCADE,
  version INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','retired')),
  name TEXT NOT NULL,
  published_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(occupation_id, version)
);

CREATE TABLE competency_dimensions (
  id TEXT PRIMARY KEY,
  framework_id TEXT NOT NULL REFERENCES competency_frameworks(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  weight REAL NOT NULL DEFAULT 0,
  track_scope_json TEXT NOT NULL DEFAULT '["ic","management","specialist","freelancer"]',
  rubric_json TEXT NOT NULL DEFAULT '{}',
  min_evidence_tier TEXT NOT NULL DEFAULT 'self_reported',
  UNIQUE(framework_id, code)
);

CREATE TABLE career_tracks (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  name_vi TEXT NOT NULL
);

CREATE TABLE career_level_bands (
  id TEXT PRIMARY KEY,
  track_id TEXT NOT NULL REFERENCES career_tracks(id) ON DELETE CASCADE,
  level_code TEXT NOT NULL,
  ordinal INTEGER NOT NULL,
  name TEXT NOT NULL,
  name_vi TEXT NOT NULL,
  UNIQUE(track_id, level_code)
);

-- Ngữ cảnh nghề nghiệp của user (ADR-134): N occupation context / user,
-- dùng chung wallet — đúng yêu cầu "không 2 hồ sơ độc lập".
CREATE TABLE user_occupation_contexts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  occupation_id TEXT NOT NULL REFERENCES occupations(id),
  specialization_id TEXT REFERENCES occupations(id),
  track_id TEXT NOT NULL REFERENCES career_tracks(id),
  intent TEXT NOT NULL DEFAULT 'active_job_hunt' CHECK (intent IN ('active_job_hunt','passive','freelance_active','exploring')),
  is_primary INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(user_id, occupation_id, track_id)
);
CREATE INDEX idx_uoc_user ON user_occupation_contexts(user_id, sort_order);

-- Evidence (ADR-137): link bảo về một wallet_item, tùy chọn gắn document;
-- tier > document_extracted CHỈ do verification_records (actor system/admin).
CREATE TABLE evidence_links (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  wallet_item_id TEXT NOT NULL REFERENCES wallet_items(id) ON DELETE CASCADE,
  document_id TEXT REFERENCES documents(id) ON DELETE SET NULL,
  skill_id TEXT REFERENCES skills(id) ON DELETE SET NULL,
  competency_code TEXT,
  tier TEXT NOT NULL CHECK (tier IN ('self_reported','document_extracted','supporting','externally_verified','assessed','rejected')),
  relevance REAL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','expired','withdrawn')),
  created_by TEXT NOT NULL DEFAULT 'user' CHECK (created_by IN ('user','system','llm_assist')),
  ai_provenance_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_evidence_user ON evidence_links(user_id);
CREATE INDEX idx_evidence_item ON evidence_links(wallet_item_id);
CREATE INDEX idx_evidence_skill ON evidence_links(skill_id);

CREATE TABLE verification_records (
  id TEXT PRIMARY KEY,
  evidence_link_id TEXT NOT NULL REFERENCES evidence_links(id) ON DELETE CASCADE,
  method TEXT NOT NULL CHECK (method IN ('manual_review','api_check','assessment','admin')),
  outcome TEXT NOT NULL CHECK (outcome IN ('passed','failed','inconclusive')),
  actor TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_verification_link ON verification_records(evidence_link_id);
