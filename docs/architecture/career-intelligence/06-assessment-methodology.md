# 06 — Assessment Methodology (Deliverable 8)

## 1. Nguyên tắc nền (bắt buộc, từ master task mục 11–14)

1. **Không có dữ liệu ≠ trình độ thấp.** Thiếu → `insufficient_evidence`; "bằng chứng cho thấy yếu" mới là điểm thấp.
2. **User khai báo không phải xác minh.** `self_claimed_level` (3 cấp hiện có trong ví) là *input tín hiệu*, không phải output.
3. Ba số không bao giờ gộp: **Competency Score** (chất lượng năng lực) · **Confidence** (độ tin cậy kết luận) · **Evidence Coverage** (tỉ lệ dimension có evidence đạt ngưỡng).
4. Mọi trọng số/ngưỡng là **dữ liệu có phiên bản** trong `assessment_rule_sets.config_json` + `competency_dimensions` — không nằm trong code frontend, không nằm rải rác.

## 2. Skill Proficiency (5 cấp Foundational → Expert)

Thang dùng chung về **hình thức**, khác nhau về **nội dung rubric theo nhóm kỹ năng** (`skills.category` quyết định bộ rubric nào):

| Cấp | Định nghĩa hành vi chung | Ví dụ rubric nhóm "design-tool" | Ví dụ rubric nhóm "accounting-practice" |
|---|---|---|---|
| 1 Foundational | Hiểu nguyên lý, cần hướng dẫn từng bước | Dùng tool theo tutorial, cần review từng file | Ghi sổ đúng mẫu có kế toán trưởng kiểm |
| 2 Developing | Làm tác vụ quen theo quy trình | Xuất bản in đúng chuẩn riêng, tự fix lỗi thường | Tự xử lý chứng từ tháng, cần kiểm soát cuối |
| 3 Independent | Tự hoàn thành + xử lý biến thể thông dụng | Chủ trì bộ nhận diện thương hiệu nhỏ | Tự hoàn tất báo cáo thuế kỳ, trả lời cơ quan thuế |
| 4 Advanced | Vấn đề phức tạp, tối ưu, hướng dẫn người khác | Dẫn dắt design system đa brand | Tư vấn cấu trúc chi phí, đào tạo kế toán mới |
| 5 Expert | Định hướng chuyên môn, xây phương pháp | Định chuẩn quy trình thiết kế cho tổ chức | Chịu trách nhiệm kiểm toán đặc thù ngành |

**Cơ chế gán mức (rules, không LLM):**
```
mức dự kiến = min(
  mức thỏa rubric theo evidence tốt nhất của skill đó (tier ≥ supporting),
  mức trần theo bằng chứng — VD: chỉ self_reported → trần 2 (Developing, provisional)
)
nếu không có evidence nào hoặc mâu thuẫn lớn → insufficient_evidence
kết quả luôn kèm: confidence (xem §6) + rationale_codes (nội bộ)
```
Level theo ngữ cảnh: kết quả thuộc về `assessment_run` của (occupation, track) — cùng kỹ năng có thể khác mức nếu hai occupation rubric khác nhau.

## 3. Competency Framework (7 dimension A–G + nhóm freelancer)

| Dimension (code) | Đo bằng gì (tín hiệu cấu trúc từ ví) | Tín hiệu phụ (text) | min_evidence_tier (config) |
|---|---|---|---|
| exp_relevance | experience trùng occupation/specialization, độ liên tục (KHÔNG phạt gap năm — fairness §09) | mô tả công việc | document_extracted |
| prof_capability | skill_assessments trung bình có trọng số theo occupation_skills.importance | — | supporting |
| autonomy | highlights/scope có "sở hữu toàn phần", freelance delivery độc lập | mô tả | supporting |
| complexity | project.outcome + tech/domain breadth + mức che phủ specialization | mô tả dự án | supporting |
| scope_resp | experience.scope, team_size, "chịu trách nhiệm X" | mô tả | supporting |
| consistency_quality | số evidence qua thời gian + recency + certifications còn hiệu lực | — | document_extracted |
| collab_leadership | evidence dẫn dắt/hướng dẫn (role=mentor/lead trong project) | mô tả | supporting |
| service_delivery *(chỉ track freelancer)* | 9 năng lực mục 13: scope/estimation/delivery/client/revision/QC/deadline/risk/handover — đổ vào **kết quả RIÊNG** "Service Maturity", không cộng vào Career Level chuyên môn | đánh giá khách hàng, lượt hoàn thành | supporting |

Trọng số mặc định theo occupation do admin cấu hình (ví dụ minh hoạ, **không phải tiêu chuẩn** — cần calibration theo §8): tech 0.15/0.25/0.15/0.15/0.10/0.10/0.10; design nhấn autonomy+complexity hơn. Framework có `version`; đổi trọng số = version mới.

## 4. Career Level & Gates

- Thang **per track** (`career_level_bands`): IC (entry→principal), management (junior→director), specialist, freelancer (emerging→expert). Intern/fresher **không** là band năng lực — là employment intent.
- Gán level = hàm của (dimension scores đạt ngưỡng band, KHÔNG phải trung bình cộng suông):
  ```
  eligible(band) = mọi "gate dimension" của band ≥ ngưỡng band
                   AND số dimension đạt ≥ min_dimensions
                   AND evidence_coverage ≥ min_coverage(band)
  level = band cao nhất eligible; nếu band thấp nhất chưa eligible → provisional/insufficient
  ```
- **Số năm KHÔNG xuất hiện trong công thức level** — chỉ vào confidence (§6) như tín hiệu phụ và chỉ khi evidence mỏng.
- Service Maturity (freelancer) là kết quả song song, hiển thị cạnh Professional Level; không cơ học nâng/hạ level chuyên môn.

## 5. Evidence tiers & confidence

```
self_reported (khai báo) < document_extracted (CV/file người dùng tải)
  < supporting (tài liệu + link được xác nhận thuộc về người dùng)
  < externally_verified (đối tác/API kiểm chứng — Phase 3+)
  < assessed (qua bài kiểm tra/đánh giá của hệ thống)
rejected = thu hồi
```
Tier không phải thang tuyệt đối mọi loại (chứng chỉ qua bản scan ≠ externally_verified) — `verification_records` mô tả method. AI đề xuất link/rủi ro (`created_by=llm_assist`) luôn khởi đầu ≤ document_extracted và phải có `ai_provenance_json`.

## 6. Confidence model (tách biệt competency)

```
confidence = w1·evidence_mix (tỉ trọng evidence theo tier)
           + w2·recency (cửa sổ thời gian theo loại nghề — config)
           + w3·consistency (mâu thuẫn giữa khai báo và evidence)
           + w4·volume (số evidence độc lập, bão hòa)
ràng buộc: self_reported only → confidence ≤ 0.4 (→ status provisional tối đa)
output label: high ≥0.75 · medium ≥0.5 · low <0.5 (kèm "cần bổ sung gì")
```
Mapping trạng thái: đủ gates + high/medium confidence → `assessed`; đủ gates + low → `provisional`; thiếu dimension quan trọng → `insufficient_data`; contradiction flag → `needs_review`; fingerprint stale → `needs_reassessment`.

## 7. Versioning & tái tạo

Mỗi run ghi: `rule_set_id` (ngưỡng/trọng số), framework version, taxonomy version (trong config), `calculator_version`, `wallet_fingerprint`. Cùng (ví tại fingerprint, rules version) ⇒ cùng kết quả — yêu cầu unit test "replay fingerprint".

## 8. Hiệu chỉnh bằng dữ liệu thật (anti-fabrication)

Trọng số/ngưỡng khởi điểm trong `config_json` được phát hành kèm nhãn `calibration: 'initial-heuristic'`. **Rev 2: rubric + framework khởi điểm viết cho Software Engineering duy nhất** — nghề chưa có rubric trả `insufficient_data` thay vì chấm mù; nhân bản nghề thứ 2 chỉ sau khi dogfood + calibration nghề đầu ổn (11-roadmap Phase 2). Cơ chế hiệu chỉnh (Phase 7): so level đề xuất với (a) outcome phỏng vấn user tự báo trong applications, (b) benchmark accepted salary theo level — admin xem report chênh lệch theo nhóm nghề rồi chỉnh RULE VERSION MỚI; không sửa code. Mọi bộ số đều có ADR ghi giả định.

## 9. AI trong assessment — giới hạn cứng

| Việc AI được làm | Việc AI KHÔNG được làm |
|---|---|
| Đề xuất occupation từ headline/wallet (user duyệt) | Quyết định level chính thức |
| Nhận diện skill alias → map catalog | Tự nâng tier evidence |
| Phân loại loại evidence (chứng chỉ/dự án/…) | Ghi đè dữ liệu ví gốc |
| Tóm tắt cho user đọc | Sinh salary/range (thuộc Compensation, rules + market) |

Mọi output AI qua zod + fabrication check (pattern `src/lib/llm/fabrication.ts` hiện có) + prompt fencing ADR-048.
