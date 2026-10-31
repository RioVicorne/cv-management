# 05 — Sequence Diagrams, Flow A–F (Deliverable 6)

> Quy ước: Actor → UI(Astro/island) → API route → service module (`src/lib/*`) → D1. LLM chỉ xuất hiện ở các bước được đánh dấu. Mọi route POST/PATCH qua `assertSameOrigin` + error envelope ADR-037 (không vẽ lại mỗi flow).

## Flow A — Tạo hồ sơ & xác định nghề nghiệp

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant W as /wallet (UI)
  participant CA as careers (service)
  participant AS as assessment
  participant DB as D1

  U->>W: Sửa ví (wallet items — flow hiện có, không đổi)
  W->>DB: POST /api/wallet/items (giữ nguyên)
  U->>W: "Tôi là Graphic Designer (Brand Identity), track IC"
  W->>CA: POST /api/career/contexts
  CA->>CA: LLM ASSIST: normalize tên nghề → occupation_id đề xuất
  Note over CA: LLM chỉ ĐỀ XUẤT; user chọn/phê duyệt từ danh mục
  CA->>DB: INSERT user_occupation_contexts
  CA->>AS: emit OccupationContextChanged
  AS->>DB: UPDATE assessment_runs SET invalidated_at (occupation liên quan)
  CA-->>W: context + checklist "dữ liệu cần cho đánh giá"
  W->>DB: GET framework → hiện nhóm năng lực cần evidence
```

## Flow B — Đánh giá Skill Level

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant W as UI (ví / chi tiết kỹ năng)
  participant API as POST /api/assessments/runs
  participant EV as evidence
  participant EN as assessment engine
  participant DB as D1

  U->>W: Bấm "Đánh giá trình độ" (hoặc hệ thống lazy khi đọc run stale)
  W->>API: {occupationId, trackId}
  API->>DB: BEGIN — đọc wallet_items + evidence_links (1 lần, snapshot)
  API->>EV: gom evidence theo skill: tier/relevance/recency
  EV->>EV: EvidenceConfidenceCalculator (rule, không LLM)
  API->>EN: SkillAssessmentCalculator(skills, evidence, rule_set active)
  loop từng skill trong occupation_skills ∪ wallet skills
    EN->>EN: rubric matching theo loại kỹ năng (per category)
    EN-->>API: {proficiency|insufficient_evidence, confidence, rationale_codes}
  end
  API->>DB: batch INSERT assessment_runs + skill_assessments (+CompetencyResults rỗng)
  API-->>W: status + skill levels + confidence + coverage (DTO — không trả rubric)
```

## Flow C — Đánh giá Career Level

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant API as POST /api/assessments/:runId/career-level (hoặc cùng run ở Flow B)
  participant EN as Assessment Engine
  participant DB as D1

  API->>DB: load run (skills đã chấm) + competency_framework active của occupation
  loop 7 dimension A-G (+service_delivery nếu track freelancer)
    EN->>EN: CompetencyCalculator — score từ dữ liệu có cấu trúc +
             evidence đạt min_evidence_tier; thiếu → status=insufficient (không gán điểm ảo)
  end
  EN->>EN: CareerLevelCalculator: check minimum gates per band
  Note over EN: Gates (ví dụ minh họa — cấu hình trong rule_set, không hardcode):<br/>level cao yêu cầu ≥N dimension đạt ngưỡng + autonomy ≥ X + coverage ≥ Y.<br/>Số năm KHÔNG phải gate — chỉ ảnh hưởng confidence.
  alt Đủ điều kiện
    EN->>DB: career_level_result (level, confidence, coverage, decision_trace — trace nội bộ)
  else Thiếu dữ liệu
    EN->>DB: status = insufficient_data / provisional + checklist thiếu gì
  end
  EN-->>U: Level + Confidence label + Evidence coverage + "bổ sung gì để chắc hơn"
```

## Flow D — Cập nhật sau khi hồ sơ thay đổi (selective reassessment)

```mermaid
sequenceDiagram
  autonumber
  participant W as wallet.ts (CRUD hiện có — chỉ thêm hook)
  participant AS as assessment
  participant DB as D1

  W->>DB: UPDATE/INSERT/DELETE wallet item (giữ nguyên)
  W->>AS: WalletItemsChanged{userId, kinds[]}
  AS->>DB: fingerprint mismatch? → đánh dấu runs stale THEO NHÓM:
  Note over AS: mapping kinds→dimensions: skill→prof_capability/…;<br/>experience→exp_relevance/autonomy/scope; project→complexity/impact…<br/>Chỉ invalidate dimension bị ảnh hưởng; run khác occupation không đụng.
  U->>UI: Lần sau đọc assessment (ví/matching/scenario)
  UI->>AS: GET hiện hành
  alt run stale
    AS->>AS: rerun NHỮNG calculator phụ thuộc (idempotent: fingerprint khóa)
    AS->>DB: run mới (cũ giữ nguyên — lịch sử)
  else còn hiệu lực
    AS-->>UI: trả cache
  end
```

## Flow E — Employee Salary Negotiation

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant UI as /dashboard → "Kịch bản lương"
  participant API as POST /api/compensation/employee/scenarios
  participant EN as Compensation Engine
  participant MK as market
  participant AS as assessment
  participant LLM as (bulk tier — chỉ normalize JD)
  participant DB as D1

  U->>UI: Chọn job đã match HOẶC dán JD + location + currency + gross/net + target/min/offer
  UI->>API: input (zod)
  API->>LLM: parse JD → occupation_id + level hint + skills yêu cầu (validate fabrication)
  API->>AS: đọc assessment_run hiện hành của occupation đó
  Note over API: run stale → kèm needs_reassessment, vẫn tính được ở mức provisional
  API->>MK: BenchmarkCalculator: tra snapshot (occupation×level×country×region×period)
  alt readiness != usable
    MK-->>API: insufficient_market_data → response đánh dấu rõ, KHÔNG sinh range giả
  end
  API->>EN: EmployeeCompensationCalculator(assessment, snapshot, input, rule_set)
  EN->>EN: chuẩn hóa basis/period/currency (fx_rates theo rate_date) → range → target/opening ask
  opt user nhập current offer
    EN->>EN: OfferComparison vs range
  end
  EN->>DB: compensation_scenarios + deal_recommendations (output + assumptions)
  EN-->>UI: range + confidence + assumptions + negotiation plan (DTO 08 §4)
```

## Flow F — Freelancer Pricing

```mermaid
sequenceDiagram
  autonumber
  actor U as User (freelance context)
  participant UI as "Báo giá dự án"
  participant API as POST /api/compensation/freelance/scenarios
  participant EN as Compensation Engine
  participant AS as assessment
  participant MK as market

  U->>UI: service + scope + deliverables + hours + revisions + usage rights + costs + margin + currency
  UI->>API: input (zod)
  API->>AS: đọc skill assessments (chuyên môn) + service_delivery maturity (dimension riêng)
  API->>MK: tra snapshot freelance (occupation×level×country; hoặc marked insufficient)
  API->>EN: FreelancePricingCalculator
  rect rgb(235,235,235)
    Note over EN: Ba lớp ĐỘC LẬP, trả từng phần:<br/>A. Cost-based (deterministic): hours × target-rate + costs + fee + risk buffer + margin<br/>B. Market-based: chi khi snapshot usable —.range so sánh<br/>C. Value-based: modifier checklist (impact/scarcity/criticality) — CHỈ áp khi có evidence tương ứng
  end
  EN->>EN: hợp nhất thành price range + quotation + payment milestones + scope risk
  En-->>UI: 3-gói Basic/Standard/Premium CHỈ khi service fit packaging (rule per occupation)
  EN->>DB: scenario + recommendation (calculator_version)
  UI->>UI: user chỉnh scenario → rerun (idempotent theo version)
```

## Ghi chú chạy nền (không vẽ diagram)

- **Snapshot build (cron)**: cron ingest hiện có mở rộng hoặc cron riêng theo env — đọc observations mới → build snapshot immutable → đánh dấu cũ `stale`. Retry: job idempotent theo UNIQUE keys; fail ghi `sync_runs`-style log (tái dùng pattern).
- **User-contributed observation**: form riêng + consent + tier `user_contributed`, quality thấp — chỉ vào snapshot khi ≥ min_sample và qua kiểm tra outlier (IQR rule trong rule_set, versioned).
