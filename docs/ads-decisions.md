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

## AD-009 — 2026-11-07 — accepted — Bộ skill quảng cáo cho agent: chọn theo GitHub stars thật, cài vào `.agents/skills/` của dự án

- **Bối cảnh:** owner yêu cầu "tìm các skill về quảng cáo có nhiều sao nhất và cài vào dự án". Tra skills.sh (`npx skills find` 16 từ khóa) + GitHub API stars từng repo nguồn.
- **Quyết định — cài 11 skill (copy file thật, ghi nguồn trong `skills-lock.json`):**
  - `coreyhaines31/marketingskills` (⭐59.018, MIT — bộ marketing nhiều sao nhất): `ads` (chiến lược campaign Google/Meta/LinkedIn…), `ad-creative` (copy/creative hàng loạt, có cả "ChatGPT ad"), `conversion-tracking` (pixel, CAPI, audit tracking), `analytics` (GA4, event, UTM), `attribution` (đối soát GA4 vs Meta).
  - `google/skills` (⭐23.152, Apache-2.0, **chính chủ Google**): `google-analytics-admin-api-basics`, `google-analytics-data-api-basics`, `google-ads-api-mcp-setup`.
  - `AgriciDaniel/claude-ads` (⭐10.807, MIT): `ads-meta`, `ads-google` (audit đọc-only theo nền tảng).
  - `openai/plugins` (⭐7.798, **chính chủ OpenAI**): `openai-ads-conversions-setup` (Measurement Pixel + Conversions API — khớp AD-001).
- **Loại bỏ có chủ đích:** `mbfinotti/advertising-skills` (~26K installs mỗi skill nhưng repo chỉ ⭐2 — số install bị thổi phồng), `autonnel/autonnel-skills` (117K installs, ⭐8 — cùng dấu hiệu). Skill `ads` tổng của claude-ads trùng tên với `ads` của marketingskills → giữ bản 59K⭐, chỉ lấy skill theo nền tảng của claude-ads. `paid-ads` của marketingskills đã bị gộp vào `ads` (404).
- **Rà soát bảo mật trước khi dùng:** grep mẫu nguy hiểm (prompt-injection, tự chạy lệnh tải về, exfiltrate) — 0 hit xấu; 4 script Python (`conversion-tracking/scripts/*`, `openai-ads-conversions-setup/scripts/*`) chỉ dùng thư viện chuẩn, không network/subprocess/eval — là check tĩnh đọc-only. Snippet JS trong `conversion-tracking/assets` là code tham khảo để dán vào GTM, không tự chạy.
- **Ai quyết:** agent chọn theo tiêu chí owner (nhiều sao nhất) + lọc chất lượng/bảo mật.
- **Cập nhật:** `npx skills update -p` (chỉ skill dự án); khôi phục: `npx skills experimental_install`.

## AD-010 — 2026-11-07 — accepted — Google Tag Manager `GTM-WFD4LSPK` là tầng phân phối tag duy nhất (thay hardcode từng pixel)

- **Bối cảnh:** owner tự tạo GTM container và gửi snippet (tối 07-11, giữa lúc agent đang tạo GA4 property).
- **Quyết định:** site chỉ nạp GTM — vẫn **sau consent** (AD-002 giữ nguyên, GTM nạp tag đặt cookie). GA4 / Meta Pixel / OpenAI Pixel cấu hình thành **tag trong GTM**; 3 biến ID trực tiếp của AD-003 để TRỐNG để không đếm đôi (code vẫn giữ làm fallback). Loader dùng snippet chuẩn của GTM (`dataLayer.push({'gtm.start':…, event:'gtm.js'})` + `gtm.js?id=`) thay bản lai `gtag('js')` owner dán — tương đương nhưng đúng chuẩn; **bỏ** `<noscript><iframe ns.html>` vì không có JS thì không hỏi được consent.
- **Chuyển đổi:** ngoài gtag/fbq trực tiếp (AD-004), đẩy thêm `dataLayer.push({event:'sign_up', method:'onboarding'})` để GTM bắt bằng trigger Custom Event `sign_up`.
- **Bảo vệ dữ liệu trong GTM:** tag GA4 trong GTM phải tự đặt `page_location` không kèm query (thay cơ chế strip của AD-005 vốn chỉ áp cho gtag trực tiếp).
- **Known-limit:** CSP không có `'unsafe-eval'` → GTM Custom JavaScript Variables không chạy (dùng built-in variables/templates). Nền tảng mới thêm vào GTM mà host chưa có trong CSP sẽ bị chặn → phải bổ sung CSP + deploy.
- **Lý do:** owner tự quản lý tag trên GTM UI, không phụ thuộc deploy.
- **Ai quyết:** owner chọn GTM (cung cấp container); agent quyết cách tích hợp.
- **Liên quan:** ADR-193.

## AD-011 — 2026-11-07 — accepted — Staging KHÔNG gắn GTM; chỉ production đo lường

- **Quyết định:** `GTM_CONTAINER_ID` = `GTM-WFD4LSPK` chỉ ở block production của wrangler.jsonc; staging + local để trống.
- **Lý do:** traffic test không được lẫn vào số liệu quảng cáo thật; verify thẳng trên production (consent-gated nên chỉ người bấm Đồng ý mới bị đo).
- **Ai quyết:** agent.

## AD-012 — 2026-11-07 — accepted — GA4 dùng property owner TỰ TẠO; agent không tạo property mới

- **Bối cảnh:** agent đang chạy wizard tạo tài khoản GA4 "Việc Nhanh AI" (mới ở bước 2/5, chưa chấp nhận Terms) thì owner báo đã tạo sẵn property trên Google Analytics.
- **Quyết định:** huỷ wizard (đóng tab — chưa có tài khoản/property nào được tạo, không phát sinh bản trùng). Dùng property có sẵn của owner; Measurement ID (`G-…`) lấy từ property đó để cấu hình Google tag TRONG GTM (AD-010). Các lựa chọn cấu hình GA4 agent đề xuất trước đó (Google Signals tắt, retention 14 tháng, chỉ bật chia sẻ "Hỗ trợ kỹ thuật", múi giờ VN/VND) KHÔNG áp dụng tự động — sẽ đối chiếu lại trên property của owner, đổi gì thì ghi entry mới.
- **Ai quyết:** owner.

## AD-013 — 2026-11-07 — accepted — GA4 property của owner: `G-DFK5GZMTDP`; pixel cốt lõi chạy TRỰC TIẾP từ code, GTM chỉ chứa tag bổ sung (thay thế một phần AD-010)

- **Thông tin GA4 (owner tạo, AD-012):** tài khoản a415382122 › property p563146925 "Việc Nhanh AI" › web stream 16293433026 `https://viecnhanhai.com` › **Measurement ID `G-DFK5GZMTDP`**. Enhanced measurement đang BẬT (lượt xem trang, cuộn, click link ngoài, +4) — giữ mặc định.
- **Quyết định:** GA4 / Meta Pixel / OpenAI Pixel nạp TRỰC TIẾP từ `MarketingPixels.astro` qua biến wrangler production (`GA4_MEASUREMENT_ID`, `META_PIXEL_ID`, `OPENAI_ADS_PIXEL_ID`); GTM `GTM-WFD4LSPK` vẫn nạp (sau consent) để owner tự thêm tag KHÁC (Google Ads conversion/remarketing, TikTok…). Thay thế phần "cấu hình tag trong GTM, để trống ID trực tiếp" của AD-010.
- **Lý do:** (1) sự kiện chuyển đổi bắn chắc chắn — `gtag`/`fbq`/`oaiq` được dựng đồng bộ ngay khi consent, không đua với tốc độ tải GTM (tag trong GTM có thể chưa kịp nạp lúc trang welcome bắn sự kiện); (2) strip query string đã có sẵn trong code, còn trong GTM cần Custom JavaScript Variable mà CSP chặn (không `unsafe-eval`); (3) cấu hình qua UI GTM không kiểm chứng tự động được.
- **Quy tắc bắt buộc:** KHÔNG thêm tag GA4 / Meta Pixel / OpenAI Pixel vào container GTM — sẽ đếm đôi pageview + chuyển đổi. Event `dataLayer` `sign_up` vẫn được đẩy cho GTM dùng nếu cần (vd tag chuyển đổi Google Ads), nhưng không gắn tag GA4 event lên nó.
- **Ai quyết:** agent (trong phạm vi "hoàn thiện" owner giao); owner có thể đảo lại bằng entry mới.
- **Liên quan:** ADR-194.

## AD-014 — 2026-11-07 — accepted — GA4 key event `sign_up` (tạo "bằng mã")

- **Quyết định:** trong property p563146925 tạo sự kiện `sign_up`, đánh dấu **sự kiện chính** (key event), phương thức "Tạo bằng mã" — code đã bắn `gtag('event','sign_up',{method:'onboarding'})` sau onboarding (AD-004). Giữ nguyên 3 key event mẫu owner có sẵn (close_convert_lead, qualify_lead, purchase).
- **Lý do:** `sign_up` là chuyển đổi chính của funnel launch → dùng để tối ưu/nhập vào Google Ads.
- **Không đổi:** data retention (mặc định 2 tháng — đề xuất owner nâng 14 tháng nếu muốn so sánh nhiều tháng), Google Signals (không bật).
- **Ai quyết:** agent (theo AD-004).

## AD-015 — 2026-11-07 — accepted — Goal có phiên bản trước mọi campaign; cải tiến tham số theo iteration có kế hoạch

- **Quyết định (owner):** trước khi dựng campaign phải chốt Goal có phiên bản trong `docs/ads-goals.md` (G1 đang `draft`, chờ owner duyệt các trường MISSING). Sau đó cải tiến tham số quảng cáo liên tục theo iteration `G<n>.I<m>` — kế hoạch viết trước khi chạy, mỗi lần đổi một nhóm tham số, ngưỡng giữ/tắt/scale định sẵn, có kết luận. Đổi định nghĩa thành công = Goal phiên bản mới, không sửa phiên bản cũ.
- **Phạm vi hiện tại:** pixel/đo lường (GA4, Meta Pixel, OpenAI Pixel) là hạ tầng — được làm trước; CHƯA tạo campaign nào cho tới khi G1 `approved`.
- **Ai quyết:** owner ("trước khi setup ads campaigns, phải set version cho goal, sau đó liên tục cải tiến ads params, phải nhớ plan kỹ").

## AD-016 — 2026-11-07 — accepted — Kênh & ngân sách đợt đầu: Meta 200.000 VND + OpenAI (ChatGPT ads) 300.000 VND; KHÔNG chạy Google Ads

- **Quyết định (owner):** "ko chạy google ads, giờ chạy meta ads 200k vnd budget và openai ads 300k ads budget".
- **Hệ quả:** G1 (`docs/ads-goals.md`) điền trường Kênh = Meta + ChatGPT ads, Ngân sách = Meta 200k VND + OpenAI 300k VND. Google: chỉ giữ GA4 để đo (không chi tiền quảng cáo); CSP host Google Ads (ADR-193) để nguyên, không dùng.
- **Còn thiếu để G1 `approved`:** ngân sách theo ngày hay tổng đợt, thời gian chạy, mục tiêu tối ưu, đối tượng — hỏi owner ngay.

## AD-017 — 2026-11-07 — accepted — G1 approved: ngân sách TỔNG, chạy 2 tuần, 3 thành phố; phần còn lại owner giao agent plan

- **Owner chốt:** ngân sách là TỔNG cho đợt đầu (Meta 200.000 VND, OpenAI 300.000 VND); chạy **2 tuần**; thị trường **TP.HCM, Hà Nội, Đà Nẵng**; "plan đi bạn" → agent lập kế hoạch các tham số còn lại.
- **Agent quyết (giả thuyết G1.I1, owner có thể đảo bằng entry mới):**
  - Meta: objective Lưu lượng truy cập, tối ưu **lượt xem trang đích** (ngân sách nhỏ không đủ ~50 chuyển đổi/tuần để tối ưu đăng ký; pixel vẫn đo `CompleteRegistration` để tính CPA); tuổi 20–40; Advantage+ audience + vị trí quảng cáo Advantage+; 1 nhóm quảng cáo.
  - KPI G1 = thu **baseline** (CPA thật/kênh đối soát D1, CTR, chi phí/lượt xem trang đích); chưa đặt CPA mục tiêu — G2 đặt từ baseline.
  - Ngưỡng tắt: kênh nào chi ≥ 50% ngân sách mà 0 đăng ký (D1 + pixel) → tạm dừng, mở iteration mới đổi đúng 1 nhóm tham số (creative trước).
  - Checkpoint: D+3 (phân phối + tracking đúng), D+7 (kết thúc I1, quyết I2), D+14 (kết luận G1).
  - Link đích gắn UTM `utm_source=<meta|openai>&utm_medium=paid&utm_campaign=g1_launch&utm_content=<creative>`.
  - Ràng buộc: Meta có ngân sách tối thiểu/ngày — kiểm tra khi dựng; nếu 200k/14 ngày dưới mức tối thiểu sẽ báo owner chọn rút ngắn hay tăng ngân sách (không tự quyết).

## AD-018 — 2026-11-07 — accepted — Lịch chạy G1: bắt đầu sáng 08-11-2026, 2 tuần

- **Owner:** "ads sẽ chạy bắt đầu từ sáng ngày mai" + đã tự đăng nhập Meta Ads và OpenAI Ads trong browser cho agent thao tác.
- **Quyết định:** cả 2 campaign đặt lịch **bắt đầu 08-11-2026 07:00 (GMT+7)**, **kết thúc 21-11-2026 23:59** (14 ngày, AD-017). Dựng + duyệt tối 07-11 nhưng không chi tiền trước giờ bắt đầu.
- **Checkpoint theo G1:** D+3 = 11-11, D+7 = 15-11 (kết thúc I1, quyết I2), D+14 = 21-11 (kết luận G1).
- **Ai quyết:** owner (ngày bắt đầu); agent (giờ 07:00 + mốc checkpoint).

## AD-019 — 2026-11-07 — accepted — Meta Pixel `1304378565148666` + cài đặt quyền riêng tư (đóng AD-006 phần Meta)

- **Tạo:** tập dữ liệu web "Việc Nhanh AI (viecnhanhai.com)" trong tài khoản quảng cáo `285506799166131` (Events Manager) → **Pixel ID `1304378565148666`**. Tạo pixel = đồng ý Điều khoản Công cụ kinh doanh của Meta (bước bắt buộc, trong phạm vi owner giao "tạo giúp", AD-007). Không nhập URL kiểm tra trang web, không dùng tích hợp đối tác — code tự cài (ADR-194).
- **Cài đặt đã kiểm (giữ nguyên):** So khớp nâng cao tự động = **TẮT** (đúng đề xuất AD-006 — không gửi email/SĐT đã băm); Sự kiện tự động (theo dõi nút không cần mã) = TẮT (chỉ sự kiện tường minh: PageView + CompleteRegistration); Cookie bên thứ nhất = BẬT (chỉ chạy sau consent); "Tự động thêm chi tiết trang và sản phẩm" = BẬT (mặc định — chỉ metadata trang).
- **Ai quyết:** agent (kiểm tra theo AD-006).

## AD-020 — 2026-11-07 — accepted — Container GTM của owner ĐÃ có tag GA4 `G-DFK5GZMTDP`: chấp nhận, không đếm đôi; trang có tham số nhạy cảm không chạy pixel (cập nhật AD-005/AD-013)

- **Phát hiện (kiểm chứng trên production 07-11 23:55):** `gtm.js?id=GTM-WFD4LSPK` chứa Google tag `G-DFK5GZMTDP` (owner tự cấu hình — mâu thuẫn quy tắc "không thêm GA4 vào GTM" của AD-013 nhưng có trước quy tắc). Runtime Google gộp tag GTM + gtag.js cùng ID → **chỉ 1 hit `page_view`** (đã đếm), KHÔNG đếm đôi; nhưng cấu hình ghi đè `page_location` bỏ query của code bị bỏ qua → GA4 nhận URL đầy đủ. Meta Pixel cũng gửi URL đầy đủ (`dl`).
- **Quyết định:** giữ nguyên tag GA4 trong GTM (owner đã làm) + giữ loader gtag phía code (bảo đảm `gtag('event','sign_up')` luôn có hàm để gọi). Bảo vệ dữ liệu bằng cách **không chạy pixel/GTM trên trang có tham số `redirect` hoặc `token`** (ADR-196) — chặn tại nguồn cho mọi vendor. Tham số UTM vẫn đến GA4 bình thường qua URL.
- **Còn tuỳ chọn:** bật "che dữ liệu / redact URL query parameters" trong web stream GA4 như lớp bảo vệ thứ hai — chưa làm.
- **Ai quyết:** agent.

## AD-021 — 2026-11-08 — accepted — Ràng buộc ngân sách tối thiểu OpenAI Ads (đo trực tiếp trong Ads Manager) + campaign đề xuất đã chỉnh

- **Sự kiện (kiểm trong form "Edit campaign details" của ads.openai.com, 08-11 00:2x):** ngân sách TỔNG campaign tối thiểu **₫475.000**; ngân sách THEO NGÀY tối thiểu **₫120.000/ngày**; chọn "Campaign total" thì chiến lược giá chuyển sang **Manual bid** (gợi ý ₫19.000/click).
- **Hệ quả với G1:** 300.000 VND tổng (AD-016/017) **không đủ** chạy 2 tuần trên OpenAI: tổng < 475k; theo ngày 120k/ngày chỉ được ~2,5 ngày. Theo AD-017, agent KHÔNG tự quyết — hỏi owner chọn phương án.
- **Đã chỉnh trong bản nháp campaign (chưa lưu/chưa chạy):** vị trí = TP.HCM + Hà Nội + Đà Nẵng (bỏ toàn quốc); objective giữ Clicks.
- **Ai quyết:** dữ kiện nền tảng; lựa chọn ngân sách chờ owner.

## AD-022 — 2026-11-08 — accepted — Giữ tổng 500k + cả 2 kênh, RÚT NGẮN thời gian chạy (thay phần "2 tuần" của AD-017/AD-018)

- **Owner chọn** (sau AD-021): "500k, 2 kênh, rút ngắn".
- **Lịch + ngân sách mới:**
  - **OpenAI:** ngân sách THEO NGÀY ₫150.000 (sàn 120k) × 2 ngày = 300k — 08-11 07:00 → 09-11 23:59.
  - **Meta:** ngân sách TRỌN ĐỜI ₫200.000 cho 7 ngày (~28,5k/ngày) — 08-11 07:00 → 14-11 23:59. Tối ưu lượt xem trang đích nếu Meta cho phép ở mức này; nếu sàn LPV cao hơn → tối ưu lượt click liên kết (kiểm khi dựng, ghi entry).
- **G1:** KPI, chuyển đổi, ngân sách tổng KHÔNG đổi → vẫn G1 (không mở G2); chỉ điều chỉnh thời gian TRƯỚC khi chạy. Toàn bộ G1 = một iteration I1; không còn ngân sách cho I2 — sau 14-11 kết luận G1 rồi owner quyết G2.
- **Checkpoint mới:** 09-11 tối (OpenAI hết ngân sách → đọc kết quả), 11-11 (Meta D+3), 14-11 (Meta kết thúc → kết luận G1).

## AD-023 — 2026-11-08 — accepted — OpenAI: ngân sách theo ngày ₫120.000 (owner sửa trực tiếp trong console) → chạy 2,5 ngày để đúng trần 300k (thay phần "150k × 2 ngày" của AD-022)

- **Owner:** tự sửa ngân sách ngày thành 120k (= sàn) trong Ads Manager rồi giao agent làm tiếp.
- **Agent quyết lịch:** 300.000 ÷ 120.000 = 2,5 ngày → **08-11 07:00 → 10-11 19:00** (GMT+7), giữ đúng trần 300k của AD-016/022. Nếu Ads Manager không cho đặt giờ kết thúc → chọn ngày kết thúc 10-11 và theo dõi để tạm dừng khi chạm 300k.
- **Checkpoint OpenAI:** 10-11 tối (kết thúc) thay cho 09-11.

## AD-024 — 2026-11-08 — accepted — Tài khoản OpenAI Ads + campaign G1 (bản nháp đã chỉnh)

- **Tài khoản:** "Việc Nhanh AI" — `adacct_6aef5e7df0f0819097645fc4ebe2ba58`; Việt Nam · VND · UTC+07:00 (không đổi được sau khi tạo). Đồng ý Advertising Terms + Promo Terms + Advertising Tool Terms (bắt buộc, trong phạm vi owner giao "làm tiếp").
- **Campaign (từ "recommended campaign", đã chỉnh):** objective Clicks · vị trí TP.HCM + Hà Nội + Đà Nẵng (bỏ toàn quốc) · ngân sách ngày ₫120.000 (AD-023) · Autobid · URL `viecnhanhai.com/?utm_source=openai&utm_medium=paid&utm_campaign=g1_launch&utm_content=fit_score` · **Creative enhancement OFF** (AI tự viết lại + đăng không qua duyệt — owner ghét copy AI).
- **Creative:** tiêu đề "Từ tin tuyển dụng đến ngày làm việc chính thức" (H1 landing, 46/50) · mô tả "Chấm điểm phù hợp 0–100, dựng CV đúng từng JD." (nguyên văn hero, 46/52) · ảnh vuông 800×800 dựng từ `og.jpg` (đệm nền kem #F4F1EC) thay ảnh OpenAI tự cắt mất chữ. Logo doanh nghiệp tạm là ảnh OG (site chỉ có logo SVG) — follow-up.
- **Thanh toán:** chưa — cần owner tự nhập thẻ (OpenAI tạm giữ ₫240.000 xác thực, hoàn ~8 ngày); agent KHÔNG nhập thông tin thẻ.

## AD-025 — 2026-11-08 — accepted — OpenAI Pixel `EcGvwV5pV3JKBPaMGUWUfk` + campaign lưu lịch 08-11 07:00 → 10-11 19:00

- **Data source:** "Việc Nhanh AI — viecnhanhai.com" → **Pixel ID `EcGvwV5pV3JKBPaMGUWUfk`** (tab Conversions; snippet gốc của panel khớp loader ADR-194 trong code; Automatic advanced matching không bật trong flow tạo).
- **Campaign "Việc Nhanh AI campaign"** (Edit Campaign): lịch **Nov 8 2026 07:00 AM → Nov 10 2026 07:00 PM GMT+7** (đúng 2,5 ngày × 120k = 300k, AD-023); budget Daily ₫120.000; vị trí 3 thành phố; Clicks; Creative enhancement Off. Lưu thành công — bảng hiện `Serving … Nov 08 → Nov 10`. Trạng thái chung **Not serving** cho tới khi owner thêm thẻ (Ads cannot serve until billing) + account đang "We're reviewing your account".
- **Lưu ý nền tảng:** banner "Brex & Business mastercards are failing" — owner nên dùng thẻ issuer khác; OpenAI tạm giữ ₫240.000 khi thêm thẻ.
- **Còn dở:** tạo conversion event trong pixel (cần event `registration_completed` để báo cáo, pixel vẫn đo được ngay); Meta campaign G1.

## AD-026 — 2026-11-08 — accepted — OpenAI: owner đã thêm thẻ; campaign chờ giờ bắt đầu 07:00; không đuổi khuyến mãi 2 triệu

- **Kiểm tra 08-11 ~01:00:** banner "Billing setup required" + "We're reviewing your account" đã hết; campaign "Việc Nhanh AI campaign" = *Not serving — Campaign has not started* → đủ điều kiện chạy từ 08-11 07:00.
- **Khuyến mãi hiển thị:** "Spend ₫2,000,000 by Nov 21 → nhận ₫2,000,000 credit" — KHÔNG đổi ngân sách để đuổi khuyến mãi (owner chốt 300k OpenAI, AD-016/023); nếu muốn tận dụng = quyết định G2 của owner.
- **Xác minh doanh nghiệp (business verification):** OpenAI cho phép chạy khi chưa xong nhưng khuyên hoàn tất để tránh gián đoạn → việc của owner (cần giấy tờ doanh nghiệp), chưa làm.

## AD-027 — 2026-11-08 — accepted — Tạo Trang Facebook "Việc Nhanh AI" làm danh tính quảng cáo Meta

- **Bối cảnh:** tài khoản quảng cáo `285506799166131` đã có phương thức thanh toán nhưng CHƯA có Trang — Meta bắt buộc Trang để chạy quảng cáo.
- **Quyết định (owner chọn):** agent tạo Trang mới **"Việc Nhanh AI"**, owner (Facebook cá nhân, AD-008) là admin. Hạng mục: Dịch vụ việc làm. Tiểu sử: nguyên văn meta description của landing (không viết mới). Website: https://viecnhanhai.com. Ảnh đại diện = logo mark; ảnh bìa = og.jpg (thương hiệu sẵn có).
- **Ai quyết:** owner ("Tạo Trang mới").

## AD-028 — 2026-11-08 — accepted — Trang Facebook "Việc Nhanh AI" đã tạo + gắn vào tài khoản quảng cáo

- **Tạo (theo AD-027):** tên "Việc Nhanh AI" · hạng mục "Việc làm & nghề nghiệp" · tiểu sử 94/100 ký tự "Từ tin tuyển dụng đến ngày làm việc chính thức. Chấm điểm phù hợp 0–100, dựng CV đúng từng JD." (nguyên văn landing) · ảnh đại diện = logo mark trên nền kem (`viecnhanhai-avatar.png`, 720px, dựng từ `public/logo-mark.svg` qua ImageMagick density 3200).
- **Ghi chú vận hành:** hộp "Tạo Trang" của Meta không có `input[type=file]` và bỏ qua thả file giả lập → ảnh đại diện phải do owner tự chọn (owner chọn rồi bấm tạo luôn — nội dung đã điền đúng từ trước, không ảnh hưởng).
- **Kết quả:** "Xác nhận Trang Facebook — Đã xác nhận" + "Thêm phương thức thanh toán — Đã lưu" → tài khoản `285506799166131` hoàn tất thiết lập, sẵn sàng đăng campaign.

## AD-029 — 2026-11-08 — accepted — Meta ad set G1.I1: cấu hình thực tế + giới hạn tuổi của Advantage+ (cập nhật AD-017)

- **Campaign:** "G1.I1 — Traffic LPV — viecnhanhai — 08→14/11" · mục tiêu Lưu lượng truy cập · Đấu giá · thiết lập thủ công (không dùng "cài đặt đề xuất") · ngân sách cấp nhóm quảng cáo.
- **Ad set:** "G1.I1 — HCM+HN+ĐN — 20–40 — LPV" · đích đến Trang web · tối ưu **Tăng tối đa số lượt xem trang đích** (mức này Meta chấp nhận với 200k) · giá thầu mức cao nhất · **ngân sách TRỌN ĐỜI ₫200.000** (Meta mặc định đề xuất 7.000.000 → đã sửa; sàn Meta tính theo ngày ~207.632 khi để 08→15 07 ngày, hết cảnh báo sau khi đổi kết thúc 14-11) · lịch **08-11 07:00 → 14-11 23:59 GMT+7** · vị trí kiểm soát: TP.HCM + Hà Nội + Đà Nẵng (bỏ toàn quốc) · tuổi tối thiểu (kiểm soát cứng) **20**, bỏ "người không xác định tuổi trên WhatsApp".
- **Giới hạn nền tảng phát hiện:** với đối tượng Advantage+, "độ tuổi gợi ý" tối đa chỉ cho chọn **53–65+** (không chọn được 40) → đặt gợi ý **20–53** (gần ý định 20–40 nhất). Giữ Advantage+ (đúng plan AD-017, phù hợp ngân sách nhỏ để Meta tự học); tuổi chỉ là gợi ý nên Meta vẫn có thể phân phối ngoài dải. Quy mô ước tính 53,3–62,7 triệu.
- **Nếu G2 muốn cứng 20–40:** chuyển sang "tùy chọn đối tượng ban đầu" (tắt Advantage+ audience) — ghi thành iteration riêng.

## AD-030 — 2026-11-08 — accepted — OpenAI conversion event "Hoàn tất onboarding" đã tạo + gắn campaign

- **Tạo (owner tự thao tác theo hướng dẫn):** tên "Hoàn tất onboarding" · base event `registration_completed` · data source pixel `EcGvwV5pV3JKBPaMGUWUfk` · attribution mặc định 30 ngày click / 1 ngày view. Cột "Used by: 1 campaign" xác nhận đã gắn vào "Việc Nhanh AI campaign".
- **Code khớp:** panel "Conversion event code" OpenAI hiển thị `oaiq("measure","registration_completed",{type:"customer_action"})` — trùng nguyên văn lệnh site đã bắn sau onboarding (ADR-194, AD-004) → không cần sửa code.
- **OpenAI COMPLETE cho G1:** campaign (Clicks, 3 thành phố, 120k/ngày, 08-11 07:00 → 10-11 19:00) + pixel đo + conversion event + billing. Còn: business verification (owner làm sau, không chặn chạy).

## AD-031 — 2026-11-08 — accepted — Meta ad G1.I1 hoàn thiện: ảnh 1080 + copy tiếng Việt + identity trang; lỗi Trải nghiệm tức thì tự clear sau khi set Instagram identity

- **Ad "G1.I1 — fit_score — ảnh vuông":** ảnh = `viecnhanhai-quang-cao-1080.jpg` (1080×1080, owner tải qua hộp chọn file — upload tự động bị Meta chặn); Meta AI tự sinh crop 9:16 + 1.91:1; văn bản chính (giới hạn 125 hiển thị): "Việc làm freelance & full-time đồng bộ mỗi ngày. Chấm điểm phù hợp 0–100, CV đúng từng JD, luyện phỏng vấn cùng AI."; tiêu đề "Từ tin tuyển dụng đến ngày làm việc chính thức"; CTA **Đăng ký ngay**; identity Instagram/Threads/WhatsApp = Dùng Trang Facebook.
- **BỎ TẤT CẢ điểm Meta AI trong wizard nội dung** (Tạo hình ảnh Advantage+ + 4 điểm cải thiện: lớp phủ/chỉnh ảnh/cải thiện văn bản/cải thiện CTA) — owner cấm AI slop (nhất quán AD-024).
- **Khám phá quan trọng:** lỗi #2131024 "Thiếu Trải nghiệm tức thì" ở Traffic+LPV **tự clear** sau khi đặt Instagram identity = "Dùng Trang Facebook" + ảnh đã gắn — KHÔNG cần tạo Instant Experience, KHÔNG cần đổi sang manual placements. Advantage+ placements giữ nguyên (đúng AD-017). Wizard Trải nghiệm tức thì đã mở nhưng bị bỏ giữa chừng (không lưu gì).
- **Trạng thái cuối (rà trước khi Đăng):** 0 lỗi validation; chỉ còn 2 đề xuất tối ưu điểm (không chặn). Draft gồm campaign + adset + ad chờ "Xem lại và đăng (3)".
- **Ai quyết:** agent; ĐĂNG chờ owner duyệt (chi tiền).

## AD-032 — 2026-11-08 — accepted — Meta campaign G1.I1 ĐÃ ĐĂNG — đang xét duyệt; chốt Trải nghiệm tức thì

- **Đăng thành công 08-11 ~02:00:** ad "G1.I1 — fit_score — ảnh vuông" = **Đang được xét duyệt** (Meta duyệt thường vài phút → vài giờ). Chi tiền bắt đầu 07:00 hôm nay theo lịch adset nếu duyệt xong.
- **Trải nghiệm tức thì (đóng lỗi #2131024):** bắt buộc với Traffic+LPV + Advantage+ placements (lỗi tái xuất sau mỗi lần Đăng, "Hoàn tất mọi trường bắt buộc" ở adset không tính). Đã tạo IE qua quick-fix "Chỉnh sửa" → mẫu **"Kể chuyện"**: bìa = ảnh 1080 + văn bản "Việc Nhanh AI — chấm điểm phù hợp 0–100, dựng CV đúng từng JD."; card 2 = cùng ảnh (thay stock); Lưu → đích đến tự chuyển sang "Trải nghiệm tức thì" → Đăng OK.
- **Gotcha Meta Ads Manager:** IE builder tự đóng khi gõ Ctrl+A (SPA); sửa text an toàn bằng Playwright `fill({force:true})` theo index trong `getByRole("textbox")` (15 textbox gồm cả header section thu gọn — dò value tìm ô đúng); nút "Đăng" trong editor hiện enabled nhưng thực sự publish phải qua dialog "Xác nhận" và có thể báo lỗi row-level.
- **Điểm chiến dịch 78/100** (2 đề xuất — không chặn): bật Advantage+ cho 1 quảng cáo (+12), hiển thị thêm (+10) — cân nhắc ở G2.
- **G1.I1 FINAL:** Meta (200k, 08→14-11) + OpenAI (120k/ngày, 08 07:00 → 10 19:00) đều đã ĐĂNG. Checkpoint: 10-11 tối (OpenAI kết thúc), 11-11 (Meta D+3), 14-11 (Meta kết thúc → kết luận G1).
