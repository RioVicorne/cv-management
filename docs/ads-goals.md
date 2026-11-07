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

## G1 — draft — Launch viecnhanhai.com: tối đa lượt hoàn tất onboarding

| Trường | Giá trị |
|---|---|
| Chuyển đổi chính | Hoàn tất onboarding 4 field = GA4 `sign_up` (key event) · Meta `CompleteRegistration` · OpenAI `registration_completed` (ADR-188/190/194) |
| Kênh | MISSING — owner chốt kênh chạy trước (sẵn sàng đo: Meta, ChatGPT ads, Google) |
| Thị trường / ngôn ngữ | MISSING — giả định Việt Nam, tiếng Việt |
| Ngân sách | MISSING — /ngày và tổng đợt |
| KPI mục tiêu | MISSING — CPA mục tiêu (VND / sign_up) hoặc số sign_up / tuần |
| Ngưỡng tắt ad | MISSING — đề xuất: chi ≥ 2–3× CPA mục tiêu mà 0 chuyển đổi |
| Cửa sổ đánh giá | MISSING — đề xuất 7 ngày / iteration, hoặc tới khi đủ ~50 chuyển đổi / ad set (pha học của Meta) |
| Đối soát | Hằng tuần: chuyển đổi nền tảng vs `users` onboarded trong D1 |

## Nhật ký iteration

_(chưa có — iteration đầu tiên mở sau khi G1 `approved`)_

Mẫu:

```
### G1.I1 — YYYY-MM-DD → YYYY-MM-DD — planned|running|concluded
- Giả thuyết:
- Nhóm tham số đổi (chỉ 1):
- Chỉ số đo + ngưỡng giữ / tắt / scale:
- Kết quả (sự kiện / giả thuyết / MISSING):
- Kết luận + bài học:
```
