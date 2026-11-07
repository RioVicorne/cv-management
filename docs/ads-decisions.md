# Sổ quyết định quảng cáo (Ads Decision Log)

> **Quy tắc (owner, 2026-11-07):** MỌI quyết định liên quan đến quảng cáo phải được ghi vào file này **ngay lúc quyết định** — append-only như ADR, không sửa/xoá entry cũ (đảo quyết định = entry mới ghi `thay thế AD-nnn`).
>
> Phạm vi: tài khoản & Business Portfolio, pixel/tag ID, cấu hình console (data retention, Google Signals, advanced matching, chia sẻ dữ liệu…), sự kiện chuyển đổi, chiến dịch, ngân sách, nhắm mục tiêu, nội dung/creative, ngân sách & đánh giá hiệu quả. Quyết định nào có đụng code thì **vẫn** cần ADR trong `docs/decisions.md` — file này ghi phần vận hành + liên kết sang ADR.
>
> Định dạng mỗi entry: `## AD-NNN — YYYY-MM-DD — <accepted|pending|superseded> — <tiêu đề>` + Bối cảnh / Quyết định / Lý do / Ai quyết / Liên quan.

## AD-001 — 2026-11-07 — accepted — Kênh đo lường cho đợt launch: GA4 + Meta Pixel + OpenAI Ads Measurement Pixel

- **Bối cảnh:** launch thương mại `viecnhanhai.com` tối 07-11, chạy quảng cáo ngay.
- **Quyết định:** dùng đồng thời 3 nền tảng đo lường: Google Analytics 4 (gtag.js), Meta Pixel (fbevents.js), OpenAI Ads Measurement Pixel (`bzrcdn.openai.com/sdk/oaiq.min.js`, snippet chính thức developers.openai.com/ads/measurement-pixel).
- **Lý do:** đo traffic tổng (GA4) + attribution cho 2 kênh quảng cáo trả phí dự kiến (Meta, ChatGPT ads).
- **Ai quyết:** owner yêu cầu.
- **Liên quan:** ADR-190, commit 9bd628a.

## AD-002 — 2026-11-07 — accepted — Pixel chỉ tải SAU khi visitor đồng ý (consent-gated, load-after-consent)

- **Bối cảnh:** Luật 91/2025 (Điều 28 khoản 8) + NĐ 356/2025 đòi đồng ý trước khi chạy script tracking không thiết yếu; /privacy v1.0 từng cam kết không có cookie theo dõi.
- **Quyết định:** banner đáy trang (Đồng ý / Không), lưu lựa chọn ở localStorage `cvm_consent`; chưa đồng ý = KHÔNG script vendor nào được tải. /privacy lên 1.1, nêu đích danh Google Analytics / Meta / OpenAI Ads cho nhóm cookie này + nút đặt lại lựa chọn.
- **Lý do:** tuân thủ luật VN + đúng chính sách đã công bố. Đánh đổi chấp nhận: coverage attribution thấp hơn pixel chặn-đặt (chỉ đo được người bấm Đồng ý).
- **Ai quyết:** agent đề xuất theo luật; owner không phản đối và đã cho deploy production.
- **Liên quan:** ADR-190, `src/components/MarketingPixels.astro`.

## AD-003 — 2026-11-07 — accepted — ID pixel cấu hình ở wrangler vars (không dashboard, không secrets)

- **Quyết định:** `GA4_MEASUREMENT_ID` / `META_PIXEL_ID` / `OPENAI_ADS_PIXEL_ID` + công tắc `MARKETING_PIXELS_ENABLED` nằm trong đủ 3 block vars của `wrangler.jsonc`; ID rỗng = vendor đó tắt; flag `false` = tắt toàn bộ (rollback khẩn cấp).
- **Lý do:** ID vốn công khai trong page source (không phải bí mật); config không có `keep_vars` nên var đặt trên dashboard bị lệnh deploy kế tiếp xoá.
- **Ai quyết:** agent (theo convention repo, ADR-053).
- **Liên quan:** ADR-190.

## AD-004 — 2026-11-07 — accepted — Sự kiện chuyển đổi đầu tiên: hoàn tất onboarding

- **Quyết định:** khi user lưu onboarding xong và vào `/dashboard?welcome=1` → bắn `gtag('event','sign_up',{method:'onboarding'})` (GA4) + `fbq('track','CompleteRegistration')` (Meta). Chỉ chạy khi pixel đã được nạp sau consent. Conversion OpenAI (`oaiq('measure', …)`) **hoãn** tới khi có điểm chuyển đổi thật cần đo.
- **Lý do:** "đăng ký + onboarding xong" là hành động giá trị nhất của funnel launch — tối ưu quảng cáo theo nó.
- **Ai quyết:** agent (trong phạm vi "setup ads" owner giao).
- **Liên quan:** ADR-190, commit c9d3898.

## AD-005 — 2026-11-07 — accepted — Giới hạn dữ liệu gửi cho nền tảng quảng cáo

- **Quyết định:** GA4 bỏ query string + hash khỏi `page_location`/`page_referrer`; không chạy pixel ở `/admin*` và `/mcp/connect` (URL chứa client_id/token). Meta nhận URL đầy đủ theo mặc định vendor (known-limit, chấp nhận).
- **Lý do:** query có thể chứa đường dẫn riêng/token (vd `/login?redirect=…`).
- **Ai quyết:** agent.
- **Liên quan:** ADR-190.

## AD-006 — 2026-11-07 — pending — Tắt Automatic Advanced Matching (Meta + OpenAI)

- **Quyết định đề xuất:** tắt trong Meta Events Manager và OpenAI Ads Manager.
- **Lý do:** nếu bật, pixel tự quét email/SĐT user đăng nhập để gửi hash — /privacy 1.1 chưa khai báo việc này.
- **Ai quyết:** agent đề xuất; thực hiện trong console khi tạo pixel (cập nhật entry mới khi làm xong).

## AD-007 — 2026-11-07 — accepted — Cách setup: agent điều khiển browser, owner tự đăng nhập

- **Quyết định:** agent điều khiển in-app browser của ZCode để tạo GA4 property / Meta Pixel / OpenAI Pixel; owner tự đăng nhập Google, Facebook, OpenAI (agent không bao giờ nhập mật khẩu/2FA).
- **Ai quyết:** owner chọn ("Mượn browser tạo giúp").

## AD-008 — 2026-11-07 — accepted — Meta: đăng nhập bằng Facebook cá nhân làm admin Business Portfolio

- **Quyết định:** dùng Facebook cá nhân của owner làm danh tính admin; pixel + tài khoản quảng cáo thuộc Business Portfolio "Việc Nhanh AI" (không gắn trang cá nhân).
- **Lý do:** Meta bắt buộc hồ sơ cá nhân thật làm admin; thông tin cá nhân không hiển thị cho khách/quảng cáo.
- **Ai quyết:** trả lời câu hỏi của owner 07-11 (theo chuẩn Meta).
