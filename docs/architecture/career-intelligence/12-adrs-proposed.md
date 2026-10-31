# 12 — ADRs đề xuất (Deliverable 13) — ADR-134 → ADR-147 (PROPOSED)

> **Chưa có hiệu lực.** Khi được phê duyệt: fetch main, kiểm trùng số (hiện max = 133), renumber nếu cần, rồi merge từng ADR vào `docs/decisions.md` theo format hiện hành cùng commit code của phase tương ứng. Mỗi ADR dưới đây viết đúng khung: Context / Decision / Alternatives / Pros / Cons / Risks / Consequences.

---

## ADR-134 — Kiến trúc modular monolith cho Career Intelligence (không microservices, không queue)
**Context:** 7 module mới (taxonomy, evidence, assessment, market, compensation, admin) trên Workers + D1 hiện có; lo ngại phình worker.
**Decision:** Bounded contexts là module `src/lib/*` trong App Worker duy nhất; domain events = gọi hàm cùng request; việc trễ (rebuild snapshot, rerun assessment) qua staleness flag + cron hiện có; KHÔNG dùng Cloudflare Queues ở giai đoạn này.
**Alternatives:** (a) microservices theo module — pro: cô lập scale; con: n× pipeline deploy, chi phí vận hành cho sản phẩm chưa có tải. (b) Queues cho mọi assessment — pro: đúng bài async; con: hạ tầng mới cho việc "tính lại khi đọc" là đủ (runs < 2s, chia calculator).
**Pros:** giữ 1 deploy pipeline, test harness hiện dùng nguyên, chi phí 0 thêm. **Cons:** ranh giới module chỉ được giữ bằng convention + review. **Risks:** worker phình code — mitigate: lazy import nhóm admin. **Consequences:** nếu sau này assessment > 30s CPU hoặc cần fan-out lớn → ADR mới (queue/Durable Objects).

## ADR-135 — Taxonomy nghề nghiệp nội bộ: MỘT bảng `occupations` tự tham chiếu; seed & mapping theo ESCO (rev 2)
**Context:** Cần hàng trăm nghề + mở nghề VN đặc thù; ESCO/O*NET có license cho phép reuse có attribution nhưng cấu trúc khác nhu cầu; bản nháp đầu tách 4 bảng industries/job_families/occupations/specializations.
**Decision:** **Một bảng `occupations` tự tham chiếu** (`parent_id` + `kind CHECK(industry|family|occupation|specialization)` + `code UNIQUE`); `external_mappings_json` tham chiếu ESCO URI khi có; seed khởi đầu **duy nhất Software Engineering** (dogfood trên tài khoản chủ dự án) — các nghề sau nhập qua import admin, không code. UI giai đoạn đầu chỉ render node occupation + specialization.
**Alternatives:** (a) 4 bảng phân cấp tách riêng — pro: ràng buộc kiểu tường minh; con: 4× migration surface, import đệ quy nhiều bảng, thêm tầng sâu = sửa schema. (b) ISCO code làm PK — quá thô cho specialization. (c) Nhập khẩu toàn bộ ESCO — độ bao phủ thừa, nhịp cập nhật theo họ.
**Pros:** 1 migration, tree query `WITH RECURSIVE` một bảng, thêm tầng không sửa schema, admin import đơn giản. **Cons:** ràng buộc phân cấp chỉ enforce bằng app (kind theo depth). **Risks:** lệch chuẩn quốc tế — mitigate bằng mapping bắt buộc ở node occupation; ESCO license phải verify trước seed (giả định A3). **Consequences:** query theo cấp luôn kèm `kind`; index (parent_id, status).

## ADR-136 — Skill Catalog thống nhất: nâng cấp từ điển ADR-051 thành bảng `skills` hai chiều (job ↔ wallet)
**Decision:** `skill-extract` dictionary thành dữ liệu bảng (slug/aliases/category); adapter ingest map skills_json vào catalog (giữ giá trị gốc làm alias text); ví autocomplete qua catalog; skill_assessments chỉ chấm skill có catalog id.
**Alternatives:** giữ 2 thế giới (job tags vs wallet text) — con: matching yếu như hiện tại. **Consequences:** migration seed từ dictionary hiện có (~150) — khởi đầu nhỏ, admin bổ sung.

## ADR-137 — Evidence model: tái dùng documents (ADR-056) + evidence_links/verification_records; 6 tier; AI không bao giờ verified
**Decision:** như 04 §3 + 06 §5. Document tồn tại mãi là `document_extracted`; lên tier chỉ qua verification_records (system/admin actor). **Risks:** admin review manual là nút cổ chai — Phase 3 thêm external verify API. **Consequences:** skill.source hiện tại map sang tier `self_reported`(user_confirmed)/`document_extracted`(extracted) — grandfathering không mất dữ liệu.

## ADR-138 — Career Level theo gates + 7 dimension; số năm KHÔNG nằm trong công thức level; rubric khởi điểm 1 nghề duy nhất (rev 2)
**Decision:** như 06 §4. **Rev 2:** rubric + framework khởi điểm viết cho **Software Engineering duy nhất**, dogfood trên chủ dự án, calibration xong mới nhân bản nghề thứ 2 (content là chi phí thật — không viết rubric 3 nghề song song). **Alternatives:** regression theo năm + skill count (bị cấm bởi fairness mục 22; bằng chứng scenario 1/2 cho kết quả sai); seed 3 nghề ngay (chi phí nội dung tuần đầu, chưa có user kiểm chứng). **Consequences:** engine đúng cho mọi nghề nhưng dữ liệu rubric chỉ 1 nghề trong Phase 2 — hiển thị nghề chưa có rubric trả `insufficient_data` thay vì mù chấm.

## ADR-139 — Assessment runs: idempotent theo wallet_fingerprint; staleness qua domain event nội bộ; KHÔNG tính lại toàn bộ khi một nhóm dữ liệu đổi
**Decision:** như 04 §4 + Flow D. **Consequences:** API GET có thể trả `needs_reassessment` + client chủ động rerun (đúng chi phí).

## ADR-140 — Market: 3 tầng sources → observations → snapshots; provenance bắt buộc; min-sample gate versioned; thiếu → `insufficient_market_data` (200, không phải lỗi)
**Decision:** như 07 §1. **Alternatives:** trả range suy luận từ ít mẫu (bị cấm mục 15). **Consequences:** một số thị trường (VN employee salary) sẽ hiện trạng thái thiếu cho tới khi có nguồn — đúng chủ ý.

## ADR-141 — API market trả 200 kèm readiness thay vì lỗi khi thiếu dữ liệu
**Decision:** thiếu dữ liệu là trạng thái nghiệp vụ hợp lệ (UI hiển thị "chưa đủ dữ liệu + cách thức khác"), không phải 4xx/5xx. **Consequences:** contract client luôn render được.

## ADR-142 — Compensation: 1 bảng scenarios discriminator `kind`, 2 calculator tách rời (employee/freelance); recommendation immutable theo calculator_version
**Decision:** như 04 §6 + 07. **Alternatives:** 2 bộ bảng (con: trùng lặp cấu trúc); 1 calculator chung (con: sai bản chất — lương vs giá dịch vụ). **Consequences:** recompute = row recommendation mới, lịch sử giữ nguyên.

## ADR-143 — Freelance pricing 3 lớp độc lập có nhãn (cost/market/value); value-based yêu cầu evidence từng nhân tố
**Decision:** như 07 §3.2. **Consequences:** output luôn giải thích phần nào tính được từ gì — transparency.

## ADR-144 — Phân quyền 4 lớp + DTO tách nội bộ (rules/trace không ra user); tier evidence không gán qua API user
**Decision:** như 08 §1–4 + 09 §1–3. **Consequences:** CI grep guard + tests.

## ADR-145 — Fairness by design: loại attribut nhạy cảm khỏi mọi calculator; không phạt gap; không dùng thu nhập quá khứ
**Decision:** như 09 §5 + fairness tests là bắt buộc trong CI từ Phase 2. **Consequences:** mọi thay đổi calculator phải kèm fairness test diff.

## ADR-146 — Versioning: không /v2 URL ở giai đoạn này; ổn định qua DTO + calculator_version + rule version
**Decision:** breaking change mới cân nhắc prefix /v2 (ADR riêng). **Consequences:** client cũ đọc được trường mới bỏ qua (additive-only).

## ADR-147 — Rollout theo phase bằng feature flags tái dùng ADR-053 + kill-switch metric mỗi phase (rev 2)
**Decision:** thêm 3 flag env-level (`careerIntelEnabled`, `marketEnabled`, `compensationEnabled`), mặc định OFF production. **Rev 2:** mỗi phase định nghĩa **metric kill-switch** (11-roadmap) đo bằng dữ liệu thật (Cloudflare Analytics + D1 counts) — dưới ngưỡng thì KHÔNG build phase kế tiếp; code phase dừng để sau flag, không xóa. **Alternatives:** xây liên tục theo plan bất kể usage (rủi ro lặp vòng churn UI ADR-060→133). **Consequences:** tiến độ kỹ thuật phục thuộc vào tín hiệu sản phẩm — chủ đích.

## ADR-148 — Phase 1.5 "level-aware matching" thin slice: occupation context + skill levels vào match prompt TRƯỚC assessment engine
**Context:** Matches hiện chấm 0–100 bằng overlap tên skill; giá trị "biết mình ở đâu" chỉ đến sau engine (Phase 2) thì trễ.
**Decision:** Thêm `matches.details_json` (ADD COLUMN) + mở rộng prompt match-jobs nhận occupation context label, skill levels tự khai + tier evidence → LLM trả thêm `level_compat` và `skill_level_gaps` (mức JD yêu cầu vs mức user) trong CÙNG một call (không tăng số call — constraint #3). Prefilter ưu tiên job overlap `occupation_skills` khi user có context. **Alternatives:** chờ engine (trễ); tự tính level_compat bằng rules (đó chính là engine — không làm 2 lần). **Risks:** self-claim level nhiễu — mitigations: prompt yêu cầu LLM chiết giảm theo tier evidence (user_confirmed > extracted > không có), và Phase 2 thay bằng assessment chính thức. **Consequences:** details_json là optional mọi lúc — UI cũ/không có context render như cũ; TTL reuse matches giữ nguyên 7 ngày.

