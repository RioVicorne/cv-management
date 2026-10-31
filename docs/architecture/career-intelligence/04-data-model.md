# 04 — Data Model & ERD (Deliverable 5)

> Thiết kế cho **D1 (SQLite)**: PK TEXT uuid; FK bật ở tầng migration; index đặt theo truy vấn liệt kê ở từng bảng; JSON chỉ dùng cho cấu hình linh hoạt có zod validate (rule documents, scenario input/output) — **không** dùng JSON cho quan hệ cần truy vấn. Mọi bảng mới là migration append-only **0013+**; bảng hiện có chỉ ADD COLUMN cuối dòng.

## 1. ERD tổng thể (bảng mới + điểm chạm bảng cũ)

```mermaid
erDiagram
  users ||--o{ wallet_items : "giữ nguyên"
  users ||--o{ user_occupation_contexts : "ngữ cảnh nghề"
  users ||--o{ assessment_runs : ""
  users ||--o{ compensation_scenarios : ""
  occupations ||--o{ occupations : "parent_id (industry→family→occupation→specialization)"
  occupations ||--o{ occupation_skills : ""
  skills ||--o{ occupation_skills : ""
  occupations ||--o{ competency_frameworks : "1 bản active"
  competency_frameworks ||--|{ competency_dimensions : ""
  career_tracks ||--o{ career_level_bands : "mỗi track 1 thang"
  user_occupation_contexts }o--|| occupations : "node occupation/specialization"
  user_occupation_contexts }o--o| career_tracks : ""
  wallet_items ||--o{ evidence_links : "item ↔ evidence"
  documents ||--o{ evidence_links : "evidence là document"
  evidence_links ||--o{ verification_records : ""
  assessment_rule_sets ||--o{ assessment_runs : "run khóa rule version"
  assessment_runs ||--|{ skill_assessments : ""
  assessment_runs ||--|{ competency_results : ""
  assessment_runs ||--|| career_level_result : "1-1"
  market_sources ||--o{ market_observations : ""
  market_observations ||--o{ market_snapshot_members : "n-n qua bảng"
  market_snapshots ||--o{ market_snapshot_members : ""
  compensation_scenarios }o--|| occupations : "occupation đích"
  compensation_scenarios }o--o| market_snapshots : "snapshot dùng lúc tính"
  compensation_scenarios ||--o{ deal_recommendations : ""
  jobs ||--o{ market_observations : "budget → observation"
  matches }|--|| assessment_runs : "đọc thêm (soft, không FK)"
```

## 2. Nhóm Taxonomy (Module 2) — MỘT bảng tự tham chiếu

> **Chỉnh sửa rev 2 (theo review):** gộp `industries`/`job_families`/`occupations`/`specializations` thành **một bảng `occupations` tự tham chiếu qua `parent_id` + `kind`** — 1 người duy trì + import admin: ít migration, import ESCO một query đệ quy, thêm tầng sâu không sửa schema. UI giai đoạn đầu chỉ hiện node `occupation` + `specialization`.

```sql
occupations(id PK, parent_id FK→occupations NULL,   -- cây: industry → family → occupation → specialization
  kind CHECK(industry|family|occupation|specialization),
  code TEXT UNIQUE,                                  -- 'software-engineering', 'design.brand-identity'…
  name, name_vi, aliases_json, description,
  default_track_id FK→career_tracks NULL,            -- chỉ dùng ở node occupation
  external_mappings_json,                            -- [{system:'esco', uri, code}] — attribution ở market_sources-style metadata
  status CHECK(draft|active|deprecated), version INT, created_at, updated_at)
  -- index cây: (parent_id, status); search: (kind, status) + FTS-lite LIKE name/aliases

skills(id PK, slug UNIQUE, name, category, aliases_json, description,
       status, created_at, updated_at)  -- khởi nguồn: từ điển ADR-051 (~150) + seed theo ESCO skill
occupation_skills(occupation_id FK→occupations, skill_id FK, importance CHECK(core|common|optional),
                  typical_level CHECK(1|2|3|4|5) NULL, specialization_id FK→occupations NULL,
                  PRIMARY KEY(occupation_id, skill_id))
competency_frameworks(id PK, occupation_id FK→occupations, version INT, status CHECK(draft|active|retired),
                      published_at, name, PRIMARY KEY(id, version))
competency_dimensions(id PK, framework_id FK, code,  -- exp_relevance|prof_capability|autonomy|complexity|scope|consistency|collab_leadership|service_delivery
                      name, weight REAL,             -- trọng số per occupation (tổng = 1) — ADMIN quản lý, có version
                      rubric_json,                    -- mô tả observable behavior theo mức 1-5, KHÔNG nằm trong client bundle
                      min_evidence_tier CHECK,        -- ngưỡng evidence tối thiểu để dimension này được tính
                      PRIMARY KEY(id, framework_id))
career_tracks(id PK, code UNIQUE  -- ic | management | specialist | freelancer
              , name, name_vi)
career_level_bands(id PK, track_id FK, level_code  -- per-track: entry..principal, freelancer: emerging..expert
                   , ordinal INT, name, name_vi, PRIMARY KEY(track_id, level_code))
```

Điểm D1: `rubric_json`, `aliases_json`, `external_mappings_json` là cấu hình linh hoạt (zod validate) — hợp lệ theo nguyên tắc "JSON có lý do cụ thể". Query chính: đệ quy theo `parent_id` (SQLite `WITH RECURSIVE`, D1 hỗ trợ) cho tree UI; search `WHERE status='active' AND kind='occupation' AND (name LIKE ? OR aliases LIKE ?)`.

## 3. Nhóm Evidence (Module 3)

```sql
evidence_links(id PK,
  user_id FK→users,                       -- denormalize cho isolation query nhanh
  wallet_item_id FK→wallet_items NULL,    -- mục ví được hỗ trợ (skill/cert/project/experience)
  document_id FK→documents NULL,          -- giấy tờ làm evidence (bắt buộc khi tier ≥ document_extracted)
  skill_id FK→skills NULL,                -- gắn skill catalog khi là evidence cho kỹ năng
  competency_code TEXT NULL,              -- gắn dimension (autonomy, service_delivery…)
  tier CHECK(self_reported|document_extracted|supporting|externally_verified|assessed|rejected),
  relevance REAL, recency_window TEXT,    -- metadata đánh giá tự động
  status CHECK(active|expired|withdrawn),
  created_by CHECK(user|system|llm_assist),
  ai_provenance_json,                     -- model, prompt_version khi AI đề xuất link này
  created_at, updated_at,
  CHECK(wallet_item_id IS NOT NULL))      -- link luôn bảo về một mục ví
verification_records(id PK, evidence_link_id FK, method CHECK(manual_review|api_check|assessment|admin),
  outcome CHECK(passed|failed|inconclusive), actor TEXT,  -- 'user:…' | 'admin' | 'system:rule…'
  note, created_at)
```

Bất biến: chuyển tier ≥ `supporting` **chỉ** qua verification_records do actor system/admin tạo; user/API thông thường chỉ được tạo `self_reported`/`document_extracted` (thiết kế 09 §3).

## 4. Nhóm Assessment (Module 4)

```sql
assessment_rule_sets(id PK, version INT, status CHECK(draft|active|retired),
  calculator_version TEXT,        -- tag code của bộ calculator (vd 'career-level@1')
  config_json,                    -- ngưỡng tối thiểu, gates, confidence params — nội bộ
  published_at, created_at, PRIMARY KEY(id, version))
assessment_runs(id PK, user_id FK, occupation_id FK→occupations (kind=occupation), specialization_id FK→occupations NULL (kind=specialization), track_id FK,
  rule_set_id FK, wallet_fingerprint TEXT,   -- hash snapshot ví lúc chạy → phát hiện stale chính xác
  status CHECK(assessed|provisional|insufficient_data|needs_review|needs_reassessment),
  level_code TEXT NULL, overall_confidence REAL, evidence_coverage REAL,
  started_at, evaluated_at, invalidated_at NULL,
  UNIQUE(user_id, occupation_id, track_id, rule_set_id))
skill_assessments(id PK, run_id FK→assessment_runs, skill_id FK, skill_name TEXT,
  proficiency CHECK(1|2|3|4|5) NULL, status CHECK(assessed|provisional|insufficient_evidence),
  confidence REAL, evidence_tier_max CHECK, rationale_codes_json,  -- mã lý do nội bộ (admin xem)
  PRIMARY KEY(run_id, skill_id))
competency_results(id PK, run_id FK, dimension_id FK→competency_dimensions,
  score REAL NULL, status CHECK(scored|insufficient|gated), evidence_count INT,
  PRIMARY KEY(run_id, dimension_id))
career_level_result(run_id PK FK→assessment_runs, level_code, next_level_gaps_json,
  decision_trace_json)      -- audit nội bộ: đóng góp từng dimension — ADMIN only
```

Staleness: không cần bảng riêng — `wallet_fingerprint` + event `WalletItemsChanged` set `invalidated_at`; query hiện hành = run mới nhất `invalidated_at IS NULL` (index `(user_id, occupation_id, track_id, evaluated_at DESC)`).

## 5. Nhóm Market (Module 5)

```sql
market_sources(id PK, source_type CHECK(public_api|partner|user_contributed|system_estimate),
  provider, license, usage_rights, collection_method, quality REAL,  -- 0-1 do admin chấm
  country_scope_json, update_policy, created_at)
market_observations(id PK, source_id FK, observed_at,
  occupation_id FK→occupations NULL,   -- node occupation; bucket thô hơn trỏ node family/industry (cùng bảng)
  title_raw TEXT,                        -- giữ nguyên nhãn gốc (vd "Senior FE") để audit
  inferred_level_code TEXT NULL,         -- suy từ title_raw qua rules — ghi rõ là INFERRED
  work_arrangement CHECK(employee|freelance|contract), basis CHECK(gross|net|unknown),
  amount_min REAL, amount_max REAL, currency TEXT(3),
  period CHECK(hourly|daily|weekly|monthly|annual|project), region TEXT, country TEXT(2),
  raw_json,                              -- payload gốc + provenance chi tiết
  job_id FK→jobs NULL,                   -- nguồn là job posting
  UNIQUE(source_id, raw_ref) )           -- raw_ref = hash nội dung → idempotent ingest
market_snapshots(id PK, occupation_id FK, level_code NULL, track_id NULL, region NULL, country,
  period_from, period_to, currency,
  p25 REAL, p50 REAL, p75 REAL, sample_size INT, method_version TEXT,
  readiness CHECK(usable|insufficient|stale), built_at,
  UNIQUE(occupation_id, level_code, country, region, period_from, period_to))
market_snapshot_members(snapshot_id FK, observation_id FK, weight REAL, PRIMARY KEY(snapshot_id, observation_id))
fx_rates(id PK, base TEXT(3), quote TEXT(3), rate REAL, rate_date, source TEXT, PRIMARY KEY(base, quote, rate_date, source))
```

Snapshot **immutable**; rebuild = snapshot mới. Gate `readiness` theo `min_sample_size` trong rule config (không hardcode — mục 15).

## 6. Nhóm Compensation (Module 6) + thay đổi bảng hiện có

```sql
compensation_scenarios(id PK, user_id FK, kind CHECK(employee|freelance),
  occupation_id FK, track_id NULL, status CHECK(draft|computed|archived),
  input_json,          -- zod: employee = jd/job context/location/currency/gross-net/target/min/offer…;
                        --   freelance = scope/deliverables/hours/revisions/usage rights/costs/margin…
  created_at, updated_at)
deal_recommendations(id PK, scenario_id FK, calculator_version TEXT,
  run_id FK→assessment_runs NULL,      -- level dùng lúc tính (nullable: cho phép tính thiếu assessment)
  snapshot_id FK→market_snapshots NULL,
  output_json,                         -- range/target/opening ask/confidence/assumptions/negotiation…
  created_at, UNIQUE(scenario_id, calculator_version))
```

**Thay đổi bảng hiện có (chỉ ADD COLUMN / mở schema zod, mặc định an toàn):**
- `wallet_items.skill` schema: thêm `self_claimed_level` (đổi tên ngữ nghĩa từ `level`, giữ key cũ đọc được), `verification_note` — qua zod, không migration.
- `wallet_items.experience`: `scope`, `team_size`, `impact` (optional strings/number) — zod optional.
- `wallet_items.project`: `role`, `outcome` — zod optional.
- `wallet_items.basic_info`: `country_code` ISO — zod optional.
- `matches`: thêm `details_json` TEXT DEFAULT '{}' (level_compat, skill_level_gaps) — migration ADD COLUMN.
- `user_occupation_contexts(id PK, user_id FK, occupation_id FK→occupations (node kind=occupation), specialization_id FK→occupations NULL (kind=specialization), track_id FK, intent CHECK(active_job_hunt|passive|freelance_active|exploring), is_primary INT, sort_order, created_at, UNIQUE(user_id, occupation_id, track_id))`.

## 7. Đáp ứng yêu cầu §19 master task

- PK/FK: TEXT uuid + FK ràng buộc; isolation: mọi bảng có `user_id` và query luôn kèm (pattern wallet.ts hiện tại).
- Uniqueness: liệt kê trong từng DDL (UNIQUE + partial index nơi cần).
- Versioning: rule_sets (id,version); frameworks (id,version); snapshots immutable; runs khóa rule_set_id → lịch sử không biến mất khi rules đổi.
- Transaction boundaries: assessment run = 1 `db.batch()` (run + results, atomic — cùng pattern upsertJobs); snapshot build = batch riêng theo source chunk.
- Migration compatibility: chỉ append + ADD COLUMN; không rename/drop; test migrateUpTo hiện có của wallet.test chứng minh pattern.
- Lạm dụng JSON? Chỉ 4 chỗ có zod + lý do (rubric nội bộ admin, config rules, scenario io, raw provenance). Quan hệ cần truy vấn đều là cột/bảng liên kết.
