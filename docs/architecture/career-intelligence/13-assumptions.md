# 13 — Giả định, vấn đề mở & đáp 26 câu hỏi nghiệm thu (mục 32 master task)

## 1. Giả định (assumensions) — cần user xác nhận hoặc vô hiệu hóa bằng dữ liệu

| # | Giả định | Tác động nếu sai |
|---|---|---|
| A1 | Hạ tầng giữ nguyên Workers + D1 + R2; KHÔNG thêm dịch vụ Cloudflare mới (Queues/DO) trong 6 phase đầu | Cần ADR-134 mở rộng; thiết kế module không đổi |
| A2 | **Seed taxonomy 1 nghề duy nhất (Software Engineering) + dogfood trên tài khoản chủ dự án**; nghề thứ 2+ chỉ sau calibration (rev 2) | Nếu cần nhiều nghề sớm: chi phí nội dung rubric nhân lên, chất lượng calibration kém hơn |
| A3 | ESCO dùng với attribution (license CC BY 4.0 — **cần verify bản quyền lần cuối trước khi seed**) | Nếu không dùng được: taxonomy nội bộ thuần, mất mapping chuẩn |
| A4 | `jobs.budget_*` được phép dùng làm market observation (API công khai của board, đã ingest hợp pháp từ ADR-001) | Mất nguồn khởi động market freelance; phải tìm đối tác sớm hơn |
| A5 | User VN chấp nhận trạng thái "chưa đủ dữ liệu lương VN" thay vì con số giả | Nếu sản phẩm ép cần số: bắt buộc mua dữ liệu đối tác (chi phí) |
| A6 | Trọng số/ngưỡng khởi điểm do admin cấu hình sẽ được hiệu chỉnh theo dữ liệu thật ở Phase 7 (calibration loop) | Nếu không: kết quả mãi mang nhãn heuristic — mức tin的用户 giảm |
| A7 | Người dùng sẵn sàng gắn evidence (documents) vào skill để lên tier — friction UI chấp nhận được | Nếu friction cao: hầu hết kết quả provisional — engine vẫn đúng nhưng ít giá trị |
| A8 | MCP/AI client KHÔNG được scope mới trong phạm vi này (chỉ sau Phase 6, ADR riêng) | Nếu muốn AI đọc benchmark sớm: thêm scope `market:read` + ADR |
| A9 | **Rev 2:** việc dọn WIP + deploy production (Phase −1) xảy ra TRƯỚC Phase 1; kill-switch metrics có dữ liệu thật để đo (Analytics + D1 counts) | Nếu bỏ qua Phase −1: mọi parity giả định của engine sai; metric kill-switch đo bằng 0 user = không ý nghĩa |

## 2. Vấn đề mở (open questions) — chờ quyết định sản phẩm

1. **Nguồn lương employee Việt Nam**: TopCV/ITviec/VietnamWorks không có API salary công khai — các lựa chọn: đối tác thương mại, khảo sát user-contributed (cần volume), hoặc chấp nhận insufficient cho thị trường VN trong thời gian đầu?
2. **Mức mở trace cho user**: user có được xem lý do chi tiết (dimension scores) của chính mình không, hay chỉ bản khái quát (default hiện tại — bảo vệ IP rules)?
3. **User-contributed data**: có incentify (điểm/tính năng) cho người đóng góp lương thật không? ảnh hưởng chất lượng dữ liệu?
4. **verify ngoài**: Nhà cung cấp nào có thể kiểm chứng chứng chỉ tại VN (đơn vị đào tạo, Coursera API…)? Phase 3 cần tối thiểu 1.
5. **Đa ngôn ngữ rubric**: rubric nội bộ + hiển thị user song ngữ? (hiện thiết kế name_vi + rubric tiếng Việt).

## 3. Đáp 26 câu hỏi bắt buộc (trích dẫn chỗ trả lời đầy đủ)

| # | Câu hỏi | Trả lời cô đặc | Chi tiết |
|---|---|---|---|
| 1 | Hỗ trợ hàng trăm nghề? | Taxonomy dữ liệu (ADR-135) + rubric theo nhóm + admin import — thêm nghề không code | 04 §2, 06 §2 |
| 2 | Mapping skill vào nghề? | `occupation_skills` (importance/typical_level) + catalog autocomplete vào ví | 04 §2 |
| 3 | Đánh giá Skill Level? | 5 cấp, rubric theo nhóm kỹ năng, rules + evidence tier, thiếu → insufficient | 06 §2 |
| 4 | Career Level không theo năm? | 7 dimension + gates; năm chỉ vào confidence | 06 §3–4 |
| 5 | Nhiều occupation/user? | `user_occupation_contexts`; runs theo context độc lập | 04 §6, scenario 4 |
| 6 | Khai báo vs xác minh? | 6 tier evidence; AI extraction mãi ≠ verified; user API không gán tier cao | 06 §5, 09 §1 |
| 7 | Confidence ≠ competency? | 2 mô hình tách riêng (06 §6); coverage là số thứ 3 | 06 §6 |
| 8 | Đánh giá lại khi đổi ví? | Domain event + fingerprint; invalidate chọn lọc theo nhóm dữ liệu | 05 Flow D, ADR-139 |
| 9 | Lương theo Level + JD? | Engine 10 bước: level của VỊ TRÍ chọn snapshot, level user điều chỉnh biên | 07 §2 |
| 10 | Dữ liệu thị trường thật? | 3 tầng provenance; chỉ sources hợp pháp; snapshot có gate | 07 §1, ADR-140 |
| 11 | Gross/net/total? | `basis`/`period` là chiều bắt buộc; chuẩn hóa trước so; conventions theo country | 07 §1.2 |
| 12 | Khoảng lương khi thiếu dữ liệu? | `insufficient_market_data` 200 +替代 cost-based freelance; KHÔNG range giả | ADR-141 |
| 13 | Chiến lược thương lượng? | Negotiation engine sinh luận cứ gắn evidence + phương án thay thế | 07 §4 |
| 14 | Chuyên môn + Service Maturity tách? | Dimension riêng, kết quả song song không cộng lẫn | 06 §3, scenario 3 |
| 15 | Định giá dự án? | Cost floor + market so sánh + value modifier có evidence | 07 §3 |
| 16 | Kết hợp 3 phương pháp? | 3 lớp độc lập có nhãn, hợp nhất minh bạch (A∩B) | 07 §3.2 |
| 17 | Mô hình giá khác nhau theo dịch vụ? | `period` đầy đủ hourly→project; packaging per-occupation flag | 04 §5, 07 §3.3 |
| 18 | Tránh định giá sai khi benchmark thiếu? | Cost-based dán nhãn riêng; confidence phản ánh thiếu; KHÔNG lấp bằng value-based | 07 §3.2, scenario 7 |
| 19 | Module tương tác? | Event nội bộ 1 chiều (03 §3); KHÔNG context mới ghi wallet | 03 §1 |
| 20 | DB tổ chức? | 5 nhóm mới + ADD COLUMN an toàn; D1 constraints tôn trọng | 04 toàn bộ |
| 21 | Phân quyền API? | 4 lớp + matrix + error chuẩn | 08 §1–3, 09 §2 |
| 22 | Rules lưu/version ở đâu? | `assessment_rule_sets` (draft/active/retired) + rule_audit; KHÔNG trong client | 04 §4, 09 §3 |
| 23 | Bảo vệ công thức? | Server-only import + CI grep + DTO tách + no public sourcemap | 09 §3 |
| 24 | Kiểm thử & giải thích? | 8 calculator unit + scenario 1–8 + fairness CI + decision_trace nội bộ admin | 10, 06 §7 |
| 25 | Mở rộng quốc gia/tiền tệ/ngành? | Country/currency là chiều dữ liệu (ISO); fx theo ngày; ngành = taxonomy import | 04 §2/§5 |
| 26 | Triển khai phase không vỡ? | Flag OFF mặc định + migration append-only + dependency matrix + rollback từng phase | 11 |

## 4. Checklist "Định nghĩa hoàn thành" (mục 33)

- [x] Khảo sát codebase thật (02 — kiểm chứng từng bảng/service, không theo tài liệu cũ)
- [x] Sơ đồ kiến trúc tổng thể (01 — C4 Context + Container)
- [x] Ranh giới domain (03 — 6 context mới + 6 context sẵn, phụ thuộc 1 chiều)
- [x] ERD + data model (04 — tổng thể + 5 nhóm chi tiết, ràng buộc D1)
- [x] API contracts (08 — endpoint, DTO, error, rate limit, idempotency)
- [x] Assessment methodology (06)
- [x] Compensation methodology cả 2 nhóm (07)
- [x] Evidence + confidence (06 §5–6)
- [x] Security + fairness (09)
- [x] Sequence diagrams (05 — Flow A–F)
- [x] Testing strategy (10)
- [x] Implementation roadmap (11 — Phase 0–7 + dependency + rollback)
- [x] ADR (12 — ADR-134→147 đầy đủ khung)
- [x] Giả định + open questions (file này §1–2)

> **TRẠNG THÁI: DỪNG Ở ĐÂY — chờ phê duyệt. Không triển khai code/migration/API cho tới khi được duyệt.**
