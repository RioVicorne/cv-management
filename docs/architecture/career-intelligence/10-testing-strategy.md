# 10 — Testing Strategy (Deliverable 11)

Kế thừa hạ tầng hiện có: vitest + `@/testing/d1` (SQLite thật chạy migration thật — constraint hiệu lực), pattern test service layer (wallet.test.ts), CI chạy `tsc --noEmit` riêng + build qua `git archive` sạch.

## A. Unit tests (mỗi calculator một file, input/output schema zod dùng chung code)

| Calculator | Case tối thiểu |
|---|---|
| SkillAssessment | đủ/Thiếu evidence; trần self-report; rubric 2 nhóm nghề khác nhau; conflict khai báo vs evidence |
| CompetencyCalculator | dimension thiếu dữ liệu → insufficient (không 0 điểm); weight tổng = 1 validate |
| CareerLevelCalculator | gates; band cao nhất eligible; không eligible band nào; replay cùng fingerprint cho cùng kết quả |
| EvidenceConfidence | mix tier; recency hết cửa sổ; self-only ≤ 0.4 |
| MarketBenchmark | chuẩn hóa period/basis; từ chối P-range khi sample < min; outlier IQR; fx theo rate_date |
| EmployeeCompensation | gross/net; offer comparison; adjustments chỉ khi có evidence; insufficient market → trạng thái không range |
| FreelancePricing | cost floor; A∩B rỗng → cảnh báo không phải lỗi; value modifier cần evidence; packaging per occupation |
| NegotiationEngine | mỗi luận cứ trỏ evidence thật; không sinh khi thiếu |

## B. Integration tests (trên D1 in-memory thật — migrateUpTo pattern)

- API contract: mỗi route mới — 200 happy, 401, IDOR (user B đọc scenario user A → 404), Origin check mutating.
- Assessment lifecycle: tạo context → chạy run → sửa ví → run stale → rerun → lịch sử còn nguyên.
- Invalidation chọn lọc: sửa 1 skill KHÔNG làm stale dimension education-only (Flow D).
- Snapshot build idempotent theo raw_ref; rebuild không đổi snapshot cũ.
- Permission: user gọi admin route → 403/404 theo ADR-047 pattern.

*Lưu ý rev 2: rubric seed Phase 2 chỉ Software Engineering — test A/B hai "nhóm kỹ năng" chạy bên trong nghề này (design-tool vs accounting-practice là fixture rubric trong test, không cần seed DB); fairness tests đa nghề mở rộng khi nghề thứ 2 vào (Phase 7).*

## C. Domain scenario tests (bắt buộc mục 25)

| # | Kịch bản | assertion chính |
|---|---|---|
| 1 | 8 năm chỉ việc đơn giản | KHÔNG Senior chỉ vì năm — dimension scope/complexity dưới gate → band thấp hơn + confidence phản ảnh |
| 2 | 3 năm nhiều bằng chứng độc lập/phức tạp | có thể đạt band cao hơn trung bình năm — KHÔNG có trần theo năm |
| 3 | Skill cao + service maturity thấp | 2 kết quả tách rời, không cộng lẫn |
| 4 | 1 user 2 context (design + marketing) | 2 runs độc lập, không gộp |
| 5 | Vừa ứng viên vừa freelance | 2 scenario dùng đúng occupation context riêng |
| 6 | 20 skill không evidence | mọi skill trần provisional, không tự Advanced |
| 7 | Benchmark thiếu/cũ | `insufficient_market_data`/`stale`, KHÔNG có range; freelance rơi về cost-based có nhãn |
| 8 | Level cao nhưng JD cần skill chuyên biệt thiếu | level-compat thấp + skill_gap bậc (Advanced-required vs Intermediate-held) nổi bật trong match details |

## D. Fairness tests (bộ dữ liệu cặp đối xứng)

Cặp hồ sơ chỉ khác nhau MỘT yếu tố nhạy cảm-proxy (gap năm / tự học vs đại học / freelance vs employed / chuyển ngành / có-không chứng chỉ / vùng chi phí sinh活 khác nhau / nghề design vs accounting) → assert: cùng level hoặc chênh lệch được giải thích bằng dimension có evidence (không phải proxy). Assert thu nhập quá khứ không xuất hiện trong bất kỳ output nào.

## E. Security tests

- Gán tier cao qua API user → 400 (không có đường nào khác).
- grep CI: components/ không import lib/assessment·market·compensation; không rubric/weight string trong client build (snapshot test dist).
- Admin routes chặn session user thường (đã có pattern test admin.test.ts).
- MCP: bộ tool hiện tại không đọc scenarios; test scope wallet-only như cũ.
- Snapshot user-contributed: không lộ observation cá nhân kể cả qua admin list (chỉ aggregate meta).

## F. E2E (Playwright — đang nợ từ audit trước, gộp vào Phase 7)

Luồng vàng mới: thêm context → chạy assessment → thấy level → tạo kịch bản lương với JD thật (dùng job đã match) → lưu → mở lại còn nguyên (calculator_version).
