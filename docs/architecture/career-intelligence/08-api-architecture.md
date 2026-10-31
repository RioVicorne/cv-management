# 08 — API Architecture & DTO Contracts (Deliverable 7 + Phần XVIII)

> Theo đúng convention hiện hành: error envelope `apiError` `{error, message}` (ADR-037), mutating routes gọi `assertSameOrigin`, session httpOnly, 401 luôn `{error:'unauthorized'}`. Không version trong URL ở giai đoạn này — contract ổn định bằng DTO + `calculator_version` trong payload (cân nhắc `/v2` khi có breaking change, ADR-146).

## 1. Phân loại 4 lớp truy cập

| Lớp | Xác thực | Ví dụ route |
|---|---|---|
| Public catalog | session không bắt buộc | `GET /api/occupations`, `GET /api/skills/search` (chỉ bản active; KHÔNG trả rubric/weights) |
| Authenticated user | session (+ Origin check với mutating) | wallet (có), `/api/career/contexts`, `/api/assessments/*`, `/api/compensation/*` |
| Ops/internal | `x-ingest-token` (pattern jobs/sync) | market observation ingest nội bộ |
| Admin | cookie `cvm_admin` (ADR-047) | `/api/admin/taxonomy/*`, `/api/admin/rules/*`, `/api/admin/market/*` |

## 2. Danh sách endpoint đề xuất (mới hoàn toàn)

### Career Profile Context
| Method + URL | Purpose | Ghi chú |
|---|---|---|
| `GET /api/career/contexts` | contexts của user + tình trạng assessment từng context | |
| `POST /api/career/contexts` | tạo occupation context (occupation đã duyệt từ catalog) | body `{occupationId, specializationId?, trackId, intent, isPrimary?}` |
| `PATCH /api/career/contexts/:id` | đổi intent/track/primary | |
| `DELETE /api/career/contexts/:id` | gỡ context (không xóa runs — lịch sử) | |

### Occupation Catalog (public)
`GET /api/occupations?q=&kind=&parentId=&limit=&offset=` (danh sách phẳng theo `kind`/`parent_id` — UI dựng cây 2 cấp occupation→specialization; không cần endpoint tree riêng) · `GET /api/occupations/:id` (kèm skills + framework TÓM TẮT công khai: tên dimension + mô tả, KHÔNG weights/rubric) · `GET /api/skills/search?q=` (autocomplete khi user nhập skill vào ví — map sang catalog).

### Evidence
`GET /api/evidence?walletItemId=` · `POST /api/evidence/links` `{walletItemId, documentId?, tier≤document_extracted}` · `DELETE /api/evidence/links/:id` (owner) · `POST /api/evidence/links/:id/verify` → **luôn từ chối ở API user** nếu cố set tier cao (400 `tier_not_user_assignable`); verification chuyển qua admin/ops route.

### Assessment
| Route | Purpose |
|---|---|
| `POST /api/assessments/runs` | chạy run `{occupationId, trackId}`; idempotent: fingerprint chưa đổi → trả run hiện hành, không tính lại |
| `GET /api/assessments/current?occupationId=&trackId=` | run hiện hành (DTO user) |
| `GET /api/assessments/runs/:id` | chi tiết một run của user |
| `GET /api/assessments/history?occupationId=` | lịch sử (phân trang) |

### Market (user-facing chỉ đọc)
`GET /api/market/benchmarks?occupationId=&levelCode=&country=&period=` — trả snapshot DTO; `readiness != usable` → 200 + trạng thái + giải pháp thay thế (không 404 giả).

### Compensation
`POST /api/compensation/employee/scenarios` (tính ngay + lưu) · `GET/PATCH .../scenarios/:id` (PATCH input → recompute) · `POST /api/compensation/freelance/scenarios` · `GET /api/compensation/freelance/quotes/:id` · `GET /api/compensation/scenarios?kind=`.

### Admin (trước `/api/admin`, console /admin)
`/api/admin/taxonomy/*` CRUD occupation/skill/framework (draft→publish có rule_audit) · `/api/admin/rules` (rule_sets CRUD + publish/retire) · `/api/admin/market/sources|observations|snapshots` (build snapshot tay, review user-contributed) · `/api/admin/assessments/:runId/trace` (decision_trace + rationale codes — ADR phân quyền tường minh 09 §4).

## 3. Error codes chuẩn (mở rộng envelope hiện tại)

`unauthorized` (401) · `forbidden` (403, admin) · `not_found` (404 có chặn IDOR — không tiết lộ tồn tại resource người khác) · `validation_error` (422, zod issues) · `tier_not_user_assignable` (400) · `insufficient_evidence` (422 — kèm checklist thiếu) · `insufficient_market_data` (200 kèm payload trạng thái — xem quyết sách ở 12/ADR-141) · `scenario_not_recomputable` (409, input thiếu sau đổi) · `rate_limited` (429, tái dùng bảng auth_rate_limits pattern).

## 4. DTO rules (Phần XVIII — chốt)

### userAssessmentDto (user view)
```
{ occupation:{id,name_vi}, track, level:{code,name_vi} | null,
  status, confidence:{label:'high|medium|low'}, evidenceCoverage:0-1,
  skills:[{skillId,name,proficiency| null,status,confidenceLabel}],
  dimensions:[{code,nameVi,status:'scored|insufficient|gated'}],  // KHÔNG score thô
  evaluatedAt, nextLevelGaps:[{area:'evidence|skill|scope', hint}], needsReassessment }
```
**Không trả**: weights, rubric, thresholds, decision_trace, internal scores — các trường đó chỉ tồn tại trong `career_level_result.decision_trace_json`, chỉ lộ qua admin route.

### employeeRecommendationDto / freelanceQuoteDto
Theo 07 §2.3/§3.3 — luôn kèm `benchmarkConfidence`, `dataDate`, `assumptions[]`, `methodParts` (cost/market/value từng phần có/không + vì sao), `calculatorVersion`.

### Mobile/desktop
Cùng nguồn — Astro SSR render DTO này; islands chỉ format. Không nhánh logic đánh giá nào ở client (ràng buộc bảo mật 09 §3).

## 5. Rate limit & caching

| Route | Rate limit (tái dùng pattern bảng rate-limits hiện có) | Cache |
|---|---|---|
| POST assessments/runs | 5/lượt/user/giờ + 1 concurrent (đọc fingerprint trước) | run cache theo fingerprint |
| POST compensation scenarios | 20/user/giờ | recommendation immutable theo calculator_version |
| GET occupations/skills | 60/phút/IP | catalog immutable theo version → `Cache-Control` + ETag |
| GET market/benchmarks | 30/phút | snapshot immutable — cache đến snapshot mới |
| Admin mutating | 60/phút + audit log mọi thay đổi rule | no-cache |

Idempotency: assessments (fingerprint), scenario recompute (version key), market ingest (raw_ref UNIQUE).
