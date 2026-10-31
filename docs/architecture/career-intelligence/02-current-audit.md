# 02 — Current Architecture Audit (Deliverable 2)

> Khảo sát trên main @ `6f6a787` (2026-10-31). Mọi khẳng định dưới đây kiểm chứng trực tiếp từ migrations + service layer, không lấy từ tài liệu cũ.

## 1. Xác minh stack & cấu trúc

| Khẳng định | Thực tế kiểm chứng |
|---|---|
| Astro 5 SSR + @astrojs/cloudflare | ✓ `package.json`, bindings qua `locals.runtime.env` + `getEnv()` |
| D1 là DB duy nhất, không có `src/lib/db.ts` | ✓ service modules tự prepare statements (wallet.ts, matches.ts, documents.ts…) |
| 26 bảng, migrations 0001→0012 | ✓ liệt kê §2 |
| REST API theo ADR-037 (error envelope + assertSameOrigin) | ✓ `src/lib/api.ts` |
| Auth hand-rolled: sessions SHA-256, PBKDF2, passkey v14, OAuth Google/GitHub, MCP OAuth 2.1 | ✓ `src/lib/auth/*`, migrations 0004/0008/0011 |
| LLM 2 tier + fabrication checks | ✓ `src/lib/llm/*` (bulk rotation, premium tailoring, `fabrication.ts` validate hooks, prompt fencing ADR-048) |
| Feature flags env-level | ✓ `src/lib/flags.ts` (ADR-053) |
| Không có queue/background job ngoài cron ingest | ✓ chỉ `wrangler.ingest.jsonc` (cron 6h) |

## 2. Tồn kho dữ liệu nghề nghiệp hiện có (bảng → trường liên quan)

### 2.1 `wallet_items` (ADR-041/056) — trái tim dữ liệu nghề nghiệp
7 kind: `basic_info | experience | education | certification | skill | language | project`.
Đáng chú ý nhất là **skill đã có cấu trúc hơn schema CV gốc**:

```ts
walletSkillSchema = { name,                    // text tự do — CHƯA chuẩn hóa
  level?: 'beginner'|'intermediate'|'advanced', // tự khai 3 cấp
  years?: number, evidenceRefs?: [{documentId, documentVersionId?}] (≤5),
  source: 'extracted'|'user_confirmed', confirmedAt? }
```

`experience`: company/title/start/end/current/**description + highlights (text)**.
`project`: name/description/url/**tech[]** — không có role/outcome. `basic_info`: headline, summary, location… (location là text tự do).

### 2.2 `documents` + `document_versions` + `audit_logs` (ADR-056)
Giấy tờ có **phiên bản file (R2, sha256, extracted_text), soft-delete, audit trail upload/view/download/delete**, type: cv/degree/certificate/portfolio/project/reference/other. `evidenceRefs` từ skill trỏ sang documents. → Đây là nền Evidence Management tốt nhất có sẵn.

### 2.3 `profiles` (active profile)
`structured_json` = bản chiếu write-through từ ví (`rebuildActiveProfile`) — matching/roadmap/tailor đọc đây. `UNIQUE` không có; mỗi user 1 active (`users.active_profile_id`).

### 2.4 `jobs` + `matches` + `roadmaps` + `tailored_cvs`
- `jobs`: source/external_id UNIQUE, budget_min/max+currency (RemoteOK/Remotive/Freelancer), skills_json **đã enrich bằng từ điển ~150 kỹ năng** (ADR-051), description markdown-lite (ADR-052).
- `matches`: `UNIQUE(profile_id, job_id)`, score 0–100 **LLM chấm**, matched/missing skills, reasons, llm_provider; TTL reuse 7 ngày (`matching/constants.ts`).
- `roadmaps` / `tailored_cvs`: JSON plan / content theo match.

### 2.5 Module ứng tuyển (0010–0012): `board_columns`, `job_applications`, `application_events`, `application_steps` — dùng cho deal-flow sau này (offer comparison có chỗ gắn).

## 3. Trả lời 10 câu hỏi bắt buộc (mục 7 master task)

| # | Câu hỏi | Trả lời ngắn | Hệ quả thiết kế |
|---|---|---|---|
| 1 | Ví có đủ dữ liệu đánh giá năng lực? | **Một phần.** Đủ hạt nhân (skill+level+years+evidenceRefs, experiences, projects, certs, docs). Thiếu: ngữ cảnh nghề nghiệp, phạm vi trách nhiệm có cấu trúc, kết quả đo được, vai trò trong project | Bổ sung trường cấu trúc TÙY CHỌN vào wallet items (04 §6) — không bắt buộc điền mới |
| 2 | Trường nào còn thiếu? | `occupation_refs` (ngữ cảnh nghề); experience: `scope`, `team_size`, `impact`; project: `role`, `outcome`; skill: `verification_status`; basic: `country/market` | Migration ADD COLUMN / mở schema zod với default giữ tương thích cũ |
| 3 | Phân biệt khai báo vs xác minh? | **Có ở mức tối thiểu**: `skill.source` (extracted/user_confirmed) + documents có sha256/audit. **Không có** tier xác minh ngoài user (external verified, assessed), không có trạng thái hết hiệu lực | Evidence layer mới (ADR-137) mở rộng — giữ 2 giá trị cũ nguyên nghĩa |
| 4 | Xác định được Occupation của user? | **Không.** Chỉ có headline text; jobs có tags từ điển nhưng không quy về nghề chuẩn | Cần Occupation Catalog (Module 2) + occupational contexts gắn vào user |
| 5 | Skill chuẩn hóa hay text tự do? | **Text tự do** trong ví; jobs thì đã qua từ điển ADR-051 (~150 mục) | Từ điển ADR-051 nâng cấp thành Skill Catalog dùng chung 2 chiều (job + wallet) — tài sản tái sử dụng lớn nhất |
| 6 | Experience ghi nhận trách nhiệm/phạm vi? | Chỉ qua description/highlights **text** | Thêm trường cấu trúc optional; assessment đọc được cả 2 loại (structured ưu tiên, text làm tín hiệu phụ) |
| 7 | Project đủ xác định vai trò + kết quả? | **Không** (name/desc/url/tech) | Thêm `role`, `outcome` optional |
| 8 | Đánh giá đa nghề trong 1 tài khoản? | **Không** — ví là bundle phẳng cho 1 active profile | Occupational contexts: N mục `user_occupation_contexts` (occupation, track, intent) — wallet dùng chung (đúng yêu cầu mục 2C) |
| 9 | Matching tái dùng Career Level thế nào? | Matches hiện là LLM chấm fit 0–100. Tái dùng được: prefilter SQL (giữ), prompt thêm `career_level` + `skill_levels` của profile theo occupation của JD → LLM chấm level-compat + skill-gap theo mức (vd JD cần Advanced mà user Intermediate). Không đổi schema matches ở Phase 1 | Mở rộng match_details JSON (04 §7) |
| 10 | Dữ liệu thị trường lương/giá hiện có? | **Chỉ budget_min/max của jobs** (freelancer/remote boards, đa số USD, không có employee salary VN). Không có provenance ngoài source name | Market module thu observations từ: (a) jobs budgets — đã có legal (public API), (b) nguồn đối tác/API công khai, (c) user-contributed có consent. Chưa đủ → `insufficient_market_data` |

## 4. Phân loại: GIỮ / CHUẨN HÓA / BỔ SUNG / KHÔNG ĐỤNG

**GIỮ NGUYÊN (tài sản tái sử dụng)**
- Wallet model + write-through projection (ADR-041) — assessment chỉ đọc.
- Documents + versions + audit_logs (ADR-056) — nền tảng Evidence.
- Skill dictionary ADR-051 — hạt nhân Skill Catalog.
- Matching pipeline (prefilter → LLM → matches với TTL/fabrication checks) — chỉ giàn thêm tín hiệu.
- Auth/permission stack (session, cvm_admin, MCP scopes) — mở rộng permission matrix trên nền này.
- Feature flags (ADR-053) — cơ chế rollout từng phase.

**CHUẨN HÓA**
- `skill.level` 3 cấp tự khai → tách khỏi kết quả đánh giá: giữ làm `self_claimed_level` (đầu vào), proficiency đánh giá nằm ở `skill_assessments` riêng (5 cấp Foundational→Expert + status).
- `skill.source` → nâng thành evidence tier đầy đủ nhưng **không đổi nghĩa 2 giá trị cũ**.
- `basic_info.location` text → tách thêm `country_code` chuẩn ISO (không sửa dữ liệu cũ; parse khi user cập nhật).

**BỔ SUNG (mới hoàn toàn — file 04 chi tiết)**
- Taxonomy: **1 bảng `occupations` tự tham chiếu** (industry/family/occupation/specialization = `kind` + `parent_id` — rev 2), `skills`, `occupation_skills`, `competency_frameworks` + `competency_dimensions`, `career_tracks` + `career_level_bands`.
- Evidence: `evidence_links`, `verification_records`.
- Assessment: `assessment_rule_sets`, `assessment_runs`, `skill_assessments`, `competency_results`.
- Market: `market_sources`, `market_observations`, `market_snapshots`, `fx_rates`.
- Compensation: `compensation_scenarios`.
- User context: `user_occupation_contexts`.

**KHÔNG THAY ĐỔI**
- Bảng auth/sessions/passkey/MCP/applications; pipeline tailored CV; ingest adapters; Documents API; mọi route/api hiện có; R2 key layout.

## 5. Điểm nghẽn & rủi ro kỹ thuật cần thiết kế né trước

| Rủi ro | Cách kiến trúc né |
|---|---|
| D1 100 bind params/query (đã có SELECT_CHUNK=90) | Catalog query theo id-chunk; assessment load theo run, không join rộng |
| Row ~1MB | Rule sets/rubric JSON có thể to → tách `rule_sets` (metadata) và `rule_documents` (nội dung JSON, versioned) |
| LLM chi phí (constraint #3) | Assessment là **rules-first**: 0 LLM call cho career level; LLM chỉ cho classification phụ trợ (đề xuất occupation/skill mapping, tóm tắt evidence) — 1 lần mỗi thay đổi ví, cache theo (profile, rule_version) |
| Worker CPU/time limit | Assessment run chia calculator nhỏ, mỗi cái đọc snapshot ví một lần; rerun chọn lọc theo stale-keys (Flow D) |
| Session song song của maintainer | Đánh số ADR từ 134 sau khi fetch main (đã kiểm: max hiện tại = 133) |
