# Mục tiêu quảng cáo có phiên bản (Ads Goals — versioned)

> **Quy tắc (owner, 2026-11-07):** TRƯỚC khi dựng bất kỳ campaign / ad set / ad nào phải có một Goal ở trạng thái `approved` trong file này. Sau đó cải tiến tham số quảng cáo **liên tục theo vòng lặp có kế hoạch** — mỗi thay đổi là một iteration gắn với một phiên bản Goal. Quyết định đi kèm vẫn ghi `docs/ads-decisions.md` (AD-NNN).

## Cách dùng

- **Goal `G<n>`** — định nghĩa thành công: chuyển đổi, KPI, ngưỡng, ngân sách tổng, thị trường, cửa sổ đánh giá. Trạng thái: `draft` → `approved` (owner duyệt) → `active` → `retired`.
- **Đổi định nghĩa thành công** (KPI, ngưỡng, chuyển đổi, ngân sách tổng) = **phiên bản mới** `G<n+1>`, ghi rõ lý do + thay thế phiên bản nào. KHÔNG sửa phiên bản cũ.
- **Iteration `G<n>.I<m>`** — một lần đổi tham số quảng cáo (ngân sách, bid, đối tượng, creative, placement, landing):
  - viết **kế hoạch TRƯỚC khi chạy**: giả thuyết (kiểm chứng được), nhóm tham số đổi, chỉ số đo, ngưỡng giữ/tắt/scale, thời gian chạy;
  - mỗi iteration chỉ đổi **một nhóm tham số** để đọc được nguyên nhân;
  - ngưỡng định sẵn, không đổi giữa chừng; kết thúc ghi kết luận (giữ / bỏ / scale) + bài học.
- Số liệu ghi theo dạng **sự kiện / giả thuyết / dữ liệu thiếu**; thiếu thì ghi `MISSING`, không tự ước lượng.
- **Sự thật gốc** cho chuyển đổi = số user hoàn tất onboarding trong D1 (pixel chỉ đo người bấm "Đồng ý" cookie → số nền tảng báo luôn thấp hơn thực tế).

## G1 — approved (2026-11-07) — Launch viecnhanhai.com: thu baseline lượt hoàn tất onboarding

| Trường | Giá trị |
|---|---|
| Chuyển đổi chính | Hoàn tất onboarding 4 field = GA4 `sign_up` (key event) · Meta `CompleteRegistration` · OpenAI `registration_completed` (ADR-188/190/194) |
| Kênh | Meta (Facebook/Instagram) + ChatGPT ads (OpenAI). KHÔNG Google Ads (AD-016) |
| Thị trường | Việt Nam — TP.HCM, Hà Nội, Đà Nẵng (owner, AD-017) |
| Ngân sách | TỔNG đợt đầu: Meta 200.000 VND · OpenAI 300.000 VND (owner) |
| Thời gian | Điều chỉnh trước khi chạy (AD-022, owner): OpenAI 08-11 07:00 → 10-11 19:00 (120k/ngày × 2,5 — AD-023/025, đã lưu trong Ads Manager) · Meta 08-11 07:00 → 14-11 23:59 (200k trọn đời) — do sàn ngân sách nền tảng (AD-021) |
| KPI | Baseline: CPA thật/kênh (VND/đăng ký, đối soát D1), CTR, chi phí/lượt xem trang đích. CPA mục tiêu đặt ở G2 từ baseline (agent) |
| Ngưỡng tắt | Kênh chi ≥ 50% ngân sách mà 0 đăng ký → tạm dừng, mở iteration mới đổi 1 nhóm tham số (agent) |
| Checkpoint | 10-11 tối (OpenAI kết thúc, AD-023) · 11-11 (Meta D+3: phân phối + tracking) · 14-11 (Meta kết thúc → kết luận G1) (agent, AD-022) |
| Đối soát | Chuyển đổi nền tảng vs `users` onboarded trong D1 |

## Nhật ký iteration

### G1.I1 — 08-11 → 14-11-2026 — running (đã Đăng 08-11 ~02:00, AD-032; toàn bộ G1 = I1, AD-022)
- Giả thuyết: người tìm việc ở 3 thành phố lớn click quảng cáo dùng đúng thông điệp landing ("Từ tin tuyển dụng đến ngày làm việc chính thức") sẽ hoàn tất onboarding; tỷ lệ chuyển đổi = MISSING (đây là baseline).
- Meta: Lưu lượng truy cập → tối ưu lượt xem trang đích; TP.HCM + Hà Nội + Đà Nẵng; 20–40 tuổi; Advantage+ audience + vị trí Advantage+; 1 nhóm quảng cáo; creative dùng copy sẵn có của landing (không viết hoa mỹ) + ảnh chia sẻ og.jpg.
- OpenAI: 1 campaign theo khả năng của Ads Manager (ngữ cảnh hội thoại ChatGPT), cùng thông điệp.
- Chỉ số + ngưỡng: CTR, chi phí/lượt xem trang đích, số `sign_up` (D1); ngưỡng tắt theo G1.
- Không còn ngân sách cho I2 trong G1 (AD-022). Đề xuất cho G2: đổi đúng 1 nhóm — creative nếu CTR thấp; đối tượng nếu CTR ổn mà không chuyển đổi.
- Kết quả / kết luận: _(điền ở 14-11)_

**Điều chỉnh thực tế so với kế hoạch trên** (chi tiết trong AD-019..032):
- Tuổi Meta: tối thiểu cứng 20 + gợi ý 20–53 (Advantage+ không cho đặt max 40) — AD-029.
- Lịch: Meta 08-11 07:00 → 14-11 23:59 (200k trọn đời); OpenAI 08-11 07:00 → 10-11 19:00 (120k/ngày × 2,5) — AD-022/023.
- Creative: ảnh vuông 1080×1080 dựng từ og.jpg (không phải og.jpg gốc) + CTA "Đăng ký ngay" (Meta) — AD-031.
- Meta bắt buộc Instant Experience cho Traffic+LPV — đã tạo mẫu "Kể chuyện" — AD-032.
- Trạng thái: Meta "Đang xét duyệt" · OpenAI đã duyệt, chờ 07:00.

Mẫu:

```
### G1.I1 — YYYY-MM-DD → YYYY-MM-DD — planned|running|concluded
- Giả thuyết:
- Nhóm tham số đổi (chỉ 1):
- Chỉ số đo + ngưỡng giữ / tắt / scale:
- Kết quả (sự kiện / giả thuyết / MISSING):
- Kết luận + bài học:
```
