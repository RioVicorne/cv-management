# 03 — Domain Model (Deliverable 3)

## 1. Bounded contexts & bản đồ phụ thuộc

```mermaid
flowchart LR
  subgraph exist["Contexts CÓ SẴN (giữ nguyên)"]
    ID[Identity & Access] --> WAL
    WAL[Career Wallet<br/>wallet_items — dữ liệu gốc]
    DOC[Documents<br/>R2 + versions]
    MAT[Job Matching]
    ING[Job Ingestion]
  end
  subgraph new["Contexts MỚI"]
    TAX[Occupation &<br/>Career Taxonomy]
    EVD[Evidence<br/>Management]
    ASM[Assessment<br/>Engine]
    MKT[Market<br/>Intelligence]
    CMP[Compensation &<br/>Deal Engine]
    ADM[Assessment<br/>Administration]
  end
  WAL -->|snapshot| ASM
  DOC --> EVD
  EVD --> ASM
  TAX --> ASM
  TAX --> MKT
  ASM --> CMP
  MKT --> CMP
  ADM -->|quản lý rules/catalog| TAX & ASM & MKT
  ING -->|job skills → observations|MKT
  MAT -->|đọc thêm tín hiệu level| ASM
  CMP -->|gắn offer| APPC[Applications<br/>job_applications]
```

Quy tắc phụ thuộc một chiều: `Taxonomy ← Assessment ← Compensation`; `Wallet → Assessment` (chỉ đọc); không có context mới nào ghi vào wallet.

## 2. Entities & Value Objects (theo context)

### 2.1 Occupation & Career Taxonomy (Module 2)
- **Entities**: `OccupationNode` (một bảng tự tham chiếu — industry/family/occupation/specialization là `kind` của cùng aggregate, `parent_id` dựng cây — chỉnh sửa rev 2), `Skill` (catalog), `CompetencyFramework`, `CareerTrack`, `CareerLevelBand`.
- **Value objects**: `OccupationRef` (node id occupation/specialization), `SkillRef` (skill_id + proficiency_requirement?), `TaxonomyVersion`, `ExternalMapping` (hệ thống — ESCO/O*NET — + mã ngoài + URI).
- Aggregate root: `OccupationNode` cấp occupation (ch owning specializations + occupation_skills + framework binding). Skill catalog là aggregate độc lập vì dùng chung跨 occupations.

### 2.2 Evidence Management (Module 3)
- **Entities**: `EvidenceLink` (nối wallet_item/doc ↔ skill/competency với role), `VerificationRecord` (một lần xác minh: ai/ai-cái-gì/kết quả/thời điểm).
- **Value objects**: `EvidenceTier` (xem 06 §5 — self_reported → assessed…), `ConfidenceScore` (0–1 + thành phần), `ValidityWindow` (issued/expires), `Provenance` (source type + extracted metadata + model version nếu AI dính).
- Aggregate: `EvidenceLink` (verification records thuộc về link).

### 2.3 Assessment Engine (Module 4)
- **Entities**: `AssessmentRun` (một lần chấm profile×occupation×track×rule_set_version), `RuleSet` + `RuleDocument` (versioned), `SkillAssessment`, `CompetencyResult`, `CareerLevelResult` (level + status + confidence + coverage).
- **Value objects**: `AssessmentStatus` (`assessed | provisional | insufficient_data | needs_review | needs_reassessment`), `EvidenceCoverage` (0–1, % competency có evidence đạt ngưỡng), `StalenessKey` (nhóm dữ liệu ví nào đổi thì run nào stale).
- Không có aggregate lớn: mỗi run là aggregate root chứa kết quả con (cùng transaction).

### 2.4 Market Intelligence (Module 5)
- **Entities**: `MarketSource` (provenance + license + quality), `MarketObservation` (1 điểm dữ liệu thô đã chuẩn hóa đơn vị), `MarketSnapshot` (aggregate theo trục nghề×level×region×period), `FxRate`.
- **Value objects**: `MoneyAmount` (amount + currency + period: hourly/monthly/annual/project), `SalaryBasis` (gross/net/base/bonus/total), `Percentiles` (P25/50/75 + sample_size + method), `MarketReadiness` (`usable | insufficient | stale`).
- Aggregate: `MarketSource` (sở hữu observations); snapshot sinh từ batch, immutable.

### 2.5 Compensation & Deal Engine (Module 6)
- **Entities**: `CompensationScenario` (một kịch bản user tạo — employee hoặc freelance), `DealRecommendation` (output tính cho scenario, gắn snapshot + calculator_version).
- **Value objects**: `PricingMethod` (`cost_based | market_based | value_based`), `NegotiationPlan` (talking points, alternatives, walk-away do user nhập), `OfferComparison`.
- Hai nhánh chia bằng **discriminator `kind`** trong cùng aggregate scenario (không tách DB — xem ADR-142) nhưng **calculator interface riêng**.

### 2.6 Assessment Administration (Module 7)
- Không entity nghiệp vụ riêng — là **quyền** (admin role có sẵn `cvm_admin`) + bảng `rule_audit` (ai đổi rule nào, khi nào, diff gì) + trạng thái publish/draft cho rule sets và taxonomy.

## 3. Domain Events (phát sinh nội bộ, không cần message broker)

| Event | Publisher | Subscribers | Hành động |
|---|---|---|---|
| `WalletItemsChanged{userId, kinds[]}` | wallet.ts (sau CRUD hiện có) | Assessment | Đánh dấu runs stale theo StalenessKey mapping kinds→dimensions |
| `OccupationContextChanged` | careers module | Assessment | Invalidate runs của occupation cũ/mới |
| `AssessmentCompleted` | Assessment | Matching (lazy) | Lần match kế tiếp đọc thêm level; Compensation scenario đọc theo demand |
| `JobsIngested` | ingest worker (đã có) | Market | Bạch hóa: cron jobs → market observations từ budget fields |
| `MarketSnapshotBuilt` | market cron | — | Notifications sau này (để sau, có flag) |
| `ScenarioCreated/Updated` | Compensation | Assessment | Đọc run hiện hành; nếu stale → trả kèm `needs_reassessment` thay vì tự chấm |

Event = gọi hàm trong cùng request/cron (modular monolith), **không** pub/sub hạ tầng. Chỗ nào cần trễ (rebuild snapshot) thì cron dọn theo `stale` flag — đúng ADR-134.
