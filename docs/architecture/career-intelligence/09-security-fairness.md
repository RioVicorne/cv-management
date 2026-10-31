# 09 — Security, Privacy & Fairness (Deliverable 10)

## 1. Threat model (STRIDE rút gắn cho phạm vi mới)

| Mối đe dọa | Vector | Kiểm soát |
|---|---|---|
| Đưa level/giá giả vào hệ thống | User tự gán tier evidence cao qua API | Tier > document_extracted chỉ do actor system/admin qua verification_records (04 §3); API user chặn với `tier_not_user_assignable` |
| Prompt injection từ JD/CV → thao túng LLM classify | JD nguồn ngoài, CV người lạ | Fencing ADR-048 (tags DATA-not-instructions) + zod + fabrication checks áp cho mọi LLM task mới; LLM không bao giờ ghi thẳng D1 |
| Đánh cắp lương kỳ vọng / offer của người khác | IDOR trên scenarios/assessments | Mọi query kèm `user_id` từ session (pattern wallet.ts hiện tại); 404 không phân biệt "không tồn tại" vs "không phải của bạn" |
| Rò rules nội bộ (weights/rubric/thresholds) | Frontend bundle, API công khai, source map | Rules nằm server-only (`src/lib/assessment/*` không export cho client islands); catalog API trả tên+mô tả, không weights; build không source map public (giữ cấu hình Cloudflare hiện tại) |
| Giả admin đổi rule | Cookie admin | `cvm_admin` HMAC + secret (ADR-047) + mọi thay đổi rule ghi `rule_audit` + publish tách bước draft→active |
| Benchmark rò dữ liệu người đóng góp | Snapshot API | Aggregate only + min_sample; không bao giờ trả observation cá nhân; user-contributed ẩn danh kể cả admin view (chỉ meta) |
| Sybil user-contributed làm lệch benchmark | Tài khoản ảo | Tier chất lượng thấp + min_sample theo nguồn + outlier filter + (Phase 3) yêu cầu số dư hoạt động ví tối thiểu — config |

## 2. Permission matrix

| Hành động | User (owner) | User (khác) | Admin | MCP AI client | Ops token |
|---|---|---|---|---|---|
| Đọc ví/wallet | ✓ | ✗ | ✗ (chỉ aggregate ẩn danh — /admin hiện có) | ✓ theo scope hiện có (ADR-064/099) — KHÔNG thêm scope assessment | ✗ |
| Tạo/xóa evidence link | ✓ (tier thấp) | ✗ | ✓ + verify | ✗ | ✗ |
| Đổi tier verification | ✗ | ✗ | ✓ (qua verification_records) | ✗ | ✗ |
| Chạy assessment | ✓ (cho mình) | ✗ | ✓ (bất kỳ, có audit) | ✗ | ✗ |
| Đọc decision_trace | ✓ (của mình: KHÔNG — chỉ bản khái quát) | ✗ | ✓ | ✗ | ✗ |
| CRUD taxonomy/rules | ✗ | ✗ | ✓ | ✗ | ✗ |
| Build snapshot / ingest observations | ✗ | ✗ | ✓ | ✗ | ✓ |
| Đọc scenarios/lương của user | ✓ | ✗ | ✗ | ✗ | ✗ |

Ghi chú: quyết định "user không xem được trace chi tiết của chính mình" là lựa chọn bảo vệ IP rules — user thấy `nextLevelGaps` khái quát + cách bổ sung (đủ mục tiêu transparency mục 22: phát hiện dữ liệu nguồn sai, yêu cầu review). Nếu sản phẩm muốn mở trace cho user, đây là điểm quyết định mở — xem 13.

## 3. Bảo vệ công thức nội bộ

1. Island/React KHÔNG import module assessment/market/compensation — chỉ qua API DTO. Check reviewer: `grep -r "from '@/lib/assessment" src/components` phải rỗng (thêm rule CI Phase 2).
2. Rule documents + rubric chỉ nằm bảng D1, đọc server-side; không cache vào HTML.
3. `calculator_version` là nhãn code, công thức nằm trong repo server (private repo — repo đang private).

## 4. Privacy

Dữ liệu nhạy cảm mới: `targetSalary`, `minAcceptable`, `currentOffer` (scenario input), kết quả assessment. Xử lý: cùng vùng cách ly user-scoped như ví; R2 không dính; audit_logs mở rộng action `scenario_create|assessment_view` (pattern ADR-056); export data (GDPR-style) mở rộng /api/account export hiện có nếu có — Phase 6; xóa user = CASCADE sẵn theo FK.

## 5. Fairness — rủi ro & kiểm soát thiết kế

| Rủi ro thiên lệch | Kiểm soát trong kiến trúc |
|---|---|
| Gap nghề nghiệp bị phạt | exp_relevance tính "độ liên quan" không tính "độ liên tục"; khoảng nghỉ không giảm điểm — chỉ giảm recency của evidence cũ (mọi người đều chịu cùng quy tắc thời-gian) |
| Bằng cấp > tự học | education KHÔNG phải gate của level nào; chỉ là evidence tier document_extracted bình đẳng với portfolio |
| Năm kinh nghiệm trần level | Năm không có trong công thức level (chỉ confidence phụ) — unit test scenario 1/2 mục 25 |
| Quy mô công ty proxy | scope chỉ đo qua mô tả trách nhiệm có cấu trúc, không có trường "company size" trong calculator |
| Freelancer ít khách | service_delivery đo chất lượng tiến trình (evidence), không đếm số khách |
| Lịch sử lương thấp kéo giá xuống | Engine KHÔNG nhận thu nhập quá khứ làm input; min-acceptable chỉ do user tự nhập |
| Đa ngành bị "trung bình hóa" | assessment theo occupation context — không bao giờ gộp context khi chấm |
| Thuật toán hộp đen | rule_audit + admin trace + fairness report Phase 7 theo nhóm nghề |

Attribut nhạy cảm (giới tính/tuổi…) không có trong input của bất kỳ calculator nào; `dateOfBirth` tồn tại trong ví từ trước nhưng bị loại khỏi snapshot assessment (white-list fields).

## 6. Kiểm soát hoạt động (Phase 7)

- Fairness report định kỳ: phân phối level theo occupation/track; tỷ lệ provisional; chênh lệch range theo region (định lượng, không suy nhân quả).
- Calibration loop như 06 §8 — mọi chỉnh rule là version mới + ADR, có rollback retire.
