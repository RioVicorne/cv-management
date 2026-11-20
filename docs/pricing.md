# Pricing có phiên bản — phân tích chi phí AI & thiết kế gói follow-up credit (versioned)

> **Quy tắc (owner):** bản pricing chỉ có hiệu lực khi ở trạng thái `approved` trong file này. Đổi cấu trúc gói / đơn giá / quy tắc credit = **phiên bản mới** `P<n+1>`, không sửa phiên bản cũ. Quyết định kèm code (gating, thanh toán) vẫn cần ADR riêng trong `docs/decisions.md`. Số liệu thiếu ghi `MISSING`, không tự ước lượng.

## Cách dùng

- **Phiên bản `P<n>`** — định nghĩa: đơn vị bán, cấu trúc gói, giá, quy tắc trừ credit. Trạng thái: `draft` → `approved` (owner duyệt) → `active` → `retired`.
- Bảng chi phí trong file này là **cơ sở định sàn/trần budget**, KHÔNG phải công thức đặt giá bán (xem §3.4).
- Phiên bản đầu: **P1 — draft (2026-11-08)**, nội dung ở §2–§3.

---

## 1. Tổng kê tính năng AI (kiểm kê từ code + số đo thật)

**Kiểm kê bằng grep `chatJson(` (src/lib/llm/client.ts:144 — cổng duy nhất gọi LLM):** đúng **6 task module** gọi LLM — `extract-profile`, `match-jobs`, `generate-roadmap`, `tailor-cv`, `generate-interview-plan`, `generate-interview-coach` — tương ứng **7 điểm trigger user-facing** (extract có 2 entry: `POST /api/cv` và `POST /api/wallet/import`).

**Không dùng LLM** (xác nhận bằng code, miễn phí về chi phí AI): Career assessment (rules-first, `src/lib/assessment/engine.ts`), onboarding 4 field (chỉ auto-click match sau khi xong), board/kanban CRUD, mọi trang đọc dữ liệu.

### 1.1. Bảng 6 task — trigger, model, hạn mức hiện tại

| # | Task | Trigger user (endpoint) | Tier → model CẤU HÌNH | Model THẬT đo được | maxTokens | Cache / hạn mức hiện tại |
|---|------|--------------------------|------------------------|--------------------|-----------|---------------------------|
| 1 | match | "Chạy đối chiếu" `/api/match` + MCP `run_match` (dùng chung bucket) | bulk, `LLM_MODEL_MATCH=auto/chat` | `gpt-reserve` (20/24 lượt ok), `gpt-6-luna` (4/24) | 3072/call, ≤10 việc/run | TTL match 7 ngày; 3 run/15p; 20 credits/run sau lần đầu free (ADR-189) |
| 2 | extract | Upload CV `/api/cv` · import `/api/wallet/import` | bulk, `auto/chat` | **KHÔNG có số đo** (0 dòng ok — xem 1.2) | 4096 | Không cache; 5/15p mỗi entry |
| 3 | roadmap | "Lộ trình học" `/api/roadmap/:matchId` | bulk, `auto/chat` | `gpt-reserve` (n=1) | 4096 | TTL 7 ngày; 5/15p; bỏ qua nếu không có skill thiếu |
| 4 | plan | "Tạo lộ trình" `/api/applications/:id/plan` | bulk, `auto/chat` | `gpt-reserve` (n=4) | 3000 | 1 lần/application (force mới được); 10/15p |
| 5 | coach | "Chiến lược phỏng vấn" `/api/applications/:id/coach` | bulk, model mặc định provider | `gpt-reserve` (n=15) | 6000 | TTL 7 ngày theo input-hash; 10/15p |
| 6 | tailor | "Tạo CV tối ưu" `/api/tailor` — **tier premium duy nhất** | premium, `PREMIUM_LLM_MODEL=codex` | `gpt-5.6-luna` (n=2) | 8192 | Reuse 24h theo input-hash; 5 lần THÀNH CÔNG/tháng; 10/15p |

**Model thật sau gateway (trả lời câu hỏi còn hở):** cột `model` trong `llm_usage` ghi model thật từ response khi call thành công (`client.ts:178`) — đo được `gpt-reserve`, `gpt-6-luna`, `gpt-5.6-luna`. Khi call THẤT BẠI, code ghi model đã yêu cầu (`client.ts:233`) nên thấy alias `auto/chat` — alias KHÔNG tự resolve trên dòng fail. Kết luận: gateway đang resolve alias ra model pool nội bộ, **không có model công khai nào mang các tên trên** → không có giá niêm yết, phải dùng bảng fallback nội bộ và đối chiếu hóa đơn gateway (đề xuất ở §4, §5).

### 1.2. Số đo thật từ `llm_usage`

| Nguồn | Số dòng | Thời gian | Ghi chú |
|---|---|---|---|
| **D1 staging (remote)** | 6 (không cache) | 2026-11-01 06:55–07:01 | 100% `plan` THẤT BẠI (http_error, tokens NULL) — trùng cửa sổ sự cố gateway 401 ngày 01-11 |
| **D1 production (remote)** | 20 | — | 100% `match` THẤT BẠI (tokens NULL) — thời kỳ prod thiếu LLM keys |
| **D1 local dev (miniflare)** | 197 (không cache) + 1 cache-hit, 4 users | 2026-10-31 → 2026-11-07 | Nguồn **duy nhất** có dòng ok kèm token — mọi số đo dưới đây lấy từ đây |

⚠️ **Độ tin cậy:** remote chưa có dòng thành công nào (sản phẩm chưa có người dùng thật) → số đo local dev là tốt nhất có được, cỡ mẫu nhỏ, mang tính tham chiếu chứ không đại diện prod. Sau launch phải đo lại (§5).

### 1.3. Token đo được (chỉ dòng `ok`, có token) & chi phí mỗi call

| Task | n | avg in/out | p95 in/out | Chi phí/call — fallback nội bộ ($0.5/$1.5) | Chi phí/call — giá Gemini 2.5 Flash niêm yết ($0.30/$2.50)* |
|---|---|---|---|---|---|
| match (1 việc) | 24 | 1.374 / 673 | 1.565 / 1.356 | **$0,0017 (~43đ)** | $0,0021 (~53đ) |
| coach | 15 | 2.176 / 3.349 | 2.282 / 3.590 | **$0,0061 (~155đ)** | $0,0090 (~230đ) |
| plan | 4 | 1.104 / 1.086 | 1.125 / 1.191 | **$0,0022 (~56đ)** | $0,0030 (~78đ) |
| roadmap | 1 ⚠️ | 961 / 2.824 | (=avg) | $0,0047 (~120đ) | $0,0073 (~185đ) |
| tailor | 2 ⚠️ | 3.312 / 3.850 | 3.719 / 4.106 | **$0,0074 (~190đ)** | không áp dụng (premium) |
| extract | 0 ⚠️ | ước tính code: ~2.000–4.500 / ~1.000–3.000 | — | ~$0,0025–0.0068 (~65–170đ) | ~$0,0018–0.009 |

(*) Cột Gemini niêm yết là kịch bản **nếu** gateway route bulk về Gemini 2.5 Flash; hiện thực tế các dòng ok đều chạy qua model pool gateway (gpt-reserve…) → cột fallback mới là số áp dụng. Lưu ý: fallback $1,5/1M output **thấp hơn** giá Gemini niêm yết $2,50 → với task nhiều output (coach), fallback KHÔNG còn bảo thủ như comment trong `usage.ts` — xem rủi ro §5.

⚠️ roadmap (n=1), tailor (n=2), extract (n=0): **chưa đủ mẫu tin cậy** — dùng ước tính code + fallback, đo lại sau launch.

**Thinking tokens:** `client.ts:176` lấy `completion_tokens` — chuẩn OpenAI-compatible nên **đã gồm reasoning tokens**; giá output của Gemini cũng tính thinking vào output. Số `tokens_out` trên dùng để tính tiền là đúng nguyên tắc. Bằng chứng reasoning có thật: dòng `gpt-5.6-luna` match fail có `tokens_out` tới 6.778 (đốt thinking mà trả JSON hỏng).

**Chi phí "đốt" vào call rác (retry/waste):** 24 call thất bại CHẤT LƯỢNG (schema_error/fabrication) vẫn tốn token thật (coach 11, match 11, tailor 2 — tổng ~47k token in + ~76k token out ≈ bằng 60–90% khối lượng token của các dòng ok). Tỉ lệ attempt thành công cả kỳ đo: 46/197 ≈ **23%** (bị kéo thấp bởi key Gemini/Groq chết cục bộ + sự cố gateway 401 — không đại diện prod, nhưng cho thấy **hệ số retry an toàn ≈ 1,5–1,9×** chi phí call thành công).

**Tổng chi tiêu thật 8 ngày dev (cả fail):** ~$0,30 ≈ 7.600đ (fallback) — budget $50/tháng hiện chưa bị pressure.

### 1.4. Các con số tổng hợp dùng cho pricing

| Chỉ số | Giá trị | Cách tính |
|---|---|---|
| 1 run match (10 việc) | ~$0,017 (~430đ) thường · ~$0,028 p95 | 10 × chi phí match/call |
| **1 bundle follow-up** (match 1 việc + tailor + plan + coach) | **~$0,020 (~500đ) p95** | p95 từng task cộng lại |
| 1 bundle + roadmap | ~$0,024 (~620đ) p95 | |
| **1 bundle worst-case** | **~$0,046 (~1.200đ)** | p95 × hệ số retry 1,9 |
| User nặng/tháng (dùng cạn hạn mức hiện tại: 20 run match + 5 tailor + ~15 coach + ~10 plan + ~15 roadmap + ~10 extract) | ~$0,6 thường · ~$0,9 kể retry | từ bảng 1.3 |
| User điển hình/tháng | ~$0,05–0,15 | ước tình 10–25% hạn mức |
| Budget $50/tháng chịu được | **~55–83 user nặng** · ~330–1.000 user điển hình | $50 ÷ chi phí/user |

---

## 2. P1 — Định nghĩa đơn vị bán & quy tắc trừ credit (draft)

**Đơn vị bán: "1 follow-up credit = theo đuổi 1 việc"** — bán theo việc theo đuổi, KHÔNG bán theo lượt tạo CV. ~~(SUPERSEDED 2026-11-20 bởi ADR-285: đơn vị bán giờ là "1 credit = 1 lần chạy AI" — mọi tính năng AI trừ 1 credit, tạo lại tốn thêm; giá gói giữ nguyên 99k/199k)~~

| # | Quy tắc | Định nghĩa |
|---|---|---|
| 1 | **Khi nào trừ credit** | Match để KHÁM PHÁ miễn phí (giữ nguyên hệ thống 20 match-credits + 3 run/15p hiện có — chi phí/run thấp, xem 1.4). Credit follow-up chỉ bị trừ khi user **bắt đầu theo đuổi việc đó**: lần đầu bật tính năng tốn chi phí cao (Tailor CV) cho việc đó. Thêm việc vào board thủ công KHÔNG trừ credit. |
| 2 | **Bao gồm trong 1 credit** | 1 tailor + 1 plan + 1 coach + roadmap (nếu có skill thiếu) + match re-score việc đó trong vòng hiệu lực. Mỗi tính năng regenerate tối đa **2 lần** (lỗi hệ thống/hỏng kết quả thì không tính). |
| 3 | **Thời hạn** | 30 ngày kể từ lúc trừ credit; hết hạn việc vẫn xem được kết quả đã tạo, chỉ không generate thêm. |
| 4 | **Tin gỡ/đăng lại** | Khớp việc theo `source_url` (+ hash tương tự khi normalize); việc trùng đã từng theo đuổi trong 30 ngày → KHÔNG trừ credit mới. Việc tin đã gỡ: user giữ kết quả đã tạo, không hoàn credit (chi phí đã xảy ra). |
| 5 | **Extract CV** | Nằm NGOÀI bundle — miễn phí, giữ rate limit 5/15p hiện có. |
| 6 | **Board thủ công** | Miễn phí vô hạn (không gọi LLM). |

### 2.1. Chống lạm dụng gói Free & chi phí tối đa 1 tài khoản free

Cơ chế hiện có: email verify bắt buộc lúc đăng ký. **Đề xuất bổ sung khi triển khai** (chưa làm): giới hạn credit free theo thiết bị/fingerprint ở tầng rate-limit, và/hoặc xác minh SĐP (OTP) trước khi nhận credit free thứ 2 trở đi.

Chi phí tối đa 1 tài khoản free dùng cạn (P1: **3 credit free** + 20 match-credits discovery + extract):

| Khoản | Thường | Worst-case |
|---|---|---|
| 20 run match discovery | 20 × 430đ = 8.600đ | ×1,9 ≈ 16.400đ |
| 3 bundle follow-up | 3 × 620đ = 1.860đ | 3 × 1.200đ = 3.600đ |
| ~5 extract | ~575đ | ~1.100đ |
| **Tổng max/tài khoản** | **~11.000đ** | **~21.000đ** |

Giảm thiệt thực tế: match TTL 7 ngày + bỏ qua việc đã chấm (`filterRecentlyMatched`) → discovery chỉ tốn tiền cho việc MỚI vào pool; đa số tài khoản spam không dùng cạn.

---

## 3. P1 — Đề xuất cấu trúc gói & biên lợi nhuận (draft)

### 3.1. Phương án khuyến nghị: Free + credit packs mua lẻ

| Gói | Giá bán | Nội dung |
|---|---|---|
| **Free** | 0đ | 3 follow-up credit + 20 match-credit khám phá (lần đầu free giữ nguyên ADR-189) + board thủ công vô hạn + extract CV miễn phí |
| **Pack +10 việc** | 49.000đ hoặc 99.000đ (chờ owner chọn, xem 3.2) | +10 follow-up credit, không thời hạn pack (mỗi credit 30 ngày khi kích hoạt) |
| **Pack +25 việc** | 99.000đ hoặc 199.000đ | +25 follow-up credit |

### 3.2. Bảng biên gộp từng gói

Giả định (chi tiết §6): phí cổng thanh toán 2%, giá CHƯA gồm VAT, chi phí credit = 600đ/việc (thường, đủ roadmap, p95) và 1.200đ/việc (worst-case có retry), gateway self-host không tốn thêm tiền vận hành.

| Gói | Giá bán | Ròng sau cổng | Chi phí thường | Biên gộp (thường) | Chi phí worst | Biên gộp (worst) |
|---|---|---|---|---|---|---|
| +10 việc | 49.000đ | 48.020đ | 6.000đ | 42.020đ (87,5%) — **×8,0** | 12.000đ | 36.020đ (75,0%) — **×4,0** |
| +10 việc | 99.000đ | 97.020đ | 6.000đ | 91.020đ (93,8%) — **×16,2** | 12.000đ | 85.020đ (87,6%) — **×8,1** |
| +25 việc | 99.000đ | 97.020đ | 15.000đ | 82.020đ (84,5%) — **×6,5** | 30.000đ | 67.020đ (69,1%) — **×3,2** |
| +25 việc | 199.000đ | 195.020đ | 15.000đ | 180.020đ (92,3%) — **×13,0** | 30.000đ | 165.020đ (84,6%) — **×6,6** |

**Phân bổ chi phí user free** (giả định 10 tài khoản free : 1 paying, dùng trung bình 30% hạn mức free): ~10 × 3.300đ ≈ 33.000đ trên mỗi user trả tiền — **nguy hiểm ở gói 49k** (ròng 48k − 33k chia lại ≈ chỉ còn ~15k), an toàn ở gói 99k+. Đây là lý do đề xuất packs khởi điểm **99k/199k**, hoặc giữ 49k nhưng kèm xác minh SĐP để chặn clone tài khoản.

### 3.3. So sánh: subscription tháng nạp credit

| Gói sub | Giá | Nạp/tháng | Chi phí worst nếu dùng cạn | Nhận xét |
|---|---|---|---|---|
| Pro tháng | 99.000đ | 30 credit + discovery không giới hạn | 30 × 1.200 = 36.000đ (ròng 97k → biên 63%) | Doanh thu lặp; nhưng "dùng cạn" hiếm — biên thực tế cao hơn; cần đo churn |

Khuyến nghị: khởi điểm credit packs (đơn giản, tận dụng được `users.match_credits`), thêm subscription ở P2 nếu có tín hiệu user nặng quay lại.

### 3.4. Lưu ý định giá

Chi phí LLM mỗi user rất nhỏ (bảng 1.4) nên bảng chi phí ở đây chủ yếu để xác định **mức sàn** (worst-case ~1.200đ/việc → giá bán không nên dưới ~4.000đ/việc) và **trần budget** ($50/tháng cần nâng ngay khi có paying user — §5). Giá bán cuối cần dựa thêm vào: mức người dùng sẵn sàng trả và giá các công cụ CV tương tự trong nước — **cả hai đang MISSING** (chưa khảo sát). Không chốt giá chỉ dựa vào biên tính từ chi phí.

---

## 4. Delta so với hệ thống hiện tại (CHƯA làm — liệt kê để triển khai sau duyệt)

> **Cập nhật 2026-11-08 (sau khi code ADR-197/198):** mục 1, 2 và 4 ĐÃ triển khai xong về hạ tầng — xem ghi chú từng mục. P1 vẫn giữ trạng thái **draft** (giá chưa duyệt); nút mua đang ẨN (`BILLING_ENABLED=false`).

1. **`match_credits` (20, trừ 1/run 10 việc — ADR-189, `src/lib/credits.ts`)** → tách thành 2 loại: match-credit khám phá (giữ nguyên) + follow-up credit (bảng P1); cần migration + ADR mới. → **DONE 2026-11-08: migration 0022 + ADR-197** (`users.followup_credits` default 3 + `followup_tickets` 30 ngày, gate tailor/roadmap/plan/coach/rescore).
2. **Tailor quota 5/tháng (`quota.ts:58`)** → gắn vào bundle: mỗi credit 1 tailor (+2 regenerate), bỏ quota tháng riêng. → **DONE 2026-11-08 (ADR-197)**: route tailor đổi sang vé việc, quota tháng gỡ (hàm giữ làm API surface, env deprecated).
3. **`MODEL_PRICES` (`usage.ts:27`)** cập nhật: thêm giá `gpt-reserve`/`gpt-*-luna` khi có hóa đơn gateway; sửa giá `gemini-2.5-flash` $0.15/$0.60 → $0.30/$2.50 (giá niêm yết 08-11-2026); cân nhắc nâng FALLBACK output $1.5 → $2.5.
4. **Thanh toán + trang `/pricing`**: chưa tồn tại — cần chọn cổng (VNPay/chuyển khoản + đối soát thủ công) và ADR riêng. → **DONE 2026-11-08: SePay webhook + QR VietQR (ADR-198)** — STK BIDV cá nhân đã kết nối API, đối soát 3 điều kiện tự động + admin duyệt tay; trang /pricing công khai nhưng nút mua ẨN chờ duyệt giá; giá placeholder trong wrangler vars `SEPAY_PACK_10_VND=99000` / `SEPAY_PACK_25_VND=199000` là cấu hình kỹ thuật, KHÔNG phải quyết định giá (mở bán = duyệt giá → phiên bản mới của file này → đổi vars + `BILLING_ENABLED=true`).
5. Mọi thay đổi gating cần ADR mới (quy tắc file này); doc này không tự động thay đổi hành vi hệ thống.

## 5. Rủi ro / vận hành

- **Budget $50/tháng phải nâng khi có paying user** — ước tính §1.4: chỉ ~55–83 user nặng; đã thu tiền mà bị chặn `llm_budget_exhausted` là sự cố bán hàng.
- **Gateway `llm.khoa.engineer` = single point of failure** — "domain chết thì TOÀN BỘ tính năng AI chết" (`docs/runbook-domain-migration.md:19,46`); gateway đang ngoài account Cloudflare chính, chưa có kế hoạch chuyển `llm.viecnhanhai.com`.
- **Thiếu giá trong MODEL_PRICES cho model thật** (gpt-reserve, gpt-6-luna, gpt-5.6-luna) → budget guard đang đo bằng fallback; cần đối chiếu hóa đơn gateway lần đầu (tiêu chí nghiệm thu đã ghi trong `usage.ts:24-25`).
- **Chi phí thật phụ thuộc model gateway chọn** — alias `auto/chat` có thể đổi model pool bất kỳ lúc nào; giá fallback có thể thấp hơn giá niêm yết phần output (gemini $2,50 > $1,50).
- **Dữ liệu đo chưa đại diện** — mọi số đo từ local dev, n nhỏ (roadmap 1, tailor 2, extract 0); remote 0 dòng ok. Đo lại sau 2 tuần có người dùng thật, cập nhật bảng 1.3 như phiên bản mới của file này (không sửa số cũ, ghi chú nguồn).
- **Tỉ lệ chuyển đổi + phí thanh toán chưa đo** — phân bổ free:paying 10:1 và phí cổng 2% là giả định; sai lệch lớn sẽ đổi kết luận §3.2.

## 6. Giả định và nguồn

| Mục | Giá trị dùng | Nguồn / ngày tra |
|---|---|---|
| Tỉ giá USD/VND | 25.500đ | Wise/Xe ~25.400–25.600, tra 2026-11-08 |
| Gemini 2.5 Flash niêm yết | $0.30 in / $2.50 out mỗi 1M (output gồm thinking) | aistudio.google.com/docs/pricing, tra 2026-11-08 |
| GLM-4.6 (tham chiếu, chưa dùng thật) | Router $0.60/$2.20 (khớp MODEL_PRICES) · trực tiếp z.ai ~$0.43/$1.75 (CHƯA kiểm chứng trực tiếp) | kết quả tìm kiếm 2026-11-08, z.ai |
| Bảng fallback nội bộ | $0.5 in / $1.5 out mỗi 1M | `src/lib/llm/usage.ts:35` |
| Số token đo | local dev D1 miniflare, 197 dòng không cache, 31-10 → 07-11, 4 users; p95 = phân vị thứ 95 từng task (dòng ok) | truy vấn SELECT read-only 2026-11-08 |
| Remote staging/prod | 6 + 20 dòng, 100% fail, tokens NULL | SELECT read-only 2026-11-08 |
| Phí cổng thanh toán | 2% (giả định VNPay/QR; chuyển khoản thủ công 0% phí nhưng tốn vận hành) | giả định |
| VAT | giá bán CHƯA gồm (chưa đăng ký hóa đơn) | giả định |
| Tỉ lệ free:paying | 10:1, free dùng 30% hạn mức | giả định |
| Hệ số retry | worst-case từng credit: 1,9× (24 call rác / 46 call ok kỳ đo) · tổng hợp tháng user nặng: 1,5× (không phải mọi call đều rác) | tính từ llm_usage local |
| Willingness-to-pay, giá đối thủ trong nước | MISSING | chưa khảo sát |
