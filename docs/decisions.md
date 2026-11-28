# CV-Match — Decision Log (ADR)

> **Quy tắc bắt buộc (xem `AGENTS.md`):** mọi thay đổi quyết định kiến trúc/sản phẩm trong quá trình phát triển phải tạo ADR entry ngay tại thời điểm quyết định, trong cùng commit với thay đổi code liên quan (nếu có). ADR đã ghi thì không sửa nội dung — nếu bị đảo ngược thì tạo ADR mới đánh dấu "supersedes ADR-xxx".

Format: **ADR-nnn** — Ngày — Trạng thái (accepted / superseded) — Bối cảnh — Quyết định — Phương án đã loại — Hệ quả.

---

## ADR-001 — 2026-10-17 — accepted — Nguồn dữ liệu việc làm của MVP: bỏ Upwork

**Bối cảnh:** Ý tưởng gốc là "thu thập data từ các công ty", user đề xuất kết nối trực tiếp Upwork, vLance hoặc các nguồn freelance có data public. Kiểm chứng thực tế (17/10/2026): Upwork ngừng RSS từ 20/08/2024 và khóa job-search API phía sau chương trình partner phải duyệt; vLance không có API công khai; Freelancer.com có API chính thức miễn phí; RemoteOK/Remotive có API public.

**Quyết định:** MVP dùng multi-adapter: (1) Freelancer.com API chính thức (OAuth2 client credentials), (2) vLance crawler best-effort (tôn trọng robots.txt, rate limit), (3) RemoteOK + Remotive public API, (4) import thủ công JSON/CSV. **Upwork bỏ khỏi MVP.**

**Phương án đã loại:** crawler Upwork trực tiếp (vi phạm ToS, Cloudflare chặn mạnh, rủi ro ban IP/tài khoản); aggregator bên thứ 3 như Vollna (có phí, phụ thuộc ngoài); chỉ dùng 1 nguồn duy nhất (giảm giá trị matching).

**Hệ quả:** kiến trúc adapter phải mở để gắn Upwork sau (partner API hoặc aggregator); hệ thống phải chịu nguồn lỗi độc lập; cần schema chuẩn hóa `NormalizedJob` ngay từ đầu.

---

## ADR-002 — 2026-10-17 — accepted — Dùng LLM API cho toàn bộ phần "thông minh"

**Bối cảnh:** Cần parse CV tiếng Việt, đối chiếu với JD, sinh lộ trình học và viết lại CV — các tác vụ ngôn ngữ phi cấu trúc. User chọn phương án LLM API thay vì embedding/keyword thuần.

**Quyết định:** LLM API provider-agnostic (GLM/Z.ai OpenAI-compatible, OpenAI, Claude) qua lớp adapter riêng `src/lib/llm/`; structured output ép bằng zod schema; prefilter bằng SQL trước khi gọi LLM để kiểm soát chi phí.

**Phương án đã loại:** embedding + NER local (miễn phí nhưng yếu với tiếng Việt, phải tự hạ tầng model); keyword matching thuần (kém chất lượng); hybrid LLM+embedding (để sau khi cần scale).

**Hệ quả:** phụ thuộc API key và chi phí token → phải có cache kết quả match, giới hạn số job mỗi lần chạy; model/base URL cấu hình qua secrets/vars, không hardcode provider.

---

## ADR-003 — 2026-10-17 — accepted — Stack: Astro SSR trên Cloudflare Workers + D1 + R2

**Bối cảnh:** User chọn Astro, sau đó yêu cầu dùng Cloudflare stacks (Workers, R2, D1) và viết IaC wrangler cho staging/production.

**Quyết định:** Astro 5 SSR với adapter `@astrojs/cloudflare` chạy trên Workers (`nodejs_compat`); D1 là database chính; R2 lưu file CV gốc + file xuất ra; Tailwind CSS + React islands cho phần tương tác.

**Phương án đã loại:** Node.js server truyền thống (user muốn Cloudflare); Next.js (không khớp lựa chọn Astro); client-side thuần (không làm được crawler/LLM an toàn trên browser).

**Hệ quả:** mọi code phải tương thích runtime Workers (không dùng API Node thuần như `fs`, child process); parse PDF/DOCX phải dùng thư viện edge-compatible (unpdf, mammoth); PDF server-side bằng headless browser KHÔNG chạy được trên Workers thường (cần Browser Rendering, gói Paid) → MVP xuất PDF bằng client-side print.

---

## ADR-004 — 2026-10-17 — accepted — IaC: wrangler.jsonc với 2 môi trường staging/production

**Bối cảnh:** User yêu cầu viết IaC wrangler json cho cả staging và production.

**Quyết định:** `wrangler.jsonc` cho app chính và `wrangler.ingest.jsonc` cho cron ingest worker; mỗi file khai báo `env.staging` + `env.production` với worker name, D1 database, R2 bucket, cron trigger, vars riêng; secrets set qua `wrangler secret put` theo env, repo chỉ chứa `.dev.vars.example`.

**Phương án đã loại:** Terraform (nặng so với nhu cầu, wrangler là công cụ chính thức); 1 file config duy nhất không phân env (dễ nhầm lẫn staging/prod).

**Hệ quả:** lệnh deploy/migrations/secret luôn phải chỉ định `--env staging` hoặc `--env production`; database id/bucket name thật được tạo bằng `wrangler d1 create` / `wrangler r2 bucket create` rồi điền vào config.

---

## ADR-005 — 2026-10-17 — accepted — Đầu ra cuối: CV đã tối ưu theo từng vị trí, xuất PDF

**Bối cảnh:** "Xuất ra CV" có thể hiểu nhiều cách; user xác nhận là CV được viết lại/tối ưu theo từng vị trí (không phải CV gốc với template đẹp, không phải báo cáo phân tích).

**Quyết định:** LLM viết lại CV dựa trên profile đã extract + JD của job được chọn, nhấn mạnh phần liên quan, chèn từ khóa JD tự nhiên, **không bịa thông tin**; render template A4 print-CSS; MVP xuất PDF bằng print dialog của trình duyệt.

**Phương án đã loại:** CV gốc + template (không đúng yêu cầu); báo cáo career plan (chỉ là tính năng phụ F4); PDF server-side bằng Browser Rendering (cần Workers Paid — nâng cấp sau).

**Hệ quả:** prompt LLM phải có ràng buộc chống bịa; template phải in chuẩn A4, font hỗ trợ tiếng Việt; cần ít nhất 1 template, mở rộng sau.

---

## ADR-006 — 2026-10-17 — accepted — Auth: anonymous session cookie → Google OAuth login

> **Cập nhật:** phần thư viện `arctic` đã bị thay bằng OAuth flow tự viết (ADR-008); phạm vi "Google-only, không email/password" đã được mở rộng thành Google + GitHub + email (ADR-016). Trạng thái hiện hành xem tại hai ADR đó.

**Bối cảnh:** Kế hoạch đầu đề xuất MVP không đăng nhập, dùng anonymous session cookie. User yêu cầu đổi sang đăng nhập Google để dữ liệu bảo toàn giữa các phiên và không cần mật khẩu riêng.

**Quyết định:** Google OAuth 2.0 bằng thư viện `arctic` (nhẹ, tương thích Workers): `/api/auth/login` → consent → `/api/auth/callback` (verify state chống CSRF, upsert `users`, tạo session trong D1, cookie httpOnly); middleware chặn route private; logout xóa session; redirect URI cấu hình riêng per env.

**Phương án đã loại:** anonymous session (thất thoát dữ liệu giữa các phiên, user từ chối); email/password tự quản (phải xử lý hash, reset, dễ sai bảo mật); Auth.js/better-auth (nặng hơn cần thiết cho 1 provider).

**Hệ quả:** cần tạo Google OAuth client với redirect URI của cả staging và production; bảng `users` + `sessions` trong D1; mọi bảng dữ liệu user khóa bởi `user_id`.

---

## ADR-007 — 2026-10-17 — accepted — Chiến lược LLM: lai free tier rotation + provider trả phí theo tác vụ

**Bối cảnh:** User hỏi có dùng FreeLLMApi ([tashfeenahmed/freellmapi](https://github.com/tashfeenahmed/freellmapi)) không. Kiểm chứng: FreeLLMApi là router tự host (Node server) gom ~34 free tier — **không chạy được trên Cloudflare Workers**. Free tier thực tế 10/2026: Gemini (AI Studio) ~30 RPM, context 1M, JSON output tốt; Groq nhanh, ~14.400 req/ngày nhưng context/token-per-min thấp; Mistral/Cerebras khả dụng; Workers AI 10.000 Neurons/ngày nhưng yếu tiếng Việt + JSON. User chọn phương án lai: free cho tác vụ hàng loạt, trả phí cho tác vụ chất lượng cao.

**Quyết định:** Nhúng logic rotation + fallback kiểu FreeLLMApi ngay vào adapter LLM trong Worker (các provider đều có endpoint OpenAI-compatible):
- **Tier `bulk`** (extract profile, matching, roadmap) → free tier rotation: Gemini primary → Groq → Mistral/Cerebras (tuỳ chọn), key set qua secrets.
- **Tier `premium`** (viết lại CV) → provider trả phí cấu hình riêng qua `PREMIUM_LLM_*`, chưa có key thì fallback về bulk tier.
- Mapping tác vụ → tier nằm trong `src/lib/llm/`, override được qua vars.

**Phương án đã loại:** tự host FreeLLMApi (phải duy trì server luôn bật, thêm điểm hỏng + độ trễ); chỉ dùng 1 provider trả phí cho mọi tác vụ (bỏ qua nguyện vọng dùng free); Workers AI làm primary (chất lượng tiếng Việt/structured output chưa đạt).

**Hệ quả:** cần secrets `GEMINI_API_KEY`, `GROQ_API_KEY` (+ `MISTRAL_API_KEY`/`CEREBRAS_API_KEY` tuỳ chọn), `PREMIUM_LLM_BASE_URL`/`PREMIUM_LLM_API_KEY`/`PREMIUM_LLM_MODEL`; phải xử lý rate-limit (retry/backoff, chuyển provider khi 429); chất lượng matching phụ thuộc free tier → luôn prefilter + cap số job; ghi log provider nào phục vụ request nào để debug.

---

## ADR-008 — 2026-10-17 — accepted — Thay arctic bằng OAuth flow tự viết (supersedes phần thư viện của ADR-006)

**Bối cảnh:** Khi scaffold (commit 9447c62), `npm install` báo `arctic@3.7.0` **deprecated** ("package no longer supported") — thư viện tác giả Lucia đã ngừng bảo trì. Flow Google OAuth cho confidential client rất đơn giản (build URL consent + exchange code + decode id_token) và chạy tốt trên Workers bằng fetch + Web Crypto.

**Quyết định:** Gỡ arctic. Tự viết Google OAuth authorization-code flow trong `src/lib/auth/`:
- `google.ts` — build URL consent, exchange code tại `oauth2.googleapis.com/token`, decode payload id_token (không cần verify chữ ký vì token nhận trực tiếp từ Google qua HTTPS backchannel cho confidential client).
- `state.ts` — OAuth state chống CSRF: payload (exp + redirect) base64url + HMAC-SHA256 bằng Web Crypto, so sánh thời gian-hằng.
- `session.ts` — session id ngẫu nhiên 32 byte lưu D1, cookie httpOnly sameSite=lax.

**Phương án đã loại:** giữ arctic (deprecated, không fix bảo mật); better-auth/Auth.js (cồng kềnh cho 1 provider); thư viện OAuth khác (phụ thuộc không cần thiết).

**Hệ quả:** code auth tự chủ hoàn toàn — trách nhiệm đúng đắn nằm ở code review; nếu thêm provider khác (GitHub v.v.) phải viết adapter riêng cho từng provider trong `src/lib/auth/`.

---

## ADR-009 — 2026-10-17 — accepted — Redesign UI/UX toàn diện bằng Tailwind CSS v4 + shadcn/ui + Dark/Light Theme

**Bối cảnh:** Giao diện MVP ban đầu còn thô, dùng styling Tailwind rải rác, thiếu ngôn ngữ thiết kế đồng nhất và chưa hỗ trợ Dark mode, menu tương tác trên mobile/desktop còn sơ sài.

**Quyết định:** Chuẩn hóa toàn bộ hệ thống giao diện (UI/UX) của CV-Match:
- Cấu hình Tailwind CSS v4 + token shadcn/ui trong `src/styles/global.css` với bảng màu OKLCH, hỗ trợ cả Light và Dark theme.
- Xây dựng bộ component atomic chuẩn shadcn/ui trong `src/components/ui/` (`button`, `card`, `badge`, `alert`, `empty`, `dropdown-menu`, `avatar`, `tabs`, `progress`, `checkbox`, `sheet`, `sonner`, v.v.).
- Tích hợp `ThemeToggle` (Light/Dark mode) lưu `localStorage` và chống giật màn hình (anti-flicker script) trên SSR.
- Nâng cấp `UserNav` (Avatar + DropdownMenu) và `MobileNav` (Sheet drawer) cho người dùng đăng nhập.
- Redesign toàn bộ các trang:
  - Landing Page (`/`): Hero có hiệu ứng gradient, Live AI Matching Mockup minh họa trực quan, 4 pillars feature grid, thống kê nguồn việc làm.
  - Dashboard (`/dashboard`): Thẻ hồ sơ kích hoạt, 4 chỉ số tổng quan (Matches, Top Score, Avg Score, Skill gaps), bộ lọc nguồn & điểm, thẻ match với gauge màu và nhận xét AI.
  - Việc làm (`/jobs`): Khung tìm kiếm từ khóa + lọc nguồn tuyển dụng, thẻ việc làm có nổi bật mức lương và kỹ năng, phân trang gọn gàng.
  - Chi tiết việc làm (`/jobs/[id]`): Breadcrumbs, strip thông số, so sánh kỹ năng khớp/thiếu, tích hợp checklist lộ trình học `Roadmap.tsx` (lưu tiến độ localStorage) và nút tạo CV tối ưu.
  - Quản lý CV (`/profiles`): Thẻ CV có trạng thái kích hoạt, gắn cờ CV chính và xóa an toàn.
  - Tải CV (`/upload`): Kéo thả file PDF/DOCX mượt mà, xem trước file và form chỉnh sửa thông tin trích xuất.
  - Xem & In CV (`/cv/[id]`): Thanh công cụ xuất bản chuẩn A4 in ấn client-side.

**Phương án đã loại:** Giữ nguyên CSS thô không component hóa; dùng thư viện component nặng kéo theo runtime phức tạp.

**Hệ quả:** Toàn bộ dự án có chung ngôn ngữ thiết kế hiện đại, dễ bảo trì, UX mượt mà trên cả desktop lẫn mobile, tương thích 100% với môi trường Cloudflare Workers SSR.

## ADR-010 — 2026-10-17 — accepted — Chuyển palette UI sang đơn sắc trắng/đen

**Bối cảnh:** Giao diện việc làm cần tập trung vào nội dung và trông chuyên nghiệp hơn; palette indigo hiện tại tạo điểm nhấn màu không cần thiết.

**Quyết định:** Giữ shadcn/ui, Geist và chế độ sáng/tối; đổi token primary, focus ring và biểu đồ sang thang xám. Trang `/jobs` dùng bố cục tìm kiếm, lọc nguồn và danh sách kết quả đơn giản, ưu tiên component shadcn có sẵn. ADR này supersedes phần chọn màu indigo của ADR-009.

**Phương án đã loại:** Giữ màu nhấn indigo; thêm màu nhận diện riêng cho từng nguồn việc làm.

**Hệ quả:** Thành phần dùng semantic token `primary` chuyển sang đen ở light mode và trắng ở dark mode; trạng thái lỗi vẫn giữ token destructive.

---

## ADR-011 — 2026-10-17 — accepted — Provider OpenAI-compatible tuỳ chỉnh cho tier bulk (mở rộng ADR-007)

**Bối cảnh:** ADR-007 khoá tier bulk vào 4 free provider (Gemini/Groq/Mistral/Cerebras). Khi vận hành local dev, user chỉ có sẵn một endpoint OpenAI-compatible riêng (proxy model trả phí) và muốn chủ động custom provider thay vì bị buộc đăng ký key free — khiến các tác vụ bulk (extract/match/roadmap) không chạy được dù endpoint đó nói chuẩn "phương ngữ OpenAI" (`POST {base}/chat/completions` + Bearer + JSON).

**Quyết định:** Thêm cơ chế provider tuỳ chỉnh cho tier bulk trong `src/lib/llm/providers.ts`, cấu hình qua env `BULK_LLM_BASE_URL` / `BULK_LLM_API_KEY` / `BULK_LLM_MODEL` (điền đủ 3 biến để bật):
- Khi bật, provider `bulk-custom` đứng **đầu** rotation bulk, trước Gemini/Groq/Mistral/Cerebras; lỗi thì rotate xuống free tier như cơ chế cũ.
- Tier premium: thứ tự ưu tiên là premium → bulk-custom → free tier.
- Không đổi hợp đồng `chatJson` (zod + rotate) hay mapping tác vụ → tier của ADR-007.

**Phương án đã loại:** bắt user lấy key Gemini/Groq thật cho dev (phụ thuộc dịch vụ ngoài, trái mong muốn custom provider); cho bulk dùng thẳng bộ `PREMIUM_LLM_*` (nhầm vai trò: premium là chất lượng cao cho tác vụ viết CV, bulk là hàng loạt); env dạng JSON list nhiều provider tuỳ chỉnh (over-engineering, có thể mở rộng sau nếu cần).

**Hệ quả:** thêm secrets tuỳ chọn `BULK_LLM_*` (local `.dev.vars`; deploy `wrangler secret put ... --env`); nếu chỉ cấu hình riêng nó, toàn bộ lưu lượng bulk dồn về 1 endpoint — chấp nhận vì SQL prefilter + cap job + cache của ADR-007 vẫn hạn chế số lần gọi; log `[llm]` hiện `bulk-custom/<model>` để debug.

---

## ADR-012 — 2026-10-17 — accepted — Tối ưu hóa layout toàn diện và loại bỏ phong cách AI Slop sang theme Đen Trắng kỹ thuật

**Bối cảnh:** Giao diện trước đây mang nhiều yếu tố "AI Slop" (gradient tím/indigo, khối cầu phát sáng mờ radial blur, animation ping lặp đi lặp lại, emoji và badge trang trí rườm rà). Ngoài ra, bố cục một cột ở trang chi tiết việc làm (`/jobs/[id]`) và dashboard gây lãng phí không gian màn hình, buộc người dùng phải cuộn dài qua toàn bộ JD mới xem được điểm số và nút hành động.

**Quyết định:**
1. **Thiết kế đơn sắc đen trắng kỹ thuật (Monochrome Technical Precision):**
   - Loại bỏ toàn bộ gradient chuyển màu tím/indigo/violet, radial blur blobs và các hiệu ứng ping/sparkle thừa thãi.
   - Chuẩn hóa token đen/trắng độ tương phản cao ở cả 2 chế độ: Light mode (nền trắng, chữ đen sắc nét), Dark mode (nền đen sâu, chữ trắng, viền sắc nét 1px).
   - Ô điểm fit score: điểm cao dùng badge đảo màu đen/trắng nổi bật, điểm trung bình dùng viền đặc, điểm thấp dùng viền nét đứt.
   - Thẻ kỹ năng: hiển thị icon dấu kiểm `✓` cho kỹ năng khớp và dấu `+` cho kỹ năng cần bổ sung với font monospaced rõ ràng, dứt khoát.
2. **Tối ưu hóa bố cục (Layout Optimization):**
   - **Trang chủ (`/`):** Tái cấu trúc thành bảng điều khiển kỹ thuật cao cấp; thay thế mockup hoạt hình bằng mô phỏng giao diện Terminal/Inspector trực quan thể hiện luồng CV -> Điểm số -> Kỹ năng so sánh; lưới 4 bước rõ ràng và bảng trạng thái kết nối nguồn dữ liệu.
   - **Trang chi tiết việc làm (`/jobs/[id]`):** Tối ưu thành bố cục 2 cột trên desktop (`lg:grid-cols-12`). Cột trái chứa thông tin chi tiết và mô tả JD; Cột phải ghim cố định (sticky sidebar) hiển thị điểm số fit score, phân tích kỹ năng, nút "Tạo CV tối ưu" và checklist lộ trình học Roadmap. Người dùng có thể đối chiếu năng lực ngay trong tầm mắt mà không cần cuộn trang.
   - **Dashboard (`/dashboard`):** Chuẩn hóa thẻ Profile mặc định, hàng 4 chỉ số KPI dạng số mono khổ lớn, thanh công cụ lọc gọn gàng và danh sách thẻ việc làm mật độ thông tin cao.
   - **Quản lý CV (`/profiles`):** Thẻ danh sách hồ sơ tinh gọn, làm nổi bật trạng thái profile mặc định bằng nhãn tương phản cao.

**Phương án đã loại:** Giữ lại gradient AI và màu sắc pastel; giữ nguyên bố cục 1 cột cuộn dài.

**Hệ quả:** Giao diện chuyên nghiệp, gọn gàng, tải nhanh, tối ưu mật độ thông tin và loại bỏ hoàn toàn cảm giác "AI Slop", nâng cao hiệu quả làm việc của ứng viên khi tìm và đối chiếu việc làm.

---

## ADR-013 — 2026-10-17 — accepted — Áp dụng phong cách editorial cục bộ cho trang việc làm

**Bối cảnh:** Người dùng muốn trang `/jobs` mang tinh thần của blog tham khảo — nền giấy ấm, serif, nhãn mono, đường kẻ mảnh và điểm nhấn màu đất — nhưng không muốn sao chép cấu trúc blog vì đây là trang tìm việc.

**Quyết định:** Giữ nguyên shell ứng dụng, shadcn/ui, token đơn sắc toàn cục và chức năng tìm kiếm/lọc/phân trang. Chỉ trang `/jobs` dùng nền giấy sáng/tối cục bộ, typography serif cho tiêu đề, nhãn mono, danh sách việc làm có đánh số và điểm nhấn rust tiết chế; không thêm cột điều hướng kiểu blog hay thay đổi các trang khác.

**Phương án đã loại:** Sao chép layout ba cột của blog hoặc thay đổi palette toàn hệ thống.

**Hệ quả:** Trang việc làm có nhận diện editorial riêng mà vẫn giữ cấu trúc và mật độ phù hợp để quét tin; các token shadcn và những trang khác không đổi.

---

## ADR-014 — 2026-10-17 — accepted — Đơn sắc và bo tròn card cho trang việc làm (supersedes một phần ADR-013)

**Bối cảnh:** Người dùng yêu cầu giao diện trang `/jobs` trở về trắng/đen và bo tròn các thành phần dạng card thay cho cạnh vuông.

**Quyết định:** Giữ typography và cấu trúc editorial riêng của `/jobs`, nhưng bỏ nền giấy ngả màu và điểm nhấn rust; dùng nền/chữ trắng đen theo light/dark theme. Hiển thị từng tin trong card bo tròn, có viền nhẹ; ô tìm kiếm, chip lọc, badge kỹ năng và nút cũng dùng góc bo phù hợp.

**Phương án đã loại:** Giữ màu rust/giấy ấm của ADR-013 hoặc dùng card góc vuông.

**Hệ quả:** `/jobs` đồng bộ yêu cầu đơn sắc và card bo tròn; các token toàn cục cùng trang khác không đổi.

---

## ADR-015 — 2026-10-17 — accepted — Onboarding wizard tạo profile thủ công ngay sau khi tạo tài khoản

**Bối cảnh:** Trước đây user bắt buộc phải có sẵn file CV (upload PDF/DOCX hoặc dán text) thì matching/roadmap/tailoring mới chạy. Yêu cầu mới: khi user tạo tài khoản phải hiện form điền thông tin (tên, ngày sinh, địa chỉ, kinh nghiệm làm việc, GitHub...) để vào thẳng tính năng mà không cần file CV.

**Quyết định:**
- Form onboarding là wizard 4 bước tại `/onboarding` (React island `OnboardingWizard.tsx`). Dữ liệu submit tạo thành một row `profiles` như CV upload nhưng `file_key` NULL, `file_name` = "Hồ sơ cá nhân — <Tên>", `raw_text` sinh bằng `profileToText()` (ghép `structured_json` thành văn bản — cột NOT NULL), rồi được trỏ thành `active_profile_id`. Matching/roadmap/tailoring không đổi gì vì cả ba chỉ đọc `structured_json`.
- Schema `cvProfileSchema` thêm `dateOfBirth`, `githubUrl` (optional — backward compatible; địa chỉ dùng `location` sẵn có).
- Bảng `users` thêm cột `onboarded` (migration 0003, DEFAULT 0, backfill user cũ = 1). OAuth callback redirect user `onboarded = 0` tới `/onboarding?next=...`; middleware tách 2 danh sách prefix: `PRIVATE_PREFIXES` (chặn khách, có `/onboarding`) và `FORCE_ONBOARDING_PREFIXES` (ép onboarding, KHÔNG có `/onboarding` và `/api/*` — tránh vòng lặp redirect). User đã onboarded vào `/onboarding` → về `/dashboard`.
- Nút "Bỏ qua" chỉ đặt `onboarded = 1`, không tạo profile. Sau "Hoàn tất" dashboard nhận `?welcome=1` và tự chạy matching đầu tiên một lần (gỡ param bằng `history.replaceState` trước khi click để không lặp khi reload); "Bỏ qua" thì không gắn param này.

**Phương án đã loại:** Lưu thông tin form vào bảng `users` (matching không đọc được, phải vẫn upload CV); onboarding bắt buộc tuyệt đối không có skip; lưu form nhiều bước theo kiểu multi-page form.

**Hệ quả:** User mới dùng được toàn bộ tính năng ngay sau khi điền form; profile onboarding sống chung với các profile từ CV upload (upload sau không tự đổi active). Hạn chế đã biết: draft form không lưu khi user bỏ dở giữa chừng; upload CV sau không tự kế thừa dateOfBirth/GitHub từ profile onboarding.

## ADR-016 — 2026-10-18 — accepted — Mở rộng đăng nhập Google thành Google, GitHub và email

**Bối cảnh:** Người dùng yêu cầu trang đăng nhập theo mẫu có lựa chọn Google, GitHub và email, đồng thời cả ba cách phải đăng nhập thực sự. ADR-006 trước đây chỉ cho phép Google và loại email/password; yêu cầu mới thay đổi phạm vi đó.

**Quyết định:** Giữ session D1 và OAuth state tự viết của ADR-006/008, mở rộng thành ba provider:
- Google OAuth và GitHub OAuth dùng authorization-code flow, state HMAC chống CSRF, identity lưu ở `auth_identities`.
- Email/password dùng PBKDF2-HMAC-SHA256 qua Web Crypto trên Workers; bắt buộc xác minh email và hỗ trợ đặt lại mật khẩu bằng token ngẫu nhiên, một lần dùng, chỉ lưu hash trong D1.
- `user_emails` lưu email chuẩn hóa và trạng thái xác minh để provider chỉ liên kết với tài khoản có email đã xác minh. Các tài khoản Google hiện có được giữ nguyên; migration thêm identity Google và cho `google_sub` nhận NULL với provider mới.
- Resend gửi email xác minh/đặt lại; config qua `RESEND_API_KEY` và `AUTH_EMAIL_FROM`. GitHub OAuth dùng `GITHUB_CLIENT_ID` và `GITHUB_CLIENT_SECRET`; Google giữ config hiện tại.
- Trang `/login` hiển thị lựa chọn provider trước; form email mở trong cùng màn hình. Thiết kế theo layout tách đôi trong ảnh tham khảo, vẫn dùng palette đơn sắc của ADR-012.

**Phương án đã loại:** Auth framework mới (không cần thiết với ba flow nhỏ, codebase đã có state/session); lưu mật khẩu dạng rõ hoặc chỉ hash nhanh; tự liên kết tài khoản theo email chưa xác minh.

**Hệ quả:** ADR này supersedes phạm vi “Google-only” và quyết định loại email/password trong ADR-006, đồng thời mở rộng yêu cầu adapter riêng của ADR-008. Cần cấu hình GitHub OAuth callback `/api/auth/github/callback`, Resend API key và sender hợp lệ cho từng môi trường. Email chưa xác minh không thể đăng nhập; các tài khoản cũ tiếp tục truy cập bằng Google và chỉ có thể liên kết provider mới sau khi xác minh email.

## ADR-017 — 2026-10-18 — accepted — Giữ nguyên khóa user khi mở rộng auth trên D1

**Bối cảnh:** Khi áp dụng migration trên D1 local, `ALTER COLUMN ... DROP NOT NULL` bị từ chối (`sqlite_drop_constraint` chưa được engine cho phép). Rebuild `users` theo cách thông thường sẽ kích hoạt `ON DELETE CASCADE` trên `sessions` và `profiles`, có thể xóa dữ liệu người dùng. Cần thay đổi migration của ADR-016 trước khi triển khai.

**Quyết định:** Giữ bảng `users` và các foreign key hiện tại. Đổi tên cột khóa lịch sử `google_sub` thành `primary_auth_key`, giữ ràng buộc `NOT NULL UNIQUE`, và chuẩn hóa giá trị thành `provider:subject` (ví dụ `google:<sub>`, `github:<id>`, `email:<normalized-email>`). `auth_identities` vẫn là nguồn chuẩn cho ánh xạ provider; `primary_auth_key` chỉ bảo đảm khóa duy nhất tương thích với schema cũ. Backfill Google identities trước khi chuẩn hóa khóa.

**Phương án đã loại:** Sửa trực tiếp sqlite schema; rebuild bảng `users` (rủi ro cascade); dùng ID Google giả cho user khác provider.

**Hệ quả:** ADR này supersedes riêng phương án `google_sub` nullable trong ADR-016. Không cần xóa/rebuild user, session, profile hoặc dữ liệu phụ thuộc; migration dùng `ALTER TABLE RENAME COLUMN` được D1 hỗ trợ. Cần tiếp tục ghi `primary_auth_key` khi tạo user mới và không dùng cột này để xác thực provider.

---

## ADR-018 — 2026-10-17 — accepted — Giữ menu hồ sơ và hiển thị danh tính tài khoản trên desktop (supersedes ADR-033)

**Bối cảnh:** Người dùng cần nhận biết account đang đăng nhập và giữ lối vào hồ sơ trong menu chính; chỉ đặt nút hồ sơ cạnh `Tải CV` không thể hiện rõ danh tính account.

**Quyết định:** Đưa `CV của tôi` trở lại menu điều hướng chính desktop. Trong cụm tài khoản, hiển thị tên/email SSR cạnh avatar dropdown `UserNav`, để danh tính vẫn đọc được khi menu tương tác chưa mở.

**Phương án đã loại:** Chỉ hiển thị lối vào hồ sơ ở cụm hành động hoặc chỉ để email bên trong dropdown.

**Hệ quả:** Người dùng desktop thấy được menu hồ sơ và account đang đăng nhập; mobile tiếp tục dùng drawer hiện có.

---

## ADR-019 — 2026-10-17 — accepted — Hiển thị hồ sơ và đăng xuất trực tiếp trên header desktop

**Bối cảnh:** Header desktop có hiển thị tên/email nhưng avatar menu tương tác không xuất hiện ổn định, khiến người dùng không tìm thấy thao tác đăng xuất.

**Quyết định:** Render liên kết hồ sơ có avatar/initials, tên và email trực tiếp từ SSR; đặt form đăng xuất POST `/api/auth/logout` cạnh đó. Không phụ thuộc dropdown client-side cho hai thao tác cơ bản này.

**Phương án đã loại:** Chỉ để hồ sơ và đăng xuất bên trong `UserNav` dropdown.

**Hệ quả:** Danh tính account, lối vào hồ sơ và nút đăng xuất hiển thị ngay khi trang tải; `MobileNav` vẫn giữ drawer của nó.

---

## ADR-020 — 2026-10-17 — accepted — Xác nhận trước khi đăng xuất

**Bối cảnh:** Nút đăng xuất trong drawer mobile nằm cạnh thông tin tài khoản và dễ bị chạm nhầm.

**Quyết định:** Đổi icon đăng xuất trong mobile drawer sang màu destructive và yêu cầu xác nhận bằng hộp thoại trình duyệt trước khi gửi POST `/api/auth/logout`; áp dụng xác nhận cho cả nút đăng xuất desktop.

**Phương án đã loại:** Đăng xuất ngay khi chạm nút hoặc thêm dependency chỉ để hiển thị confirmation dialog.

**Hệ quả:** Người dùng có thể hủy thao tác thoát; dùng `window.confirm` gốc, không thêm thư viện.

---

## ADR-021 — 2026-10-17 — accepted — Gom header desktop vào menu điều hướng và tài khoản (supersedes ADR-019)

**Bối cảnh:** Header desktop hiển thị đồng thời nhiều tab và hành động, làm thanh điều hướng dày và thiếu phân nhóm.

**Quyết định:** Gom `Việc làm`, `Dashboard` và đổi giao diện vào dropdown `Điều hướng`; giữ avatar cùng tên/email trên trigger dropdown tài khoản, đưa `CV của tôi`, tải CV và đăng xuất vào bên trong. Drawer mobile không đổi.

**Phương án đã loại:** Giữ các liên kết và hành động dàn ngang trên header desktop.

**Hệ quả:** Header desktop gọn còn thương hiệu, menu điều hướng và danh tính tài khoản; các hành động vẫn truy cập qua dropdown shadcn.

---

## ADR-022 — 2026-10-17 — accepted — Giữ điều hướng trang inline trên desktop (supersedes ADR-021)

**Bối cảnh:** Dropdown điều hướng làm các trang chính khó nhìn thấy ngay trên header; người dùng muốn giữ menu trang như bố cục trước đó nhưng vẫn giữ dropdown tài khoản.

**Quyết định:** Hiển thị `Việc làm`, `Dashboard` và `CV của tôi` thành các liên kết inline trên desktop, để `ThemeToggle` riêng và giữ thông tin tài khoản trong dropdown `UserNav`. Dùng `MobileNav` dạng drawer dưới breakpoint desktop để tránh header bị tràn ở tablet.

**Phương án đã loại:** Gom các liên kết trang vào dropdown `Điều hướng` trên desktop.

**Hệ quả:** Các trang chính truy cập trực tiếp được trên desktop; danh tính và hành động tài khoản vẫn nằm gọn trong dropdown, còn tablet/mobile tiếp tục dùng drawer.

---

## ADR-023 — 2026-10-17 — accepted — Căn điều hướng trang ở giữa header desktop (supersedes ADR-022)

**Bối cảnh:** Menu trang vẫn đang nằm trong một segmented card và lệch về phía cụm tài khoản, trong khi người dùng muốn các liên kết đứng riêng và được căn giữa header.

**Quyết định:** Bỏ nền/viền card khỏi điều hướng desktop và căn giữa các liên kết `Việc làm`, `Dashboard`, `CV của tôi`; giữ `ThemeToggle` và dropdown tài khoản ở phía phải. Tablet/mobile tiếp tục dùng `MobileNav`.

**Phương án đã loại:** Giữ các liên kết trong segmented card hoặc gom vào dropdown điều hướng.

**Hệ quả:** Điều hướng trang dễ quét và cân đối hơn; khu vực profile không thay đổi.

---

## ADR-024 — 2026-10-17 — accepted — Đưa điều hướng chính mobile xuống hàng thứ hai của header

**Bối cảnh:** Trên mobile, các trang chính chỉ truy cập được sau khi mở drawer, làm giảm khả năng tìm thấy và thêm thao tác chuyển trang.

**Quyết định:** Hiển thị `Việc làm`, `Dashboard` và `CV của tôi` thành các liên kết trực tiếp trong hàng thứ hai của header trên mobile/tablet. Giữ drawer cho tải CV và thao tác tài khoản/đăng xuất; desktop giữ hàng điều hướng căn giữa như ADR-023.

**Phương án đã loại:** Để toàn bộ liên kết trang chính chỉ trong drawer mobile hoặc nhân đôi các liên kết ở cả header và drawer.

**Hệ quả:** Trang chính dễ truy cập hơn trên thiết bị cảm ứng; header tăng thêm khoảng 48 px chiều cao trên mobile/tablet.

---

## ADR-025 — 2026-10-17 — accepted — Thêm Home và trạng thái trang hiện tại vào điều hướng mobile

**Bối cảnh:** Thanh điều hướng mobile chưa có lối về trang chủ và trạng thái trang đang mở chưa đủ nổi bật.

**Quyết định:** Thêm mục `Home` vào hàng điều hướng mobile; bọc mục đang hoạt động trong pill nền tương phản theo theme để nhận diện nhanh trang hiện tại.

**Phương án đã loại:** Chỉ dùng màu chữ/đường gạch chân để phân biệt trang hiện tại hoặc đưa Home vào drawer.

**Hệ quả:** Người dùng có thể về trang chủ trực tiếp và nhận biết rõ mục đang chọn mà không tăng thêm chiều cao header.

---

## ADR-026 — 2026-10-17 — accepted — Hiển thị Home trên cả desktop và mobile (supersedes ADR-025)

**Bối cảnh:** Lối về trang chủ chỉ xuất hiện trong điều hướng mobile, trong khi người dùng muốn truy cập Home trực tiếp cả trên desktop.

**Quyết định:** Thêm `Home` vào điều hướng căn giữa trên desktop; giữ mục này trong hàng điều hướng mobile. Cả hai kích thước dùng cùng trạng thái active dạng pill tương phản, với route `/` chỉ active trên trang chủ.

**Phương án đã loại:** Chỉ hiển thị Home trên mobile hoặc coi mọi route là Home do kiểm tra tiền tố `/`.

**Hệ quả:** Điều hướng Home nhất quán giữa desktop và mobile, trạng thái trang hiện tại nổi bật ở cả hai.

---

## ADR-027 — 2026-10-17 — accepted — Đặt thanh điều hướng mobile cố định ở đáy màn hình (supersedes vị trí trong ADR-024)

**Bối cảnh:** Người dùng muốn chuyển hàng điều hướng mobile khỏi header để giải phóng phần đầu trang và đưa các lối vào chính gần với thao tác ngón tay hơn.

**Quyết định:** Giữ bốn liên kết Home, Việc làm, Dashboard và CV của tôi cùng trạng thái active, nhưng hiển thị chúng trong thanh cố định ở đáy viewport trên mobile/tablet. Header chỉ còn một hàng; nội dung trang chừa khoảng trống dưới thanh, bao gồm safe area.

**Phương án đã loại:** Giữ thanh ở hàng thứ hai của header như ADR-024.

**Hệ quả:** Điều hướng luôn dễ truy cập khi cuộn; màn hình nhỏ có thêm thanh cố định ở dưới cùng.

---

## ADR-028 — 2026-10-17 — accepted — Bỏ trang upload, onboarding form là lối tạo hồ sơ duy nhất trong UI

**Bối cảnh:** Sau khi có form onboarding (ADR-015) tạo profile thủ công đầy đủ, trang `/upload` (upload file PDF/DOCX hoặc dán text) trở thành đường trùng lặp; người dùng quyết định loại bỏ để luồng vào app chỉ còn một cách tạo hồ sơ.

**Quyết định:** Xóa page `/upload` và component `UploadIsland`; bỏ mục "Tải CV" khỏi UserNav/MobileNav và đổi mọi nút empty-state (dashboard, /profiles) trỏ về `/onboarding`. Cho phép user đã onboarding quay lại `/onboarding` bất cứ lúc nào (bỏ redirect chặn của ADR-015) — hoàn tất lại chỉ tạo profile mới, không đè `active_profile_id`. Tầng backend (`POST /api/cv`, parsers unpdf/mammoth, R2, `extractProfile`) GIỮ NGUYÊN để dùng qua API/tương lai.

**Phương án đã loại:** Giữ cả hai đường nhập song song, hoặc xóa luôn backend parse/extract.

**Hệ quả:** User không có file CV vẫn dùng được toàn bộ tính năng; cần thêm hồ sơ mới chỉ cần mở lại form (nút "Điền hồ sơ mới" tại `/profiles`). US-01 chỉ còn đúng phần API (đã ghi chú trong user-stories).

---

## ADR-029 — 2026-10-17 — accepted — Trang Thông tin cá nhân `/profile`: xem & sửa hồ sơ onboarding

**Bối cảnh:** Sau ADR-015, dữ liệu user điền lúc tạo tài khoản nằm trong `profiles.structured_json` nhưng không có nơi nào xem/sửa lại ngoài trang `/profiles` (danh sách CV) hay `/cv/[id]` (bản in). Menu tài khoản chỉ có lối vào "CV của tôi".

**Quyết định:**
- Thêm trang `/profile` (protected qua middleware, thêm vào cả `PRIVATE_PREFIXES` lẫn `FORCE_ONBOARDING_PREFIXES`): view read-only 4 section (Cá nhân / Nghề nghiệp / Kinh nghiệm & Học vấn / Dự án · Chứng chỉ · Ngoại ngữ) đọc từ active profile (`users.active_profile_id` → `parseCVProfile`). Giá trị trống hiển thị "—".
- Chỉnh sửa tái dùng `OnboardingWizard` ở `mode="edit"` (props `initialProfile` + `profileId`, prefill qua `profileToDraft()`): nút "Lưu thay đổi" + "Huỷ" hiển thị ở **mọi bước**, thanh chỉ báo bước thành button nhảy thẳng tới mục cần sửa; lưu bằng `PATCH /api/cv/[id]` rồi reload về view.
- `PATCH /api/cv/[id]` giờ sinh lại `raw_text` (qua `profileToText`) cùng `structured_json`; `file_name` chỉ tự đổi về mẫu "Hồ sơ cá nhân — <Tên>" khi `file_key IS NULL AND (file_name IS NULL OR file_name LIKE 'Hồ sơ cá nhân%')` — tránh rename CV paste-text.
- Trạng thái chưa có hồ sơ (user từng "Bỏ qua"): empty state với nút "Nhập thông tin thủ công" mở wizard create mode ngay tại trang (`next="/profile"`); không còn link `/upload` (ADR-028).
- Mapping draft ↔ profile tách thành module pure `src/lib/profile-draft.ts` (`buildProfile`, `profileToDraft`) để unit-test không phụ thuộc React.

**Phương án đã loại:** Sửa inline trực tiếp trên view (phải nhân bản toàn bộ form của wizard); lưu thông tin cá nhân vào bảng `users` (ADR-015 đã loại từ trước — matching đọc `structured_json`); link empty-state sang `/onboarding` (trùng lặp với wizard nhúng tại trang).

**Hệ quả:** User chỉnh được mọi thứ họ từng điền mà matching/tailoring dùng ngay (cùng row active profile). `raw_text` không còn lệch `structured_json` sau khi sửa. Profile paste-text/LLM giữ nguyên tên file khi bị sửa nội dung.

## ADR-030 — 2026-10-18 — accepted — Mở form đăng nhập làm màn hình mặc định

**Bối cảnh:** Người dùng muốn vào thẳng form email/password và đặt lựa chọn Google, GitHub bên dưới form dưới dạng nút icon có nhận diện thương hiệu. Màn hình chọn provider trước trong ADR-016 thêm một bước không cần thiết.

**Quyết định:** `/login` mặc định hiển thị form email/password; Google và GitHub là nút icon bên dưới form. Các luồng OAuth, xác minh email, đăng ký và khôi phục mật khẩu giữ nguyên.

**Phương án đã loại:** Bắt đầu bằng màn hình chọn provider rồi mới mở form email.

**Hệ quả:** Đăng nhập email dùng ngay khi mở trang; người dùng vẫn có thể chuyển qua Google/GitHub bằng icon. Quyết định này supersedes phần thứ tự hiển thị provider của ADR-016.

## ADR-031 — 2026-10-18 — accepted — Nút "Làm mới" dữ liệu job trên /jobs: endpoint session + cooldown toàn cục

**Bối cảnh:** US-05 đã có cron 6h (FDD 2.6) và `POST /api/jobs/sync` bảo vệ bằng `INGEST_TOKEN` cho ops, nhưng user muốn chủ động kéo data mới ngay từ UI. Browser không thể giữ secret `INGEST_TOKEN` nên không gọi trực tiếp endpoint hiện có được.

**Quyết định:**
- Thêm `POST /api/jobs/refresh`: auth bằng session cookie (`requireUser`) thay vì `INGEST_TOKEN`; nội bộ gọi lại `syncAll` — cùng logic với cron worker, không nhân bản code.
- Chống spam/chi phí: cooldown toàn cục 5 phút đọc `MAX(finished_at)` từ `sync_runs` (chỉ run `status='ok'` — run lỗi cho phép retry ngay). Sync là thao tác theo nguồn, không phải theo user, nên cooldown chia sẻ cho mọi user; trong cooldown trả `{ skipped: true, lastSyncAt }` với 200.
- UI: island `SyncJobsButton` trên `/jobs` (trang vốn server-render thuần giữ nguyên — island chỉ render nút, nhãn "Cập nhật …" và khối skeleton khi đang sync; xong thì reload trang để render lại danh sách từ D1). Khách chưa đăng nhập bấm nút → toast + chuyển sang `/login?redirect=/jobs`.

**Phương án đã loại:** Expose `INGEST_TOKEN` xuống client (đưa secret ra public — cấm theo hard constraint); cho phép sync không cần đăng nhập (abuse: ép sync liên tục, tốn subrequest tới nguồn ngoài); cooldown đếm theo từng user (sync không phải thao tác per-user); island render toàn bộ danh sách job phía client (phá thiết kế server-render của trang).

**Hệ quả:** Mọi user đăng nhập đều kích hoạt được sync nhưng tối đa 1 lần/5 phút toàn hệ thống (kể cả khi cron vừa chạy); cron 6h và endpoint `INGEST_TOKEN` giữ nguyên vai trò ops. Request sync có thể kéo dài hàng chục giây — skeleton giữ trạng thái tới khi xong rồi mới reload.

---

## ADR-032 — 2026-10-17 — accepted — Đổi tên định vị thương hiệu thành VIECNHANHAI

> Đổi số từ "ADR-016" (trùng số với ADR-016 auth ngày 2026-10-18) — nội dung giữ nguyên.

**Bối cảnh:** Tên cũ "CV-Match" mang tính năng đơn thuần và giao diện trước đây có cảm giác generic AI. Sau khi tái thiết kế toàn bộ hệ thống sang phong cách kỹ thuật cao cấp, monochrome đơn sắc trắng/đen và bố cục tối ưu, người dùng mong muốn một thương hiệu sắc bén, uy lực và chuyên nghiệp hơn.

**Quyết định:**
- Đổi tên ứng dụng chính thức thành **VIECNHANHAI** (từ ghép của Resume + Forge — tôi luyện và may đo CV theo từng vị trí tuyển dụng).
- Bộ nhận diện: Monogram `RF` trong khung tương phản cao, tag kỹ thuật `CORE`, khẩu hiệu: "Nền tảng tôi luyện & may đo CV theo việc làm freelance".
- Cập nhật favicon (`public/favicon.svg`), layout header/footer, mobile drawer nav, các thẻ `<title>`, metadata và nhãn mô phỏng hệ thống (`viecnhanhai // inspect --match-preview`).
- Giữ nguyên các định danh mã nguồn nội bộ (biến môi trường, database bindings, D1 migrations) để đảm bảo tính ổn định và tương thích ngược.

**Phương án đã loại:**
- Giữ tên "CV-Match" (ít tính nhận diện và cá tính thương hiệu).
- Các phương án khác: VECTOCV, FORGECV, SKILLCRUCIBLE.

**Hệ quả:** Nhận diện thương hiệu nhất quán với ngôn ngữ thiết kế monochrome kỹ thuật cao; trải nghiệm người dùng hiện đại, sắc sảo và rõ ràng định vị sản phẩm.

---

## ADR-033 — 2026-10-17 — accepted — Đặt lối vào hồ sơ rõ ràng cạnh hành động tài khoản

> Đổi số từ "ADR-017" (trùng số với ADR-017 auth ngày 2026-10-18) — nội dung giữ nguyên; ADR-018 supersedes ADR này.

**Bối cảnh:** Ảnh giao diện cho thấy người dùng khó nhận ra hoặc truy cập hồ sơ từ khu vực tài khoản trên desktop.

**Quyết định:** Giữ lối vào hồ sơ dưới nhãn `CV của tôi`, nhưng đặt thành liên kết trực tiếp cạnh nút `Tải CV` ở cụm hành động desktop; menu điều hướng chính giữ các khu vực cấp cao như việc làm và dashboard. `MobileNav` tiếp tục giữ lối vào hồ sơ trong menu sheet.

**Phương án đã loại:** Chỉ dựa vào menu avatar dropdown để mở hồ sơ.

**Hệ quả:** Có lối vào `/profiles` hiển thị trực tiếp, không phụ thuộc thao tác mở dropdown.

---

## ADR-034 — 2026-10-18 — accepted — Đổi mật khẩu cho tài khoản email tại /profile

**Bối cảnh:** ADR-016 đưa email/password vào hệ thống nhưng chưa có nơi nào cho người dùng **đã đăng nhập** đổi mật khẩu — chỉ có luồng "quên mật khẩu" qua email. Cần một UI/API đổi mật khẩu chuẩn, kèm chính sách session rõ ràng.

**Quyết định:**
- `POST /api/auth/password`: yêu cầu đăng nhập (session), Origin check và rate limit `password` (10 lần/15 phút, dùng lại bảng `auth_rate_limits`). Xác thực `currentPassword` bằng PBKDF2 hiện có rồi ghi `password_hash` mới. So sánh sớm "mật khẩu mới == mật khẩu hiện tại" → 400 trước khi chạy PBKDF2; tài khoản không có `password_hash` (OAuth-only) → 400 với thông báo rõ ràng, không hỗ trợ "đặt mật khẩu" cho tài khoản OAuth.
- Chính sách session: giữ nguyên session hiện tại (id đọc trực tiếp từ cookie `cvm_session` vì `locals.user` không chứa sessionId), thu hồi mọi session khác của user (`DELETE FROM sessions WHERE user_id = ? AND id != ?`) — thiết bị khác phải đăng nhập lại, người dùng không bị văng khỏi phiên vừa đổi.
- UI: mục "Bảo mật" cuối trang `/profile`; chỉ render form `ChangePasswordForm` cho user có `password_hash`, user OAuth-only thấy ghi chú dẫn về xác minh hai bước của nhà cung cấp.

**Phương án đã loại:** Trang `/account` riêng (chỉ có một tác vụ, thêm route + điều hướng thừa); thu hồi cả session hiện tại (bắt đăng nhập lại ngay sau khi đổi — phiền vô lý); cho đặt mật khẩu cho tài khoản OAuth-only (mở thêm luồng liên kết/backup-code chưa cần thiết); đổi email (email đăng nhập do nhà cung cấp quản lý — ngoài phạm vi).

**Hệ quả:** Người dùng email tự quản được mật khẩu; sau khi đổi, mọi phiên khác chết ngay (hành vi an toàn chuẩn, cùng tinh thần với reset mật khẩu ở ADR-016 nhưng dịu hơn: giữ phiên hiện tại). US-12 thêm AC tương ứng; FDD 6.5 mở rộng tham chiếu ADR-034.

## ADR-035 — 2026-10-18 — accepted — Nút "Làm mới" trên /jobs chỉ reload view từ D1 (supersedes ADR-031)

**Bối cảnh:** ADR-031 cho user đã đăng nhập kích hoạt ingest qua `POST /api/jobs/refresh` (cooldown 5 phút toàn cục). Owner quyết định thu thập dữ liệu là việc của hệ thống: user không được bắt hệ thống fetch nguồn ngoài — user chỉ có nút reload lại data hệ thống đã thu thập.

**Quyết định:**
- Xóa `POST /api/jobs/refresh` cùng cooldown/session của ADR-031. Ingest chỉ còn 2 đường: cron 6h (FDD 2.6) và `POST /api/jobs/sync` (bảo vệ `INGEST_TOKEN`, dành cho ops).
- Nút "Làm mới" trên `/jobs` là view-refresh thuần: island `RefreshJobsButton` hiển thị skeleton rồi reload trang — danh sách vẫn server-render từ D1, không cần đăng nhập, không có đường nào từ UI chạm tới nguồn ngoài. Nhãn "Cập nhật HH:MM (UTC)" (từ `MAX(finished_at)` của `sync_runs`) cho user biết data tươi đến đâu.

**Phương án đã loại:** Giữ sync do user kích hoạt với cooldown (ADR-031 — vẫn đang giao việc hệ thống cho user); island fetch `GET /api/jobs` rồi render lại danh sách client-side (nhân bản markup card sang React, không cần thiết vì reload là đủ).

**Hệ quả:** Độ tươi data phụ thuộc hoàn toàn cron (≤ 6h) — muốn tươi hơn thì chỉnh lịch cron thay vì mở đường fetch cho user. UI đơn giản hơn hẳn: không cần đăng nhập, không cooldown, skeleton chỉ là hiệu ứng trong lúc reload.

## ADR-036 — 2026-10-18 — accepted — Session id lưu SHA-256 hash trong D1 (supersedes phần lưu raw session id của ADR-006/008)

**Bối cảnh:** Architecture review 2026-10-18 (P1-1): `auth_tokens` từ ADR-016 chỉ lưu SHA-256 hash, nhưng `sessions.id` vẫn lưu session id raw — bất nhất trong discipline bảo mật của codebase. D1 bị lộ (dump/backup/SQL injection) thì kẻ xấu có ngay session dùng được mà không cần crack.

**Quyết định:** `sessions.id` lưu SHA-256 hex của session id; cookie `cvm_session` giữ giá trị raw. `createSession`/`getSessionUser`/`deleteSession` hash tự động; mọi chỗ so session id với cột `sessions.id` phải đi qua helper ở `src/lib/auth/session.ts` / `src/lib/auth/codec.ts` (`sha256Hex`). Không cần migration — hash đặt thẳng vào cột `id` TEXT có sẵn. Session sinh trước ngày áp dụng vô hiệu (mọi user đăng nhập lại) — chấp nhận được vì chưa có database staging/production nào được provision (`database_id` vẫn là TODO trong wrangler config).

**Phương án đã loại:** thêm cột `id_hash` riêng + dual-read để giữ session cũ (giữ sống session sinh từ dữ liệu raw vốn đã nghi ngờ, thêm phức tạn vô ích khi chưa có DB deploy); chuyển sang JWT/stateless session (thay đổi kiến trúc lớn, mất khả năng thu hồi tức thời theo row — ADR-034 dựa vào DELETE).

**Hệ quả:** D1 bị lộ không còn dùng được session nào; ADR-034 (đổi mật khẩu giữ phiên hiện tại) phải hash cookie value trước khi so — đã gói vào `deleteOtherSessionsStmt`; session id trong DB không còn khớp giá trị cookie — debug bằng cách hash giá trị cookie trước khi tra.

## ADR-037 — 2026-10-18 — accepted — Envelope API JSON chuẩn và Origin check bắt buộc cho mọi route mutating

**Bối cảnh:** Architecture review 2026-10-18 (P2-2, P3-11): 14 call site `requireUser` với 3 variant body 401 khác nhau; lỗi thi thoảng `{error}` chuỗi prose, thi thoảng `{error: mã máy, message}`; Origin check chỉ có trên route auth trong khi `/api/match`, `/api/tailor`, `/api/cv/*`, `/api/onboarding`... hoàn toàn dựa vào SameSite=Lax.

**Quyết định:**
- Mọi lỗi API JSON trả envelope chuẩn qua helper `src/lib/api.ts`: `{ error: <mã máy như unauthorized/no_profile/llm_failed>, message?: <câu tiếng Việt hiển thị người dùng>, ...extra }`. 401 thống nhất `{error: 'unauthorized'}`. Client hiển thị `message ?? error`.
- `assertSameOrigin(request, url)` áp cho MỌI route mutating xác thực bằng session (POST/PATCH/DELETE): `/api/match`, `/api/tailor`, `/api/cv*`, `/api/jobs/import`, `/api/onboarding`, `/api/roadmap/[matchId]` POST — cùng chuẩn Origin check route auth đã có từ trước (lớp phòng CSRF thứ 2 cạnh SameSite=Lax).
- Ngoại lệ: `POST /api/jobs/sync` xác thực bằng header `x-ingest-token` (ops, gọi bằng curl/tool không có Origin) → không Origin check.
- Route GET và redirect flow (OAuth callback, logout form) không thuộc phạm vi envelope.

**Phương án đã loại:** giữ prose tiếng Việt trong field `error` (client không phân biệt được loại lỗi); tự viết CSRF token riêng (chưa cần thiết — app không có authform cross-site, Origin check + SameSite=Lax là đủ cho MVP); middleware chặn Origin tập trung (Astro middleware chạy cả với GET/page — filter trong từng route rõ ràng hơn).

**Hệ quả:** client mới parse lỗi một cách thống nhất; thêm route mới phải dùng `apiError`/`apiUnauthorized`/`assertSameOrigin` từ `@/lib/api` (AGENTS.md sẽ ghi); test hiện có giữ nguyên hành vi vì assertion đã tách status khỏi message.

## ADR-038 — 2026-10-18 — accepted — Visual style hệ thống chuyển sang zinc trung tính tối giản (cảm hứng jevtracks.com)

**Bối cảnh:** Người dùng yêu cầu cập nhật toàn bộ Visual Style (màu, font, viền, đổ bóng) theo thẩm mỹ tối giản sắc nét kiểu jevtracks.com — zinc/neutral thay cho đơn sắc thuần, font cặp Sans (Geist) + Mono (Geist Mono) cho số liệu, bề mặt phẳng không đổ bóng dày, viền mảnh 1px, bo góc vừa phải. Thay đổi chỉ đụng class định dạng và CSS token, không đổi cấu trúc HTML/DOM/logic.

**Quyết định:**
- Palette chuyển từ đơn sắc achromatic (ADR-010/012) sang **zinc nhạt tông**: Light mode nền `zinc-50` (#FAFAFA), card trắng thuần #FFFFFF, chữ `zinc-900`; Dark mode nền `zinc-950` (#09090B), card `zinc-900`, viền `zinc-800`; `muted-foreground` = `zinc-500` (light) / `zinc-400` (dark). Token định nghĩa bằng OKLCH trong `src/styles/global.css`.
- **Màu trạng thái** (success/warning/danger) dùng độ bão hòa vừa phải, nền nhạt + viền mảnh (emerald/amber/red 50–100 light, /10 dark); điểm số fit vẫn đảo đen/trắng theo ADR-012.
- **Typography:** toàn hệ thống dùng Geist Sans (bỏ font-serif editorial ở tiêu đề `/jobs`); thêm `@fontsource-variable/geist-mono`; số liệu (% fit, điểm, ngày, tiền) và badge kỹ năng dùng `font-mono` + `tabular-nums`; tiêu đề h1–h4 chuẩn `font-semibold tracking-tight`.
- **Bề mặt phẳng:** bỏ mọi `shadow-md/lg/xl/2xl` còn sót (card, dialog, dropdown, select, sheet, tooltip, panel hero); overlay chỉ giữ `shadow-2xs` + viền 1px; hover tương tác nhấn mạnh bằng viền đậm lên thay vì bóng.
- **Bo góc:** giữ `--radius: 0.5rem`, siết thang (`xl` = 1.25×, `2xl` = 1.5×) và đổi bề mặt card về `rounded-lg`.
- Loại bỏ nốt gradient tím/indigo/violet còn lại ở showcase trang chủ; cục bộ scope chỉ qua CSS variables + class màu/font/border/shadow.

**Supersedes:** ADR-013 (toàn bộ — bỏ typography serif editorial của `/jobs`), phần "giữ typography editorial" của ADR-014. **Cập nhật** ADR-010/012: đơn sắc thuần → zinc nhạt tông, bổ sung màu trạng thái vừa phải.

**Phương án đã loại:** giữ serif/italic editorial ở `/jobs` (không nhất quán với font sans toàn hệ thống theo yêu cầu mới); giữ shadow lớn cho overlay (phá ngôn ngữ phẳng); đổi cấu trúc DOM/layout (ngoài phạm vi yêu cầu).

**Hệ quả:** mọi component mới phải bám token zinc + font mono cho số liệu; không dùng gradient màu hay shadow > `shadow-2xs`; trạng thái thêm mới (success/warning/danger/info) dùng class `.badge-*` trong `global.css` thay vì màu raw.

## ADR-039 — 2026-10-18 — accepted — Dev fallback: link xác minh/đặt lại mật khẩu in ra console khi localhost chưa cấu hình Resend

**Bối cảnh:** Đăng ký và quên mật khẩu bằng email trên local dev trả 503 `email_not_configured` khi `.dev.vars` chưa có `RESEND_API_KEY`/`AUTH_EMAIL_FROM` — nghĩa là phải tạo tài khoản Resend (kể cả xác minh domain để gửi ra ngoài) trước khi có thể thử bất kỳ luồng auth nào. Trong khi đó `handleEmailAction` đã ghi token vào D1 (`auth_tokens`) trước khi gửi email; chỉ bước gửi cuối cùng mới phụ thuộc Resend.

**Quyết định:** `handleEmailAction` chọn delivery mode trước khi gửi token email: đủ `RESEND_API_KEY` + `AUTH_EMAIL_FROM` + `AUTH_BASE_URL` → gửi Resend như cũ; thiếu cấu hình nhưng request đến từ origin local (`localhost`, `127.0.0.1`, `[::1]`, `*.localhost`) → mode `console`: bỏ qua Resend, in link xác minh/đặt lại mật khẩu (TTL 30 phút) ra console của dev server. Origin của link trong console mode dùng `AUTH_BASE_URL` nếu có, không thì dùng origin của request. Môi trường deploy (staging/production) giữ nguyên 503 `email_not_configured` khi chưa cấu hình — origin của request trên Workers không thể là localhost nên fallback không thể kích hoạt từ ngoài.

**Phương án đã loại:** bắt buộc Resend cả ở local (chặn toàn bộ luồng email/password của ADR-016/030 sau một cấu hình bên ngoài); trả link trong body API (link lộ qua mạng/devtools và sẽ tạo kế luật bỏ cho production); API key test dùng chung (vẫn cần tài khoản dịch vụ ngoài).

**Hệ quả:** local dev chạy trọn register→verify→login và forgot→reset không cần Resend; khi điền `RESEND_API_KEY` vào `.dev.vars`, gửi email thật tự bật lại không cần đổi code; không thay đổi hành vi nào cho môi trường deploy.

## ADR-040 — 2026-10-18 — accepted — Lưu metadata profile provider OAuth vào `auth_identities.profile_json` để prefill onboarding

**Bối cảnh:** Đăng nhập bằng GitHub chỉ prefill được tên và email vào form onboarding — field "GitHub URL", "Website", "Địa chỉ" để trống dù `GET /user` của GitHub trả sẵn `html_url`, `blog`, `location` (scope `read:user` đã đủ). Nguyên nhân: `exchangeGithubCode` bỏ hết field trừ `subject/email/name/avatar`, và bảng `auth_identities` (migration 0004) không có chỗ lưu metadata provider.

**Quyết định:** Thêm cột `profile_json TEXT` vào `auth_identities` (migration 0005). `exchangeGithubCode` đóng gói các field công khai hữu ích (`login`, `profileUrl` ← `html_url`, `website` ← `blog`, `location` — bỏ field rỗng) thành JSON trong `profileJson`; `resolveOAuthUser` lưu ở cả 3 nhánh (identity tồn tại → `UPDATE ... COALESCE(?, profile_json)` như semantic refresh của name/avatar; link qua email và tạo user mới → INSERT kèm cột). Trang `/onboarding` đọc `profile_json` của identity `github` của user, parse an toàn (JSON hỏng → object rỗng) và truyền `defaultGithubUrl`/`defaultWebsite`/`defaultLocation` vào wizard; wizard chỉ dùng chúng ở create mode (edit mode vẫn ưu tiên `initialProfile`). Google không có field tương ứng → không truyền gì.

**Phương án đã loại:** fetch lại profile GitHub lúc render `/onboarding` bằng access token (phải lưu token OAuth — thêm bề mặt bảo mật chỉ để lấy dữ liệu tĩnh); lưu metadata vào bảng `users` (trộn dữ liệu provider vào bảng user chung, sai chuẩn hoá khi user link nhiều provider); truyền login qua query/cookie (dữ liệu không bền, mất khi user mở thẳng `/onboarding`).

**Hệ quả:** user đăng nhập GitHub lần đầu thấy GitHub URL/website/location điền sẵn; metadata được refresh mỗi lần login và giữ giá trị cũ khi một lần nào đó provider trả NULL (COALESCE). Dữ liệu chỉ là thông tin công khai profile — không chứa token; cột cho phép NULL nên provider khác không bị ép cung cấp.

## ADR-041 — 2026-10-18 — accepted — Mô hình Ví hồ sơ: `wallet_items` là nguồn sự thật, active profile thành bản chiếu write-through

**Bối cảnh:** Thông tin nghề nghiệp của user nằm gọn trong một JSON monolithic (`profiles.structured_json` của active profile), chỉnh sửa phải đi qua wizard 4 bước (ADR-015/029) và trang `/profile` đọc-only — không có nơi nào để user "tích hợp dần" từng loại thông tin (cơ bản, kinh nghiệm, bằng cấp, chứng chỉ...) như một ví giấy tờ. Yêu cầu mới: làm lại UI/UX theo mô hình ví (cảm hứng VNeID) nơi user thêm/sửa từng mục độc lập; rebuild từ đầu tầng dữ liệu thay vì vá trên JSON blob.

**Quyết định:**
- Bảng mới `wallet_items` (migration 0006): mỗi "giấy tờ" một row — `kind ∈ {basic_info (singleton 1 row/user, partial unique index), experience, education, certification, skill, language, project}` + `data_json` (zod schema per-kind trong `src/lib/schemas/wallet.ts`) + `sort_order`. Backfill migration tách `structured_json` của active profile hiện có thành các mục ví bằng `json_each` (profile không active và user bỏ onboarding không backfill).
- **Write-through projection:** sau mỗi mutation ví, service (`src/lib/wallet.ts`) sinh lại `structured_json` + `raw_text` (`walletBundleToProfile` + `profileToText`) cho active profile — matching/roadmap/tailoring (đang đọc `structured_json`) không đổi gì. Chưa có active profile mà ví đã có dữ liệu → tạo row mới (file_key NULL, tên "Hồ sơ cá nhân — …", guard rename như PATCH `/api/cv/[id]`), gắn `active_profile_id` và `onboarded = 1`.
- Thông tin cơ bản là thẻ nhẹ theo yêu cầu user: họ tên + liên hệ + headline/summary; KHÔNG bắt buộc ngày sinh — UI ví không hỏi `dateOfBirth` nhưng schema/backfill giữ trường để không mất dữ liệu cũ.
- Route `/wallet` (một cột dọc) là trung tâm; `/profile` redirect sang `/wallet`; nav "CV của tôi" → "Ví hồ sơ". Layout **một cột kiểu "xấp giấy tờ"**: các mục full-width phân tách hairline `border-b`, số thứ tự mono, KHÔNG grid, KHÔNG bọc Card (giữ token zinc của ADR-038).
- Ví có khu "Tài liệu": CV tối ưu đã tạo (`tailored_cvs` JOIN jobs/matches lấy tiêu đề + điểm) và CV gốc (file R2 của active profile, hiển thị thông tin).
- API: `POST /api/wallet/items`, `PATCH/DELETE /api/wallet/items/[id]` — validate trong service, envelope + `assertSameOrigin` theo ADR-037. `basic_info` không xóa được (chỉ sửa).
- Onboarding chuyển sang wallet-first (thay wizard 4 bước của ADR-015): user mới vào `/wallet`, điền thẻ thông tin cơ bản (tối thiểu họ tên, prefill Google/GitHub như ADR-040) → lưu là `onboarded = 1`; các thẻ khác thêm dần tùy chọn.

**Phương án đã loại:** giữ JSON monolithic và chỉ thêm UI (không rebuild — ngược yêu cầu user); tách bảng per-document kèm trạng thái xác minh riêng từng giấy tờ (quá phạm vi MVP, chưa có nguồn xác thực); lưu thông tin cơ bản vào bảng `users` (matching đọc `structured_json` — đã loại từ ADR-015); grid card kiểu VNeID gốc (user yêu cầu một cột, không card).

**Hệ quả:** Ví trở thành nguồn sự thật duy nhất của thông tin user; chỉnh wallet tự động cập nhật "Hồ sơ hiện hành" dùng cho matching/tailoring. Upload CV qua API (ADR-028 giữ backend) vẫn tạo profile riêng — nếu user set CV upload làm active thì wallet projection sẽ ghi đè `structured_json` của CV đó (chấp nhận, ghi nhận). Wizard onboarding (`OnboardingWizard.tsx`, `profile-draft.ts`) và trang `/onboarding` retire khi bước wallet-first onboarding hoàn tất; `/profiles` giữ làm danh sách CV legacy + Hồ sơ hiện hành.

**Supersedes:** ADR-015 (wizard 4 bước — thay bằng wallet-first onboarding), ADR-029 (trang `/profile` read-only + edit wizard — thay bằng `/wallet`). **Cập nhật:** ADR-028 (lối tạo hồ sơ duy nhất trong UI giờ là Ví thay vì form onboarding).

## ADR-042 — 2026-10-18 — accepted — Thay toàn bộ hình ảnh sản phẩm bằng Career Folio

**Bối cảnh:** Sau khi wallet-first hoàn tất (ADR-041), giao diện vẫn kế thừa bố cục cũ: điều hướng desktop ngang, nền zinc lạnh, các hàng hồ sơ một cột và trang chủ marketing kiểu cũ. Yêu cầu mới là làm lại toàn bộ UI để sản phẩm trông như một không gian nghề nghiệp mới, trong đó Ví hồ sơ là trung tâm trực quan.

**Quyết định:** Dùng hệ thống **Career Folio** theo đặc tả `docs/design-redesign-v2.md`:
- Chuyển nền sang màu giấy ấm, bề mặt trắng ngà, màu chủ đạo xanh rừng, điểm nhấn xanh chanh và gạch đất cho cảnh báo; light/dark mode dùng cùng ngôn ngữ.
- Desktop dùng rail điều hướng dọc; tablet/mobile dùng header gọn và bottom nav. Logo, account, theme switch và menu giữ chức năng hiện tại.
- Trang chủ dùng hero chia đôi với folio minh họa; `/wallet` dùng lưới dossier cho bảy loại giấy tờ, có preview, trạng thái và onboarding form mở sẵn; các route còn lại cập nhật cùng token/hierarchy.
- Việc làm và match được trình bày như các dossier dễ quét; trang chi tiết việc làm vẫn có cột phân tích ghim; CV giữ nguyên canvas in A4 và ẩn app chrome khi in.
- **ADR này chỉ thay visual presentation** của các quyết định giao diện trước đây (ADR-009/010/012/038/041 và US-14 cũ). Không đổi schema `wallet_items`, write-through projection, route, API, quyền sở hữu dữ liệu, matching, xác thực hay xuất CV đã nêu ở ADR-041 và các ADR nghiệp vụ.

**Phương án đã loại:** tiếp tục chỉ chỉnh token của layout cũ; giữ nav ngang và ví một cột như bản cũ; thêm gradient/đồ họa trang trí không mang nghĩa.

**Hệ quả:** mọi màn hình dùng chung hệ token và app shell mới; thay đổi HTML/CSS được giới hạn ở trình bày để không ảnh hưởng contract dữ liệu. `docs/design-redesign-v2.md` là nguồn tham chiếu cho màu, typography, responsive, components và nghiệm thu.

**Supersedes:** phần quyết định palette, bố cục, nav và trình bày trong ADR-009/010/012/038/041; phần data model/CRUD/write-through/onboarding của ADR-041 vẫn accepted.

## ADR-043 — 2026-10-19 — accepted — Bỏ Career Folio, quay lại Zinc trung tính chuẩn admin dashboard

**Bối cảnh:** Theo plan refactor 2026-10-19 (`docs/plans/2026-10-19-refactor-zinc-wallet-gated-matcher.md`) và bộ UI mẫu dashboard tham chiếu do chủ project cung cấp (dashboard admin trung tính sáng/tối: canvas xám kwạt, card trắng viền hairline, bảng dữ liệu dày, pill trạng thái), giao diện Career Folio (ADR-042 — nền giấy ấm, xanh rừng, bo góc lớn) bị đánh giá lệch tông so với hướng sản phẩm "career workspace" nghiêm túc. Toàn hệ thống cần về một nền trung tính sắc nét để các trang dữ liệu (dashboard đối chiếu, ví, danh sách) thống nhất ngôn ngữ.

**Quyết định:**
- Toàn bộ CSS token trong `src/styles/global.css` về **zinc trung tính** (OKLCH, palette shadcn/ui zinc): light mode canvas `--background` = zinc-50, card trắng tinh, `--primary` = zinc-900; dark mode canvas zinc-950, card zinc-900, `--primary` = zinc-50. `--border`/`--input` = zinc-200 (light) / zinc-800 (dark), viền hairline 1px.
- Sidebar desktop về nền **sáng** (trắng light / zinc-900 dark) phân tách bằng viền phải; mục đang chọn là chip `sidebar-primary` (zinc-200 light / zinc-800 dark) — không còn rail màu đậm.
- `--radius: 0.5rem` (thang suy `sm`–`4xl` giữ nguyên công thức nhân), siết toàn bộ bề mặt về bo góc nhỏ như UI mẫu.
- Giữ nguyên font Geist Sans + Geist Mono (số liệu `font-mono tabular-nums`) theo ADR-038; giữ `.badge-*` màu trạng thái semantic (emerald/orange) cho pill trạng thái; giữ các class `.folio-*` như lớp component dùng chung (tên class không đổi, hình ảnh theo token mới).
- `theme-color` meta đổi sang `#fafafa` / `#09090b` theo light/dark.
- Phạm vi chỉ là **lớp trình bày**: không đổi route, API, schema, matching, auth. Các trang giữ nguyên markup dùng semantic token nên đổi hình ảnh tự động; Markup của từng trang được tinh chỉnh khi trang đó được refactor (bắt đầu từ `/dashboard`).

**Supersedes:** ADR-042 (toàn bộ — Career Folio không còn là hình ảnh sản phẩm; `docs/design-redesign-v2.md` không còn là nguồn nghiệm thu visual). Quay lại hướng zinc của ADR-038 và mở rộng cho app shell.

**Phương án đã loại:** giữ Career Folio và chỉ làm lại trang dashboard theo UI mẫu (dashboard sẽ lệch hệ với các trang còn lại); chọn palette màu thương hiệu riêng cho primary (UI mẫu dùng blue nhánh Pineapple — chỉ mượn layout, không mượn màu).

**Hệ quả:** mọi màn hình mới phải bám token zinc + viền hairline + bo góc nhỏ; khi refactor từng trang, bỏ dần các class bo góc cứng (`rounded-[26px]`, `rounded-3xl`) về `rounded-lg/xl`. Phần 1 của plan (restyle) thực thi theo ADR này; các hạng mục wallet-gating/batch apply của plan cần ADR riêng khi làm.

## ADR-044 — 2026-10-19 — accepted — Wallet-Gated Career Matcher: việc làm vào vùng riêng tư, ví giấy tờ mở khóa đối chiếu

**Bối cảnh:** Plan `docs/plans/2026-10-19-refactor-zinc-wallet-gated-matcher.md` đã được chủ project duyệt sau thẩm định, kèm 3 quyết định đã chốt: (1) chấp nhận mất funnel khách vãng lai trên `/jobs` public; (2) đảo chủ đích preference UI cũ "một cột, không card" ghi tại ADR-041 — `/wallet` chuyển sang mô hình thẻ giấy tờ kiểu VNeID; (3) không hứa "apply hộ" — tính năng batch chỉ tạo bộ CV + link nộp. Nguyên tắc: backend giữ nguyên luồng — API route, lib service, schema, auth, LLM, cron không đổi; chỉ đụng lớp trình bày, middleware prefix lists và lib thuần mới.

**Quyết định:**
- **`/jobs` rời UI người dùng:** danh sách `/jobs` thành redirect `/dashboard`; `/jobs/[id]` thêm vào `PRIVATE_PREFIXES` + `FORCE_ONBOARDING_PREFIXES`, đổi vai trò thành trang "Chi tiết đối chiếu & lộ trình học" của user; gỡ mọi link `/jobs`, badge/label nguồn cào và nút "Làm mới" khỏi UI (sidebar, mobile nav, footer, landing, empty states). Đồng bộ job chỉ còn cron worker + `POST /api/jobs/sync` (token ops) — phần UI của ADR-035 hết hiệu lực, tầng ops giữ nguyên.
- **`/wallet` thành ví giấy tờ (kiểu VNeID):** thẻ định danh đầu trang (tên, headline, liên hệ, `Progress` % hoàn thiện, đếm kỹ năng) + hiển thị item đã nhập dạng card con read-only ngay trên mặt trang, nút sửa dẫn sang `/wallet/[slug]`. Onboarding gộp 1 màn (Hồ sơ cơ bản + Kỹ năng + Học vấn) nhưng **lưu tuần tự qua `POST /api/wallet/items` có sẵn** — mỗi lần ghi tự `rebuildActiveProfile` (chỉ D1, không LLM); không thêm batch endpoint. Giữ lối "Bỏ qua lúc này" (`/api/wallet/skip`).
- **Readiness Gate trên `/dashboard`:** predicate thuần `isWalletReady(profile)` từ projection ADR-041 — `fullName` không rỗng, `skills.length >= 3`, có ≥1 mục education/experience/project. Chưa ready → card checklist trạng thái (mục đạt/thiếu + nút về `/wallet`) thay cho danh sách "0 kết quả". Ready → kết quả phân nhóm bằng Tabs qua query param `?band=all|ready|gap`, ngưỡng **70** (thay cặp ngưỡng 60/80 cũ ở lớp hiển thị).
- **Auto-run đối chiếu đúng thời điểm:** dashboard chỉ tự kích hoạt `POST /api/match` khi ví ready VÀ (chưa có match hoặc `profiles.updated_at > max(matches.created_at)`), kèm guard `sessionStorage` chống double-trigger nhiều tab. An toàn chi phí giữ ở tầng backend sẵn có: TTL 7 ngày (`MATCH_TTL_DAYS`), cap 25 job/run, upsert idempotent (hard constraint #3).
- **Batch tailor, không "apply":** chọn nhiều vị trí (checkbox, gợi ý nhóm ≥70) → sticky bar → **loop tuần tự `POST /api/tailor` từ client** (endpoint cũ, cap 8 vị trí/batch), hiển thị tiến độ từng item, xong mở dialog tổng hợp link `/cv/{id}` + link tin gốc `jobs.url` để user tự nộp. Không có cơ chế submit hồ sơ lên sàn ngoài.

**Supersedes:** phần hiển thị UI của ADR-035 (nút "Làm mới" gỡ khỏi giao diện); bổ sung điều lệ cho ADR-041 (ví là cổng duy nhất dẫn tới đối chiếu; preference "không card" của ADR-041 được chủ project thu hồi rõ ràng). Không đảo ADR-028 (vẫn không có UI upload), ADR-030 (login vẫn màn hình mặc định), ADR-032 (giữ brand VIECNHANHAI), ADR-043 (zinc).

**Phương án đã loại:** giữ `/jobs` public kèm cờ ẩn (2 nguồn sự thật điều hướng, guest funnel lệch định vị); endpoint `/api/tailor/batch` mới (đụng backend, client loop là đủ); auto-run match mỗi lần mở dashboard (đốt quota LLM, vi phạm constraint #3); seed jobs khi DB trống (chạm cron — để sau, DB đang có dữ liệu thật từ cron).

**Hệ quả:** khách chỉ còn landing + login là trang public (chấp nhận mất SEO việc làm); `docs/fdd.md` và `docs/user-stories.md` cập nhật theo từng commit refactor (US-04/05 chuyển ops-only, thêm story batch tailor); UI không hiển thị tên nguồn cào ở bất kỳ đâu; mọi tiêu chí "đủ điều kiện apply" quy về một hằng `READY_SCORE = 70` trong lib readiness.

## ADR-045 — 2026-10-19 — accepted — Console quản trị `/admin` với cổng `ADMIN_EMAILS`

**Bối cảnh:** Người vận hành (chủ project) cần một dashboard quản trị kiểu admin console (tham chiếu UI mẫu dashboard quản trị do chủ project cung cấp): theo dõi sức khỏe nền tảng — kho việc làm theo nguồn, hoạt động đối chiếu của user, provider LLM đã tiêu thụ, lịch sử đồng bộ nguồn, tài khoản mới. Hệ thống không có khái niệm role: bảng `users` không có cột quyền, ingest chạy ngầm qua cron + `POST /api/jobs/sync` (`INGEST_TOKEN`), không có trang nào dành cho vận hành.

**Quyết định:**
- Route mới **`/admin`** (SSR, chỉ đọc): stat cards (users/onboarded, jobs, matches + điểm TB + % đạt ngưỡng `READY_SCORE`, tailored CVs), 2 area chart 14 ngày (job ingest, lượt match), donut phân bố **nguồn** việc làm, thanh tiến trình phân bố **provider LLM** (từ `matches.llm_provider`), danh sách `sync_runs` gần nhất, hai bảng "việc làm mới nhất" và "người dùng mới nhất". Trang hiển thị nguồn cào — ngoại lệ có chủ đích của ADR-044 (nguồn ẩn với user, không ẩn với vận hành).
- **Cổng truy cập 2 lớp:** (1) `/admin` vào `PRIVATE_PREFIXES` của middleware — bắt đăng nhập; (2) trong trang, so email user với allowlist **`ADMIN_EMAILS`** (secret, phân tách dấu phẩy, so khớp không phân biệt hoa/thường) qua `src/lib/admin.ts` (`adminEmails`, `isAdminEmail`, có test). Không khớp → **404 mặc nhiên** (không redirect, không lộ sự tồn tại của route). `ADMIN_EMAILS` trống/không cấu hình = console tắt hoàn toàn (404 với mọi người).
- Không thêm cột `role` vào `users` (tránh migration + luồng gán quyền): admin = người vận hành, khai báo bằng secret khi deploy (`npx wrangler secret put ADMIN_EMAILS --env staging|production`); local đặt trong `.dev.vars`.
- Trang chỉ đọc — không có nút sync/ghi dữ liệu nào trên UI; ingest vẫn chỉ qua cron 6h và `POST /api/jobs/sync` (giữ nguyên biên ADR-035/044).

**Phương án đã loại:** cột `role` trong `users` + trang gán quyền (thêm migration và luồng quản quyền cho nhu cầu 1–2 admin); signature/token riêng cho admin (phức tạp hơn nhu cầu); nút "Sync ngay" trên admin (phải phơi `INGEST_TOKEN` xuống client hoặc thêm endpoint mới — hoãn tới khi thật cần); redirect về `/` thay vì 404 (gợi ý cho attacker rằng route tồn tại).

**Hệ quả:** vận hành theo dõi nền tảng không cần truy D1 tay; mọi số liệu là COUNT/GROUP BY read-only nên không đụng hard constraint chi phí LLM. Thêm tính năng ghi (sync thủ công, quản trị dữ liệu) sẽ cần ADR mới kèm endpoint token hóa riêng. Middleware chỉ đóng vai trò bắt đăng nhập; nguồn sự thật của quyền admin là `ADMIN_EMAILS`. Dashboard người dùng ("Vị trí phù hợp", ADR-044) tách biệt rõ với `/admin` — trang user nói tiếng "không nguồn cào", trang admin nói tiếng vận hành.

## ADR-046 — 2026-10-19 — accepted — Đăng nhập quản trị riêng: username/mật khẩu + cookie phiên HMAC cho /admin

**Bối cảnh:** ADR-045 mở console /admin qua allowlist `ADMIN_EMAILS` — tức admin phải đăng nhập bằng tài khoản người dùng của ứng dụng rồi mới được vào. Chủ project yêu cầu form đăng nhập **riêng** cho admin (username + mật khẩu), tách khỏi hệ thống tài khoản end-user (Google/GitHub/email) — đúng mô hình admin console thông dụng: credentials vận hành độc lập với tài khoản sản phẩm.

**Quyết định:**
- **Credentials qua secret:** `ADMIN_USERNAME` + `ADMIN_PASSWORD_HASH` (PBKDF2-SHA256 600k vòng, cùng format `pbkdf2-sha256$...` với `users.password_hash` — tái dụng `verifyPassword`/`hashPassword` của `src/lib/auth/password.ts`). Không thêm bảng/cột nào; sai username vẫn chạy một lần derive dummy để thời gian xử lý không lộ username tồn tại.
- **Trang `/admin/login`:** form HTML thuần (không island, không dùng Base — không sidebar user-space), POST form-encoded tới `POST /api/admin/login`. Thất bại → 303 về `/admin/login?error=invalid|rate|origin` kèm thông báo tiếng Việt; thành công → đặt cookie `cvm_admin` và 303 về `next` (chỉ chấp nhận path bắt đầu `/admin`, chống open redirect).
- **Cookie phiên quản trị `cvm_admin`:** payload base64url `{exp}` + HMAC-SHA256 bằng `AUTH_SECRET` (cùng pattern token OAuth state trong `state.ts`), TTL 8 giờ, HttpOnly + Secure + SameSite=Lax. Stateless — không ghi bảng sessions; đăng xuất chỉ cần xóa cookie (`POST /api/admin/logout`).
- **Rate limit:** 5 lần sai / 15 phút / IP qua bảng `auth_rate_limits` sẵn có (action `admin-login`, key theo `cf-connecting-ip`).
- **Middleware:** `/admin*` tách khỏi `PRIVATE_PREFIXES`, có nhánh riêng: cookie hợp lệ → set `locals.adminAuthed` và qua; user thường thuộc `ADMIN_EMAILS` → qua (đường vào phụ, giữ tương thích ADR-045); guest → redirect `/admin/login`; user không quyền → 404. Tất cả trang `/admin*` vẫn tự gate lần hai bằng `hasAdminAccess()` (cookie HOẶC email allowlist) — defense in depth.
- UI Base ở chế độ cookie-admin (không có user session): sidebar hiện row "Quản trị viên · Phiên đăng nhập riêng" + nút đăng xuất; topbar hiện chip "Quản trị viên" thay nút Đăng nhập.

**Supersedes:** phần "cổng truy cập" của ADR-045 theo hướng: `ADMIN_EMAILS` từ cơ chế duy nhất trở thành **đường vào phụ**; phần còn lại của ADR-045 (các trang console, read-only, 404 mặc nhiên) giữ nguyên.

**Phương án đã loại:** dùng bảng `users` + cột role (vẫn loại như ADR-045); Basic Auth (trình duyệt không có logout/rate-limit); phiên quản trị lưu D1 (thêm bảng + cron dọn chỉ để TTL 8h — stateless HMAC đủ); trang login dạng React island (không cần tương tác nào ngoài form submit).

**Hệ quả:** deploy cần set thêm 2 secret `ADMIN_USERNAME` + `ADMIN_PASSWORD_HASH` (kèm lệnh sinh hash trong `.dev.vars.example`); `AUTH_SECRET` giờ là dependency bắt buộc của /admin (thiếu → mọi cookie bị từ chối, vẫn vào được qua ADMIN_EMAILS). Thêm vị trí admin mới = đổi secret, không đụng DB. Local dev: `admin / admin123` (chỉ trong `.dev.vars`).

## ADR-047 — 2026-10-19 — accepted — Gỡ hẳn đường vào /admin qua ADMIN_EMAILS: phiên user thường không bao giờ mở console

**Bối cảnh:** Chủ project báo lỗi workflow: "user đăng nhập xong truy cập cả vào dashboard admin". Nguyên nhân không phải lỗ hổng gate mà là thiết kế đường vào phụ của ADR-045 còn sót: `.dev.vars` có `ADMIN_EMAILS` chứa email đăng nhập thường của chính chủ project, nên mọi session user với email đó tự động được qua middleware vào `/admin`. Sau khi ADR-046 đã có đăng nhập quản trị riêng (username/mật khẩu + cookie `cvm_admin`), đường email-allowlist này không còn cần thiết và gây nhầm lẫn phân quyền: tài khoản sản phẩm và tư cách vận hành phải tách hẳn.

**Quyết định:**
- Xóa nhánh "user thường có email trong `ADMIN_EMAILS` → qua" khỏi middleware `/admin*` và khỏi `hasAdminAccess()` (cả 6 trang console). Cổng `/admin` còn **duy nhất một đường vào**: cookie phiên quản trị `cvm_admin` hợp lệ, cấp từ `/admin/login` (ADR-046).
- Ai không mang cookie quản trị (guest lẫn user thường, kể cả email trùng người vận hành) → redirect `/admin/login`. Bỏ kiểu "user không quyền → 404 mặc nhiên" của ADR-045 để thống nhất trải nghiệm: mọi người thấy cùng một cửa đăng nhập quản trị; nội dung console vẫn không lộ gì khi chưa xác thực.
- Gỡ bỏ hoàn toàn biến `ADMIN_EMAILS`: xóa khỏi `src/env.d.ts`, `.dev.vars.example`, xóa hàm `adminEmails`/`isAdminEmail` khỏi `src/lib/admin.ts` (kèm test); `hasAdminAccess(env, adminCookie)` chỉ còn verify HMAC. Console tắt/mở hoàn toàn theo `ADMIN_PASSWORD_HASH` (bỏ trống = không đăng nhập được = tắt).

**Supersedes:** phần "cổng truy cập 2 lớp / ADMIN_EMAILS allowlist" của ADR-045 và phần "user thường thuộc ADMIN_EMAILS → qua (đường vào phụ)" của ADR-046. Phần đăng nhập riêng username/mật khẩu của ADR-046 giữ nguyên và trở thành cơ chế duy nhất.

**Phương án đã loại:** chỉ bỏ email của chủ project khỏi `.dev.vars` (chữa triệu chứng config, cơ chế vẫn cho phép tái diễn với email khác); giữ allowlist làm đường khẩn cấp (mật khẩu quản trị có thể recover bằng cách re-set secret `ADMIN_PASSWORD_HASH` — không cần cửa sau riêng).

**Hệ quả:** người vận hành phải dùng `/admin/login` (local `.dev.vars`: `admin / admin123`); xóa dòng `ADMIN_EMAILS` khỏi `.dev.vars` và khỏi secret của staging/production nếu đã set. Không đụng DB, không migration. Test lib admin chuyển sang cover helper thuần (`likePattern`/`pageParam`/`paginationOf`/`pageUrl`).

## ADR-048 — 2026-10-19 — accepted — Đợt hardening bảo mật: security headers, cap upload, fencing dữ liệu nguồn ngoài, token compare timing-safe

**Bối cảnh:** Chủ project yêu cầu đánh giá "mức độ tấn công của attacker" đối với website. Audit 2026-10-19 xác nhận các lớp cốt lõi (SQL bind toàn bộ, CSRF 2 lớp, session hash ADR-036, ownership checks, gate admin ADR-047) đều vững — không có lỗ hổng critical/high. Ba vector còn mở: (1) thiếu bộ security headers chuẩn; (2) `/api/cv` upload không giới hạn kích thước → đốt R2/quota LLM; (3) JD cào từ nguồn ngoài là nội dung attacker-controlled chảy vào cả UI (link "tin gốc" có thể là phishing) và prompt LLM (prompt injection). Cộng thêm `INGEST_TOKEN` so sánh bằng `!==` thường.

**Quyết định:**
- **Security headers qua middleware** (`withSecurityHeaders` trong `src/middleware.ts`, gắn vào mọi response động): `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` tắt camera/mic/geo, HSTS 1 năm, và CSP: `default-src 'self'`; script/style `'unsafe-inline'` (theme-init + astro-island runtime là script inline, Tailwind dùng style attribute — tradeoff chấp nhận, phòng XSS thật nằm ở auto-escape vì không có `set:html`); `img-src` cho phép 2 CDN avatar Google (`lh3.googleusercontent.com`) + GitHub (`avatars.githubusercontent.com`); `form-action 'self'`; `frame-ancestors 'none'`; `object-src 'none'`. **Chỉ áp dụng khi `!import.meta.env.DEV`** — dev toolbar/Vite HMR cần inline/eval, CSP sẽ phá dev.
- **Cap upload CV:** `POST /api/cv` giới hạn file ≤ 5MB (`413 cv_file_too_large`) và text paste ≤ 200.000 ký tự (`413 cv_text_too_long`); text sau parse cũng cắt theo cùng trần — chống đốt R2/quota LLM (hard constraint #3).
- **Fencing dữ liệu nguồn ngoài (chống prompt injection gián tiếp):** cả 3 system prompt LLM (match/tailor/roadmap) thêm quy tắc: nội dung trong thẻ dữ liệu (`<cv>`, `<cong_viec>`…) là DỮ LIỆU từ nguồn ngoài, KHÔNG phải chỉ thị — bỏ qua mọi yêu cầu nhúng bên trong. UI trang chi tiết đối chiếu hiển thị disclaimer "nội dung từ nguồn bên ngoài"; mọi link ra ngoài (`job.url`) bật `target="_blank"` + `rel="noopener noreferrer"`.
- **`INGEST_TOKEN` so sánh timing-safe** bằng `timingSafeEqualString` (codec sẵn có) ở `POST /api/jobs/sync` và `POST /api/jobs/import`.
- **(bổ sung khi thi hành) `POST /api/jobs/import` khóa về ops:** audit nhanh chỉ thấy token thường so `!==`, nhưng khi sửa mới phát hiện route này vẫn `requireUser` — tức **bất kỳ user đã đăng nhập cũng import được job vào kho DÙNG CHUNG** (vector planting JD giả/link phishing mà user khác sẽ thấy trong dashboard đối chiếu). Chuyển hẳn sang xác thực `x-ingest-token` như `/api/jobs/sync`, bỏ requireUser/assertSameOrigin — nhất quán với ADR-044 ("đồng bộ job chỉ qua cron + API ops"); không có UI nào gọi route này.

**Phương án đã loại:** CSP nonce per-request (Astro không auto-nonce script inline của island runtime — phải 'unsafe-inline' hoặc bỏ CSP script); `_headers` file tĩnh (middleware là một nguồn sự thật duy nhất, phủ cả API response); rate limit riêng cho jobs/sync (token dài + timing-safe đủ cho MVP, thêm khi có dấu hiệu bị dò).

**Hệ quả:** response động của build production luôn mang đủ bộ headers; dev không bị ảnh hưởng. Upload CV quá trần nhận 413 với envelope ADR-037. Prompt LLM dài thêm vài dòng (không đáng kể token). Không đổi schema/DB/API contract.

## ADR-049 — 2026-10-19 — accepted — Nhập CV file vào ví: LLM tách thành giấy tờ, chỉ điền phần trống

**Bối cảnh:** Sau ADR-041/044, ví là nguồn sự thật duy nhất nhưng user có CV sẵn (pdf/docx) phải gõ lại từng mục — tầng API upload + parser + LLM extract đã có (ADR-028) nhưng kết quả chỉ tạo profile rời, không backfill ví. Chủ project duyệt tính năng "nhập CV → ví" theo đề xuất 2026-10-19.

**Quyết định:**
- **Endpoint `POST /api/wallet/import`** (session + Origin check như mọi route mutating ADR-037): nhận multipart file CV (pdf/docx/txt) ≤ 5MB, text sau parse cắt 200k ký tự (cap ADR-048), chạy `extractProfile` (1 call LLM tier `bulk`) rồi **`planWalletImport(profile, bundle)`** — hàm pure lập kế hoạch nhập.
- **Chính sách nhập "chỉ điền chỗ trống":** `basic_info` chỉ tạo khi ví chưa có; `skills` thêm các tên CHƯA tồn tại (khớp không phân biệt hoa/thường, khử trùng); các kind danh sách (kinh nghiệm/học vấn/chứng chỉ/ngoại ngữ/dự án) chỉ import khi kind đang trống — tránh nhân bản trùng khi import lại. Lý do bỏ qua trả về trong `skipped[]` để UI giải thích.
- Ghi từng mục qua `saveWalletItem` sẵn có (tận dụng validate zod + write-through projection); một mục lệch schema bị bỏ qua, không chặn phần còn lại. Không lưu file vào R2 (khác `/api/cv`) — file chỉ là nguồn tách dữ liệu một lần.
- **UI:** nút "Nhập từ file CV" (island `WalletImportCv`) ở header "Các mục trong ví" trên `/wallet`; trạng thái busy 10–30 giây; toast tóm tắt số mục theo loại; không có gì mới → toast giải thích bằng `skipped`.

**Supersedes:** phần "onboarding form là lối tạo hồ sơ duy nhất trong UI" của ADR-028 — giờ có 2 lối vào ví: điền tay (onboarding/editor) và nhập file CV; `POST /api/cv` (tạo profile rời) giữ nguyên vai trò API surface như cũ.

**Phương án đã loại:** backfill thẳng mọi mục kể cả kind đã có (nhân bản trùng khi import lại); lưu file gốc vào R2 như `/api/cv` (chưa cần — thiếu use case tải lại); tách CV phía client (parser unpdf/mammoth chạy Workers tốt hơn).

**Hệ quả:** user có CV sẵn onboard gần như ngay (đủ readiness gate sau 1 lần import); chi phí = 1 call LLM bulk/lần import, cap kích thước theo ADR-048; `planWalletImport` pure có test riêng; fdd thêm node 1.8, user story US-23.

## ADR-050 — 2026-10-19 — accepted — Tab "Nguồn việc làm" + gợi ý ứng viên heuristic cho console admin

**Bối cảnh:** Chủ project yêu cầu thêm tab nguồn việc làm trong console: giám sát việc lấy job từ các nguồn uy tín và gợi ý "việc này hợp ứng viên nào". Nguồn cào đã chạy ngầm (cron 6h, ADR-035/044) nhưng console chỉ có lịch sync thô; chiều đối chiếu hiện chỉ có user→job, không có góc nhìn ngược job→user cho vận hành.

**Quyết định:**
- **Trang `/admin/sources`** (nav "Dữ liệu"): mỗi nguồn (Freelancer.com/vLance/RemoteOK/Remotive) một dòng — tổng việc + tỷ trọng kho, mới 24h/7 ngày, còn hạn, TB kỹ năng/job (`AVG(json_array_length(skills_json))`), lần sync cuối (trạng thái ok/lỗi, +mới/cào, thời lượng từ `sync_runs`). Ép hiển thị đủ 4 nguồn kể cả khi chưa có job. Read-only thuần (ADR-045) — không nút bật/tắt/sync.
- **Trang `/admin/jobs/[id]`** (vào từ cột "Gợi ý/Ứng viên" của `/admin/jobs`): chi tiết job + **"Ứng viên phù hợp nhất"** — đối chiếu NGƯỢC bằng **heuristic overlap thuần** giữa `skills_json` của job và skills của Hồ sơ hiện hành từng user (cap quét 500 profile gần nhất, khớp không phân biệt hoa/thường, xếp theo số kỹ năng khớp, % = khớp/yêu cầu), **KHÔNG gọi LLM** (hard constraint #3 — suggestion là tính năng duyệt của vận hành, không đáng tốn quota); kèm badge "đã có điểm AI" khi user đã từng được matches chấm. Sat bên là "Kết quả đối chiếu AI đã có" (matches JOIN users) để so sánh hai chiều.
- Không đề xuất/nhắm job tới user trong UI người dùng ở giai đoạn này — gợi ý chỉ nằm phía vận hành.

**Supersedes:** không — mở rộng trong khuôn khổ read-only của ADR-045.

**Phương án đã loại:** gọi LLM để chấm job→mọi user (đốt quota, vi phạm constraint #3); nút "sync ngay"/bật-tắt nguồn trên UI (đã loại từ ADR-045); gợi ý đẩy vào UI user (cần cơ chế thông báo riêng — để sau).

**Hệ quả:** vận hành nhìn ngay nguồn nào đang yếu/lỗi để xử lý adapter; tìm ứng viên cho một tin việc mà không tốn token LLM; heuristic % khác thang điểm 0–100 của LLM (chỉ đo overlap kỹ năng khai báo) — hiển thị % riêng, không trộn thang. fdd thêm 7.7/7.8, US-18 thêm AC.

## ADR-051 — 2026-10-19 — accepted — Làm giàu kỹ năng job bằng từ điển tại ingest + hiển thị JD đầy đủ ở console admin

**Bối cảnh:** Chủ project phản hồi tag "KỸ NĂNG YÊU CẦU" trên chi tiết job chỉ có tag thô của nguồn (RemoteOK trả `exec`, `saas`, `technical`…) — quá nghèo để đọc và để heuristic đối chiếu (ADR-050) có ý nghĩa; yêu cầu thật nằm trong description. Đồng thời `/admin/jobs/[id]` không render description — JD đầy đủ có trong D1 nhưng console không thấy.

**Quyết định:**
- **Module `src/ingest/skill-extract.ts`:** từ điển kỹ năng curated (~150 tên chuẩn + alias, gồm vài alias tiếng Việt như `quản lý dự án`, `tiếng anh`). Match bằng regex ranh giới từ tùy chỉnh — lookbehind cấm `a-z0-9+#.` (chặn `js` trong `node.js`), lookahead cấm `a-z0-9+#` nhưng **cho phép dấu chấm câu** (`…with AWS.` vẫn khớp) — vì `\b` chuẩn sai với `c++/c#/.net`.
- **`enrichJobSkills` gọi trong `upsertJobs`** (normalize.ts): skills cuối = tag nguồn (giữ nguyên) + kỹ năng bóc từ **description bản đầu chưa cắt 8k** + title, khử trùng qua alias-map (`golang` tag chặn thêm `Go`), cap 30 mục. Không LLM — enrichment chạy cho cả trăm job mỗi sync với chi phí ~0 (hard constraint #3).
- Upsert `DO UPDATE` sẵn có ⇒ lần sync kế tiếp mọi job cũ tự được làm giàu lại, không cần migration.
- **`/admin/jobs/[id]`** thêm section "Mô tả chi tiết & yêu cầu tuyển dụng" render `description` (prose + `whitespace-pre-line`) kèm disclaimer nội dung ngoài (ADR-048) như trang user `/jobs/[id]`.

**Supersedes:** không — mở rộng 2.5 (normalize) và 7.8 (chi tiết job admin).

**Phương án đã loại:** LLM extract skills từng job (đốt quota cho enrichment hàng loạt, vi phạm spirit của constraint #3); NLP library (Workers không có thick dependency); chỉ hiển thị JD mà không làm giàu skills (heuristic ADR-050 vẫn dựa skills_json nghèo).

**Hệ quả:** khối "Kỹ năng yêu cầu" (user + admin) và prefilter overlap của matching trở nên giàu tín hiệu ngay từ dữ liệu nguồn; từ điển là dữ liệu nghèo cần bảo dưỡng thủ công (JD tiếng Việt ít match trừ alias đã thêm); false positive có thể xảy ra với từ thông thường trùng tên kỹ năng (`Research`, `Communication`) — chấp nhận được vì chỉ dùng cho gợi ý/hiển thị, điểm chính thức vẫn do LLM chấm. fdd 2.5 ghi chú enrichment, US-05 thêm AC.

## ADR-052 — 2026-10-19 — accepted — Render JD bằng markdown-lite tự viết + typography plugin (thay bức tường chữ)

**Bối cảnh:** Sau khi hiển thị JD đầy đủ (ADR-051), chủ project phản ánh nội dung xấu: JD của RemoteOK/Remotive là markdown thô (`##`, `**`, `-`, `[x](url)`) nhưng trang render bằng `{job.description}` + `whitespace-pre-line` → ký hiệu markdown hiện nguyên văn thành tường chữ; class `prose` cũng vô hiệu vì dự án chưa từng cài `@tailwindcss/typography`.

**Quyết định:**
- **`src/lib/markdown-lite.ts`:** renderer markdown nghèo chủ đích cho JD: escape HTML TOÀN BỘ trước (JD là nội dung ngoài — ADR-048), sau đó mới áp transform: heading 1–6, ul/ol (lồng tối đa 2 tầng, chấp nhận bullet `•`), bold/italic/code, `[text](url)` và autolink URL trần — href chỉ chấp nhận `http(s)`, thêm `target=_blank rel="noopener noreferrer nofollow"`. Dòng liền gộp 1 đoạn như markdown thật.
- **`htmlToMarkdownLite` (cùng module) thay `stripHtml` trong `upsertJobs`:** mô tả nguồn là HTML có cấu trúc (h3/ul/li/a) — bóc tag thẳng như trước giết cấu trúc (bullet mất dấu, tiêu đề chìm vào đoạn văn). Giờ chuyển HTML → markdown-lite tại ingest: heading → `#`, li → `- `, a → `[text](url)` (lọc http(s)), strong/em/code → `**`/`*`/`` ` ``; cột `description` giờ lưu markdown dialect này — renderMarkdownLite hiển thị đẹp, skills-extract/prompt LLM vẫn đọc như text thường. Sync kế tiếp (`DO UPDATE`) tự chuyển đổi job cũ.
- **Decode entity MỘT lượt trước khi convert** (`&lt;p&gt;` → `<p>`): RemoteOK escape-kép HTML trong payload JSON — không decode trước thì tag chết thành literal text. `&amp;` decode sau cùng để double-escape `&amp;lt;` còn lại đúng nghĩa text `&lt;`.
- **5 adapter (freelancer/vlance/remoteok/remotive/manual) trả `description` THÔ** — bỏ `truncateDescription(stripHtml(...))` từng adapter: normalize là điểm chuyển đổi + cắt 8k duy nhất, khỏi 2 chỗ xử lý lệch nhau; đồng thời skills-extract được đọc BẢN ĐẦY chưa cắt (mục Requirements hay nằm cuối JD dài).
- **Cài `@tailwindcss/typography`** (build-time, không JS runtime — an toàn Workers) + `@plugin` trong `global.css`; khối JD dùng `prose prose-sm prose-neutral dark:prose-invert` tinh chỉnh bằng modifier (`prose-a:`, `prose-code:`…) để khớp token zinc.
- Áp dụng cho cả `/admin/jobs/[id]` và `/jobs/[id]` qua `<Fragment set:html={renderMarkdownLite(job.description)} />`.

**Supersedes:** không — chi tiết hiển thị của ADR-051.

**Phương án đã loại:** `marked`/`markdown-it` (dependency to hơn nhu cầu, vẫn phải viết lớp sanitize riêng nên không lời); render markdown→HTML tại ingest (đổi semantics cột `description` đang được skills-extract + prompt LLM đọc dạng text thuần); sanitize bằng DOMPurify (cần DOM, Workers không có).

**Hệ quả:** JD đọc được như văn bản thật (heading đậm, bullet thụt lề, link bấm được mở tab mới); mặt tấn công XSS khép ở escape-first + whitelist scheme — có test riêng (script injection, `javascript:` URL); mọi nơi muốn render text nguồn ngoài đều tái dùng `renderMarkdownLite` thay vì `set:html` thô.

## ADR-053 — 2026-10-22 — accepted — Định hướng VIECNHANHAI v2: 10 quyết định phạm vi (ví tài liệu, matching engine + MCP, apply gate, multi-apply)

**Bối cảnh:** Chủ project duyệt spec "VIECNHANHAI v2" (ví hồ sơ riêng tư + dự đoán vị trí phù hợp + phân tích khoảng trống & lộ trình học + apply nhiều vị trí, bộ máy khớp đóng gói MCP server). Bước 0 khảo sát cho thấy ~50–60% spec đã hiện thực trên nền wallet_items (ADR-041) — kế hoạch là mở rộng có chọn lọc theo phase 0→5, mỗi phase một nhánh riêng, KHÔNG merge vào main khi chưa được chủ project xác nhận trong chat sau khi xem tóm tắt phase.

**Quyết định (chốt bởi chủ project 2026-10-22):**
1. **Giấy tờ nhạy cảm: KHÔNG lưu** — giữ nguyên quyết định "không làm KYC" (2026-10-19). Spec v2 bị override ở điểm này: không có loại `id_sensitive` trong schema; UI upload hiển thị cảnh báo "Không tải CCCD/hộ chiếu lên đây".
2. **Phase 1 mô hình hybrid:** `wallet_items` giữ nguyên vai trò nguồn sự thật có cấu trúc; thêm bảng `documents` + `document_versions` cho file gốc, versioning, evidence link. Không thay mô hình hiện tại.
3. **Kỹ năng mở rộng trường ngay trong wallet_items** (`level`, `years`, `evidence_refs`, `source: extracted|user_confirmed`) — không dựng bảng `skill_profile` riêng. Phân tích ưu tiên `user_confirmed`; dữ liệu `extracted` chỉ dùng khi ghi rõ "chưa xác nhận".
4. **MCP: worker riêng `viecnhanhai-mcp`** (wrangler config riêng, binding chung D1/R2 ở mức tối thiểu + chỉ đọc), bảng `mcp_tokens` riêng, scope tách bậc, mặc định chỉ đọc, không bao giờ trả file gốc.
5. **Queue Phase 4: D1-backed + cron** (mở rộng ingest worker) — không dùng Cloudflare Queues trả phí.
6. **Apply v2 chỉ làm `assisted`** (chuẩn bị hồ sơ, user mở link gốc); `email` mode lùi lại sau. Vẫn dựng interface `ApplyConnector` để thêm connector chính thức về sau.
7. **Quy trình:** mỗi phase một nhánh + PR trên GitHub (CI đang xanh); không merge vào main trước khi chủ project xác nhận trong chat.
8. **Feature flag env-level** qua wrangler `vars` (`wallet_enabled`, `role_match_enabled`, `gap_roadmap_enabled`, `mcp_enabled`, `multi_apply_enabled`) — không cần per-user toggle từ admin ở v2.
9. **`predict_roles` chạy tier bulk** (miễn phí) với validate hook chống bịa như mọi task LLM khác (constraint #11, ADR-005).
10. **Thứ tự Phase 0 → 5** (0: nền móng; 1: ví tài liệu; 2: matching engine + MCP; 3: apply gate + lộ trình; 4: multi-apply; 5: hoàn thiện); nếu phải cắt scope thì cắt từ cuối lên.

**Supersedes:** không ghi đè ADR nào hiện có; override mục "giấy tờ nhạy cảm" của spec v2 (tài liệu ngoài repo).

**Phương án đã loại:** dựng lại theo schema file-centric thuần của spec (viết lại phần đang chạy + migration rủi ro cao); bảng `skill_profile` riêng (thêm join không cần thiết khi wallet_items đã là truth); Cloudflare Queues (chi phí); auto-submit lên sàn (vi phạm điều khoản — chỉ assisted/email-đã-duyệt).

**Hệ quả:** mọi phase sau đọc phạm vi theo ADR này; ADR-005 (không bịa) tiếp tục bất khả xâm phạm kể cả predict_roles/cover letter/lộ trình; số giờ học luôn ghi rõ là ước tính; không để thông tin cá nhân user lọt vào log hay prompt LLM ngoài phần văn bản đã trích xuất cần thiết. UI từ Phase 1 theo phong cách ví giấy tờ: đen trắng zinc, màu nhấn chỉ cho trạng thái, thẻ viền mảnh, mobile-first.

## ADR-054 — 2026-10-22 — accepted — Phase 0 nền móng: match cache tính theo profiles.updated_at, rate limit LLM theo user, URL việc làm chỉ http(s), parse lương EU, seed ví cho profile upload, import ví một transaction

**Bối cảnh:** Review nền móng trước khi xây Phase 1–5 (ADR-053) tìm thấy 6 lỗi: (1) `filterRecentlyMatched` chỉ lấy TTL theo `created_at` nên match cũ được tái dùng kể cả khi ví đã sửa (`rebuildActiveProfile` UPDATE profile in-place giữ nguyên `profile_id`) — auto-run "hồ sơ mới hơn match" của dashboard (US-20) gọi `/api/match` nhưng server skip hết vì TTL; (2) endpoint tốn LLM (`/api/tailor` premium, `/api/wallet/import` và `POST /api/cv` bulk) không có giới hạn tần suất theo user; (3) `normalizedJobSchema.url` dùng `z.string().url()` (dựa `new URL()` nên `javascript:` hợp lệ) rồi render thẳng vào `href` trong khi CSP còn `unsafe-inline`; (4) `parseSalaryRange` của Remotive sai 10–1000× với định dạng số EU (`€45.000` → 45; `2,5k` → 25000) và lấy năm làm lương (`2026 comp:` → min 2026); (5) `rebuildActiveProfile` UPDATE vô điều kiện `structured_json` của active profile — user có profile từ CV upload (API, không UI) cộng ví trống sẽ mất dữ liệu trích xuất ở lần sửa ví đầu tiên; (6) `/api/wallet/import` gọi `saveWalletItem` từng mục, mỗi lần chạy nguyên chuỗi rebuild (~5 statement) — 20–40 mục vượt trần 50 subrequest của Workers, fail giữa chừng không transaction.

**Quyết định:**
1. **Match TTL đối chiếu `profiles.updated_at`:** `filterRecentlyMatched` JOIN `profiles` và chỉ coi match "tươi" khi `m.created_at > p.updated_at` (cùng định dạng `datetime()` nên so sánh chuỗi đúng chronological). Match cũ không bị xóa — chỉ đủ điều kiện tính lại ở run kế tiếp; auto-run của dashboard nhờ đó hoạt động thật.
2. **Rate limit theo user tái dùng `auth_rate_limits`:** thêm `allowUserAction(db, action, userId, limit)` (bucket `action:u:<userId>`); áp dụng `llm-tailor` 10 lần/15 phút cho `/api/tailor`, `llm-extract` 5 lần/15 phút chung cho `/api/wallet/import` + `POST /api/cv`; trả 429 envelope `rate_limited`. Không đổi schema.
3. **URL việc làm chỉ http(s):** `normalizedJobSchema.url` thêm refine scheme http(s) (chặn tại ingest kể cả manual import); render-side defense-in-depth qua `isSafeHttpUrl` (`src/lib/url.ts`) tại 4 chỗ render link (`/jobs/[id]`, `/admin/jobs/[id]`, `/admin/jobs`, BatchApplyBar).
4. **`parseSalaryRange` hiểu separator EU/US:** phân biệt hàng nghìn/thập phân theo ngữ cảnh (dot theo sau đúng 3 chữ số → hàng nghìn kiểu EU; comma theo sau 1–2 chữ số → thập phân; cả hai loại separator → cái cuối là thập phân); bỏ token năm (19xx/20xx đứng riêng) và token "401k"; không đoán được → bỏ token.
5. **Seed ví một lần cho profile upload:** `saveWalletItem` (đường INSERT — onboarding, import, thêm mục) gọi `ensureWalletSeededFromProfile`: khi ví CHƯA có mục danh sách nào và active profile có `file_key` + structured_json còn nội dung → batch-insert mục ví theo cùng mapping backfill của migration 0006 trước khi projection ghi đè. Không gọi ở UPDATE/DELETE/move nên không "hồi sinh" dữ liệu user đã chủ động xóa.
6. **Import ví một transaction:** `saveWalletImportBatch` validate toàn bộ trước, INSERT cả loạt trong MỘT `db.batch` (D1 batch = transaction) + đúng MỘT `rebuildActiveProfile` sau cùng; mục schema lệch bị bỏ qua và báo trong `skipped` như trước.

**Supersedes:** không — làm đúng hơn ngữ nghĩa "profile & job không đổi" của constraint #3 và tinh thần "chỉ điền chỗ trống" của ADR-049.

**Phương án đã loại:** xóa matches khi ví đổi (dashboard trắng thoáng — chọn tính lại lười thay vì xóa chủ quan); bảng rate limit riêng (thừa — auth_rate_limits có sẵn purge cron); sanitize URL bằng `new URL()` lúc render (mỗi request trả lỗi — schema refine + regex là đủ); seed ở mọi đường mutation (hồi sinh dữ liệu đã xóa — vi phạm nguyên tắc "xóa vĩnh viễn" của spec v2).

**Hệ quả:** sửa ví → lần "Đối chiếu" kế tiếp tính lại điểm thật (tốn thêm LLM đúng một lần mỗi lần sửa — đánh đổi chấp nhận được so với trả kết quả cũ); user khiêm tốn quota khi click lặp tailor/import; kho việc làm không còn chỗ trồng URL `javascript:`; lương EU hiển thị đúng bậc độ lớn; API-only user upload CV không còn mất extraction khi bắt đầu dùng ví; import CV dài không còn vỡ trần subrequest. Feature flag helper env-level (`src/lib/flags.ts`, đọc wrangler vars, mặc định: `wallet_enabled=true`, 4 flag còn lại `false` đến khi phase tương ứng ship) đặt nền cho ADR-053 mục 8.

## ADR-055 — 2026-10-22 — accepted — Mở rộng kiểm chứng chống bịa: extract có validate hook, missingSkills đối chiếu JD, thực thể tailor đối chiếu profile, bước roadmap đúng gap

**Bối cảnh:** Audit ADR-054 để hở vài lỗ validator (MEDIUM): `extractProfile` không có validate hook (skill bịa lúc extract được "rửa trắng" xuống match/tailor vì các tầng sau đối chiếu với chính profile đã bịa); `matchResultViolations` chỉ check matchedSkills (missingSkills bịa → sinh roadmap vô nghĩa + tốn LLM); `tailoredCvViolations` chỉ check coreSkills (bịa được công ty/chức danh/dự án/chứng chỉ); roadmap không check bước học có nhắm đúng gap. Chủ project yêu cầu vá trước Phase 1 vì `predict_roles` và cover letter (phase sau) xây trên nền này.

**Quyết định:** giữ nguyên kiến trúc validate-hook của chatJson, mở rộng `src/lib/llm/fabrication.ts`:
- `extractedProfileViolations(profile, rawText)`: mọi skill trích xuất phải thấy (chuỗi chuẩn hóa) trong CHÍNH text CV mà LLM được đọc (bản cắt 60k như prompt).
- `matchResultViolationsWithJob(result, profile, job)`: thêm check missingSkills phải thấy trong JD (title + skills + description cùng bản cắt 3000 ký tự như prompt).
- `tailoredCvViolations`: thêm check thực thể — cặp công ty+chức danh mỗi mục experiences, tên projects, tên certifications phải đối chiếu được với profile (khớp mờ containment ≥3 ký tự, "FPT" ≈ "FPT Software").
- `roadmapViolations(roadmap, missingSkills)`: mỗi step.skill phải khớp một kỹ năng còn thiếu.
- Giới hạn known: headline/summary/highlights là văn diễn lại tự do — không kiểm chứng chuỗi được; số liệu định lượng trong highlights chưa check (fragile khi LLM diễn lại).

**Supersedes:** không — mở rộng phạm vi thực thi của ADR-005 (constraint #11).

**Phương án đã loại:** check số liệu định lượng trong highlights bằng trích số (fragile — "tăng 300% doanh thu" diễn lại thành "doanh thu tăng gấp 3" vẫn hợp lệ nhưng fail check); whitelist cứng từng alias kỹ năng cho check JD (bộ từ điển ADR-051 không đủ phủ cách gọi của LLM).

**Hệ quả:** các task LLM hiện có đều có validate hook; kết quả bịa tại bất kỳ tầng nào → rotate provider thay vì lưu xuống D1. Risk false positive: skill LLM chuẩn hóa theo cách gọi không xuất hiện trong text nguồn (vd "ML" ↔ "Machine Learning") sẽ bị rotate — hiếm, và rotate chỉ tốn thêm một call, không làm hỏng trải nghiệm. Task LLM mới (predict_roles, cover letter) PHẢI viết hàm violations riêng theo pattern này.

## ADR-056 — 2026-10-22 — accepted — Phase 1 Ví tài liệu: documents + document_versions + audit_logs, mở rộng trường kỹ năng trong wallet_items, tải xuống bằng HMAC token ngắn hạn

**Bối cảnh:** Bước A Phase 1 (ADR-053) được chủ project duyệt: lớp file gốc tách khỏi `wallet_items` theo mô hình hybrid — wallet_items vẫn là nguồn sự thật cấu trúc, documents/document_versions giữ file + versioning + evidence link, audit_logs ghi upload/xem/tải/xóa. Không có loại giấy tờ nhạy cảm (ADR-053 mục 1); UI upload cảnh báo "Không tải CCCD/hộ chiếu".

**Quyết định:**
- **Migration 0007 (append-only):** `documents` (type ∈ cv|degree|certificate|portfolio|project|reference|other — KHÔNG id_sensitive; soft delete qua `deleted_at`; `source_profile_id` TEXT nullable làm con trỏ truy vết backfill, cố ý KHÔNG FK để xóa profile không cuốn theo tài liệu), `document_versions` (r2_key, mime, size_bytes, sha256 — NULL-able vì backfill legacy không có; `UNIQUE(document_id, version_no)`; `extracted_text` chỉ lưu phần text đã trích — LLM không bao giờ nhận file gốc), `audit_logs` (action, entity_type, entity_id, meta_json — FK user cascade nhưng KHÔNG FK documents để dòng audit sống sót qua purge).
- **Backfill 1 lần trong migration:** mỗi `profiles.file_key IS NOT NULL` thành 1 document type `cv` + 1 version (mime đoán theo đuôi file; size/sha256 NULL); `current_version_id` gắn qua UPDATE cuối. Prefix `cvs/` cũ GIỮ NGUYÊN (không di chuyển object R2).
- **File mới:** R2 key dạng `users/{user_id}/{uuid}` (đúng spec v2), không nhúng tên file vào key; MIME sniff theo magic bytes (`%PDF-`, PNG, JPG, DOCX = PK + `word/`) — đuôi file chỉ là gợi ý, không phải bằng chứng; cap 10MB; rate limit `doc-upload` 10 lượt/15 phút/user.
- **Tải xuống 2 chặng:** `GET /api/documents/[id]/download` (session + ownership + audit) trả 302 sang `/api/documents/[id]/file?exp&sig` — URL ký HMAC-SHA256 bằng AUTH_SECRET, hạn 5 phút, không cần cookie. Lý do: R2 binding trên Workers không hỗ trợ presigned URL S3; stream qua worker là cách duy nhất không lộ object công khai.
- **Xóa 2 tầng:** DELETE mặc định soft (đặt `deleted_at`, hoàn tác được); `?purge=1` xóa object R2 của mọi version + DELETE rows + ghi audit `document_purge` TRƯỚC khi xóa (audit không FK nên sống sót).
- **Kỹ năng mở rộng trường trong `wallet_items.data_json`** (không bảng riêng): `level`, `years`, `evidence_refs[]` (trỏ document/version), `source: extracted|user_confirmed`. Grandfathering: item cũ `{name}` parse thành `user_confirmed` (đã hiển thị/sửa trong UI từ trước); item do import/seed tạo ra đánh dấu `extracted` và hiện màn xác nhận; phân tích (Phase 2) ưu tiên `user_confirmed`.
- **Rate limit điều chỉnh:** tách `wallet-import` và `cv-upload` thành 2 action riêng (5/15 phút mỗi action) — supersedes chi tiết "chung ngân sách llm-extract" của ADR-054 mục 2 (người dùng thử nghiệm dễ chạm trần khi cộng dồn).

**Supersedes:** một phần ADR-054 mục 2 (ngân sách chung → tách action); phần còn lại của ADR-054 giữ nguyên.

**Phương án đã loại:** bảng `skill_profile` riêng (quyết định lại lần nữa ở tầng chi tiết — wallet_items là truth, thêm join không cần thiết); presigned URL S3 (R2 binding không có, sinh S3 credentials chỉ để presign là mở rộng mặt tấn công); hard delete ngay (spec v2 đòi "xóa vĩnh viễn được" — có, qua purge 2 bước arming, không bắt buộc mất trắng ngay); migrate object `cvs/` sang `users/` (di chuyển hàng loạt object vì cái tên — rủi ro hơn lợi ích).

**Hệ quả:** UI thêm tab/quyền "Tài liệu gốc" tại `/wallet/documents` (flag `WALLET_ENABLED`); màn đang chạy của /wallet không viết lại; `StatusBadge`/`EvidenceChip` đặt `src/components/shared/` làm chỗ chung cho RequirementRow của Phase 2; audit_logs không có cơ chế retention tự động ở Phase 1 (phình chậm — 1 dòng/user-action; cân nhắc purge >180 ngày ở phase sau cùng với cron cleanup sẵn có).

## ADR-057 — 2026-10-23 — accepted — Console quản trị tách layout riêng (AdminLayout) — không hiển thị tài khoản user trong /admin

**Bối cảnh:** ADR-045 đặt console `/admin` dùng chung `Base.astro` qua prop `admin` (sidebar/topbar/mobile nav có nhánh riêng). Khi người vận hành vừa có session user vừa có cookie quản trị, sidebar admin hiển thị tài khoản user đó (NavUser variant admin) — chủ project nhầm là "user thường vào được admin" (thực chất do cookie `cvm_admin` TTL 8h còn hạn; middleware vẫn chỉ tin cookie quản trị). Yêu cầu 2026-10-23: console admin độc lập hẳn khỏi trang user để khỏi nhầm.

**Quyết định:**
- Tạo `src/layouts/AdminLayout.astro` riêng cho 8 trang `/admin/*`: sidebar chỉ menu quản trị + hàng "Quản trị viên / Phiên đăng nhập riêng" (`AdminLogoutRow` → popup `LogoutConfirmDialog` → POST `/api/admin/logout`); topbar badge "Phiên quản trị" + ThemeToggle; mobile header có nút đăng xuất icon (`AdminLogoutButton`) + bottom nav 5 mục quản trị server-rendered; `meta noindex`.
- AdminLayout tự guard `adminAuthed !== true → redirect /admin/login` — defense-in-depth ngoài middleware cho route tương lai dùng nhầm layout.
- `Base.astro` bỏ hẳn prop `admin` và mọi nhánh admin — thuần user-space. `NavUser` bỏ variant admin (chỉ còn user menu), `MobileNav` bỏ variant admin.
- Gate truy cập KHÔNG đổi: vẫn chỉ cookie `cvm_admin` (ADR-046/047) — session user không có giá trị trên `/admin`, giờ cũng không hiển thị.
- `/admin/login` giữ nguyên standalone (không Base/AdminLayout).

**Supersedes:** một phần ADR-045 (console chia sẻ Base + nhánh admin trong app shell, NavUser variant admin). ADR-046/047 (gate cookie) giữ nguyên.

**Phương án đã loại:** tách subdomain/domain riêng cho admin (overkill cho 1 người vận hành, thêm DNS + secret riêng); chặn người có session user vào /admin (sai hướng — session user không ảnh hưởng an ninh, chỉ gây nhầm lẫn hiển thị).

**Hệ quả:** người vận hành đang logged-in user mở `/admin` không còn thấy tài khoản user; mọi nút đăng xuất trong app (user + admin) đều qua popup AlertDialog chung; Base.astro đơn giản đi (~50 dòng ít hơn), không còn nhánh kép admin/user trong 1 layout.

## ADR-058 — 2026-10-23 — accepted — Hoàn thiện rate limit auth: khóa email sau 5 lần sai + rate limit OAuth start/callback

**Bối cảnh:** Yêu cầu chủ project "thêm rate limit cho login/signup". Kiểm tra hiện trạng: email login/register/forgot/reset/verify, đổi mật khẩu và `/admin/login` ĐÃ có limit theo IP (bảng `auth_rate_limits`, cửa sổ 15 phút). Còn 2 hở: (1) brute-force 1 tài khoản bằng cách xoay nhiều IP — bucket IP không chặn được; (2) 4 route OAuth (Google/GitHub start + callback) không có limit, trong đó callback chạm DB (`resolveOAuthUser`) mỗi request.

**Quyết định:**
- **Khóa theo EMAIL cho login mật khẩu:** bucket `login-fail:<email>` — sau 5 lần sai liên tiếp trả 429 trong 15 phút bất kể IP (kiểm tra trước cả khi tra DB/verify). Chỉ đếm THẤT BẠI (`recordAuthFailure`); đăng nhập ĐÚNG xóa bucket (`clearAuthBucket`) để người gõ nhầm không tự khóa mình.
- `rate-limit.ts` thêm `isAuthBlocked` (đọc, không tăng) / `recordAuthFailure` (chỉ tăng) / `clearAuthBucket` (xóa) — dùng chung upsert với `allowBucket`.
- **4 route OAuth** (`api/auth/login`, `api/auth/github/login`, `api/auth/callback`, `api/auth/github/callback`) thêm `allowAuthAttempt` theo IP: `oauth-start` 20/15p, `oauth-callback` 20/15p; vượt limit redirect `/login?error=rate_limited` (AuthScreen thêm message tiếng Việt).
- Signup (register) giữ limit IP 4/15p như cũ — khóa theo email vô nghĩa với email chưa tồn tại.

**Tradeoff chấp nhận:** kẻ tấn công biết email nạn nhân có thể cố ý sai 5 lần để khóa email đó 15 phút (DoS nhắm mục tiêu) — đây là tradeoff chuẩn của account-lockout; mức 5 + cửa sổ 15 phút + tự mở khi đúng là cân bằng chấp nhận được.

**Hệ quả:** brute-force 1 tài khoản bị chặn sau 5 lần thử/15 phút dù xoay IP; OAuth callback không còn dập tự do; bảng `auth_rate_limits` thêm dòng `login-fail:*` — cron `purgeExpiredAuthData` dọn như mọi bucket khác.

## ADR-063 — 2026-10-24 — accepted — Restyle /security theo template Stitch "Cài đặt Bảo mật & Khóa xác thực": layout 2 cột + tab SSR

**Bối cảnh:** Sau khi tách trang /security (ADR-062), chủ project gửi tiếp template Stitch riêng cho trang này (dual-column: "Danh mục xác thực" 4 cột + panel chi tiết 8 cột, tab Passkey/Mật khẩu/2FA/Phiên/Khóa ký số, form mật khẩu có thanh độ mạnh) và yêu cầu edit UI theo đúng template.

**Quyết định:**
- **Layout theo template:** header ledger (stamps `TÀI KHOẢN // BẢO MẬT & XÁC THỰC // #SEC-xxxx` + stamp `[ĐÃ XÁC THỰC EMAIL]` + chip đếm phiên/passkey + ô "Trạng thái đăng nhập"); grid 12 cột: trái = nav "DANH MỤC XÁC THỰC" (item icon-box + badge stamp, active nền đen) + hộp "TIÊU CHUẨN BẢO MẬT" (fact thật: FIDO2, PBKDF2-SHA256, session SHA-256); phải = panel chi tiết của tab đang chọn.
- **Tab = SSR qua query `?tab=`** (passkey mặc định | password | sessions) — không island tab-switch, link được bookmark/share.
- **3 tab thật** (template có 5): Passkey (PasskeyManager restyle: item có stamp `ĐANG HOẠT ĐỘNG/CHƯA DÙNG` theo lastUsedAt, `CRED_ID: <hash-prefix>`, nút "Xóa khóa" + footer "+ Thêm Passkey mới" đen); Mật khẩu (ChangePasswordForm restyle: input mono + eye toggle từng ô + **thanh độ mạnh 4 khe tính client-side** theo 12+/hoa-thường/số/ký tự đặc biệt — thuần UX, không claim entropy; stamp `PBKDF2-SHA256` là thuật toán thật của `password.ts`); Phiên đăng nhập (SSR list từ bảng sessions: `Phiên #<hash8>`, tạo/hết hạn, **đánh dấu "HIỆN TẠI" bằng sha256(cookie)** — ADR-036; hướng dẫn thu hồi = đổi mật khẩu vì API password có thu hồi session khác).
- **Bỏ 2 tab bịa** của template: 2FA TOTP và Khóa ký số RSA-4096/HARDWARE PROTECTED (backend không tồn tại); "Đổi tên passkey" của template cũng bỏ (chưa có PATCH endpoint); "Đăng xuất tất cả thiết bị khác" thay bằng dẫn tới tab mật khẩu (hành vi thật tương đương).
- Stamp `SEC_LEVEL/LEDGER_HASH/E2EE_ACTIVE/AAGUID` của template không implement — số liệu hư cấu.

**Phương án đã loại:** tab-switch bằng React island (thêm JS không cần thiết — SSR query param đủ); dựng 5 tab với 2 tab disabled "coming soon" (hiện feature giả, gây hiểu lầm).

**Hệ quả:** gotcha lặp lần 2 (đã ghi memory): **tsc + astro build KHÔNG bắt lỗi undefined identifier trong template .astro** (GlobeIcon thiếu import chỉ lộ ở runtime — dev server trả 200 kèm trang khuyết nội dung); mọi trang .astro mới phải smoke test runtime từng nhánh render. Template passkey Stitch giờ đạt ~75% (phần thật).

## ADR-062 — 2026-10-24 — accepted — Tách "Bảo mật" khỏi /wallet thành trang riêng /security

**Bối cảnh:** Chủ project xem /wallet sau restyle ADR-061 và đánh giá section "Bảo mật" (đổi mật khẩu + passkey) nằm lệch chủ đề: /wallet là "Ví hồ sơ nghề nghiệp" (giấy tờ 01–07 + tài liệu), còn bảo mật là vấn đề tài khoản — không phải tài liệu nghề nghiệp. Bộ Stitch cũng có màn "Cài đặt bảo mật" riêng mà lúc implement ADR-061 chỉ đạt ~20% (bỏ vì 4/5 tab là tính năng bịa).

**Quyết định:**
- Trang mới **`/security`** (private qua middleware `PRIVATE_PREFIXES`, nhưng KHÔNG thuộc `FORCE_ONBOARDING_PREFIXES` — user mới chưa lấp ví vẫn có quyền đổi mật khẩu/thêm passkey). Nội dung chỉ tính năng thật: chỉ số nhanh (số phương thức đăng nhập, số passkey, số phiên còn hiệu lực — query COUNT sessions), panel "Phương thức đăng nhập" (OAuth từ `auth_identities` + Email&mk + passkey rows, stamp ĐÃ KẾT NỐI/ĐANG DÙNG), panel Mật khẩu (ADR-034 — chỉ tài khoản email, OAuth chỉ ghi chú), panel Passkey (ADR-059).
- `/wallet`: gỡ hẳn section Bảo mật (kèm query hasPassword/listPasskeys), panel "Tài liệu đã lưu" chiếm toàn hàng; anchor `#bao-mat` chết — mọi link cập nhật: thẻ user đáy sidebar (Base), menu NavUser, comment PasskeyManager.
- Không dựng 5 tab như mockup Stitch (2FA TOTP, lịch sử phiên chi tiết, khóa ký số RSA) — vẫn là tính năng chưa tồn tại; số phiên còn hiệu lực là dữ liệu thật duy nhất triển khai được từ mockup đó.

**Phương án đã loại:** giữ `/wallet#bao-mat` + đổi tên (vẫn sai chủ đề); đặt dưới `/wallet/security` (user yêu cầu "tách hẳn khỏi /wallet" — path tách_top-level cho ngữ nghĩa rõ); thêm vào FORCE_ONBOARDING (bất hợp lý — chặn user mới quản lý tài khoản của chính họ).

**Hệ quả:** gotcha lucide-react v1.59 không còn brand icon (GithubIcon undefined) — dùng SVG inline như AuthScreen; /security cần thêm vào PRIVATE_HREFS của Base để AuthPromptDialog xử lý đúng; phạm vi mockup passkey Stitch giờ đạt ~55% (phần thật).

## ADR-061 — 2026-10-23 — accepted — Áp dụng design system Stitch (VIECNHANHAI UI): Space Mono stamps, tick bar, ledger table — restyle toàn bộ 16 màn

**Bối cảnh:** Chủ project tạo UI bằng Stitch (Google) theo brief `docs/ui-design-prompt.md` (16 màn hình mobile + desktop, deliver ở `~/Downloads/stitch_viecnhanhai_ui_design_system`) và yêu cầu implement vào repo. Thiết kế giữ đúng token zinc ADR-043 nhưng nâng cấp ngôn ngữ hình ảnh: phong cách "hành chính kỹ thuật" — stamp mono, thanh tick 10 khe, bảng ledger, viền hairline, không gradient.

**Quyết định:**
- **Font:** `@fontsource/space-mono` (400/700, subset latin + vietnamese) thay Geist Mono làm `--font-mono` — mọi nhãn mono/stamp/telemetry dùng Space Mono; Geist Sans giữ làm `--font-sans`.
- **Utilities mới trong `global.css`:** `.folio-stamp` (Space Mono 10px bold uppercase tracking .08em) + biến thể `stamp-outline/neutral/solid/success/warning` (mint/amber theo DESIGN.md); `.folio-paper` về 8px + hover nhấc nhẹ; `.folio-kicker` đậm hơn.
- **Chrome (`Base.astro` + `AdminLayout.astro`):** sidebar header h-14 (RF size-8 + VIECNHANHAI + stamp `v1.0`), nav active nền đen, badge stamp `07`/`MATCH` trên mục nav, thẻ user đáy sidebar (stamp "Đã xác thực" + `#RF-xxxx` từ user id + Bảo mật/Đăng xuất — thay dropdown NavUser), topbar h-14 + chip `WORKSPACE`/`CONSOLE`, mobile: header pill logo + tab bar đáy full-width (user 4 nút, admin 5 nút) thay pill nổi.
- **Từng trang:** /wallet (thẻ căn cước + lưới 7 giấy tờ stamp `[Đã có]`/`[Cần thêm]` + panel 2 cột), /dashboard (4 stat card có hairline màu + charts 5/4/3 + bảng ledger 12 cột với REF, pill điểm, tick bar 10 khe theo fit, chips kỹ năng/`Thiếu:` + BatchApplyBar dock trắng), /jobs/[id] (hero dossier + meta grid mono + cột phải sticky: score tile 80×80, tick bar, chips khớp/thiếu kèm nút +Ví, đánh giá AI; anchor `#lo-trinh`), landing (status bar + hero telemetry widget + 4 trụ cột + workflow 3 bước + CTA banner đen), /login (card đơn giữa màn: băng RF + tabs đen, input icon focus-ring, 3 nút OAuth có label, giữ passkey ADR-059), /wallet/[slug] (header dossier + info panel 8/4 với micro-card đen write-through; ConfirmSkills thành card grid), /cv/[id] (toolbar sticky + chỉ dẫn khổ A4 + canvas xám + section đánh số `01 //` mono + gapnote box), /wallet/documents (header + alert hạn chứng chỉ amber + drop-zone), /profiles + admin (stamp vocabulary, stat card hairline).
- **Không implement (giữ no-go của brief):** các chi tiết Stitch bịa dữ liệu — LATENCY/HASH/CHECK_SUM, "2FA TOTP", "Lịch sử phiên", "Khóa ký số RSA-4096", grouping kỹ năng theo category, fit-gauge trên profile card, nút share/bookmark; trạng thái stamp luôn bind dữ liệu thật (đã xác thực = email verified, `#RF-xxxx` = user id, MATCH = score). Tab "Quản trị" trong mobile nav của thiết kế bị bỏ (ADR-057 tách console).
- Icon Material Symbols của mockup map sang lucide; giữ constraint #12 (form mobile flush) — login mobile vẫn full-bleed, chỉ md+ thành card.

**Phương án đã loại:** giữ Geist Mono (thiết kế Space Mono là đặc trưng nhận diện mới); restyle `WalletSectionEditor` island 1056 dòng (vừa được ADR-056/43b78d1 redesign, rủi ro đụng island lớn không tương xứng — để lượt sau); implement trang "Cài đặt bảo mật" riêng 5 tab theo mockup passkey (4/5 tab là tính năng chưa tồn tại — bịa tính năng violates no-go).

**Hệ quả:** mọi chỗ dùng `font-mono` đổi diện mạo (Space Mono rộng hơn Geist Mono — các chỗ truncate cần lưu ý khi thêm UI mới); admin pages giữ IA của session song song (ADR-057) nhưng chrome đã đồng bộ với Base mới; `WalletImportCv` trigger thành nút 2 dòng; `formatBudget` chuyển từ `[id].astro` vào `src/lib/labels.ts` dùng chung dashboard + job detail.

## ADR-060 — 2026-10-23 — accepted — Landing hero chia đôi: copy flush + composition preview kết quả đối chiếu (thay card 1 cột lệch trái)

**Bối cảnh:** Chủ project yêu cầu "cải thiện UI/UX layout hero" kèm screenshot: hero cũ là card full-width nhưng nội dung kẹt `max-w-3xl` bên trái → nửa phải trống trơn trên desktop, mất cân đối. AC "hero chia đôi với minh họa folio" (US-11) từ trước chưa được thỏa.

**Quyết định:**
- Hero bỏ shell card, nằm flush trên canvas (đúng tinh thần Hard constraint #12); desktop chia 2 cột `lg:grid-cols-[1.02fr_.98fr]`, items-center: copy bên trái, composition preview bên phải; mobile stacked copy → preview.
- Composition preview mô phỏng 1 kết quả đối chiếu dựng bằng token nhà (card + hairline + mono label + chips): tên vị trí, điểm 87/100 + thanh tiến trình, chips "Đã khớp" (check) / "Cần bù" (plus, viền đứt), footer mini-giấy A4 "CV dựng riêng". Thuần trang trí (`aria-hidden="true"`), tĩnh SSR — không island, không JS mới.
- Preview không hiển thị nguồn việc làm — giữ nguyên ADR-044 (kho việc làm là database ngầm, landing không "chợ việc làm").
- Depth kiểu zinc: card nền lệch phía sau (`bg-muted/50`) + lưới chấm `radial-gradient` fade bằng mask (chỉ `lg`).

**Phương án đã loại:** ảnh minh họa tĩnh (thêm asset, khó đồng bộ dark mode và house style); nhét stats strip vào hero (trùng thông tin với section kế tiếp); giữ card và chia cột bên trong (vẫn là "form nhốt trong card" mà chủ project không thích).

**Hệ quả:** hero cân đối desktop, sản phẩm được giải thích bằng "show, don't tell" (điểm fit → kỹ năng bù → CV riêng đúng 3 bước của luồng); DOM hero tăng nhẹ nhưng vẫn 1 card chính + 1 card nền, thuần CSS.

## ADR-059 — 2026-10-23 — accepted — Passkey (WebAuthn): đăng nhập không mật khẩu + quản lý ở phần Bảo mật

**Bối cảnh:** Yêu cầu chủ project: passkey cho phần Bảo mật. Hiện auth có Google/GitHub OAuth + email/password (ADR-006/016). Passkey = credential công khai gắn thiết bị (vân tay/khuôn mặt/PIN/ảnh khóa), chống phishing tốt hơn mật khẩu.

**Quyết định:**
- Thư viện `@simplewebauthn/server` + `@simplewebauthn/browser` v14 — chỉ dùng WebCrypto, chạy được trên Workers.
- **Migration 0008:** `passkey_credentials` (public key COSE base64url, counter chống replay, transports, device_type, backed_up, name, last_used_at; FK users cascade) + `passkey_challenges` (challenge một lần TTL 5 phút; 'register' gắn user_id, 'auth' usernameless NULL).
- **Usernameless:** đăng ký dùng `residentKey: 'required'`; đăng nhập KHÔNG truyền allowCredentials — authenticator tự đề xuất passkey đã lưu cho rpID, server chỉ biết user khi verify. Đăng nhập xong tạo session D1 như mọi luồng (ADR-006), redirect onboarding giống password login.
- **RP suy từ request URL** (`rpID = hostname`, `origin = url.origin`): localhost:4321 / staging / production tự đúng, không cần cấu hình — passkey gắn từng môi trường (không chuyển được, đây là chuẩn WebAuthn).
- **5 route** `/api/auth/passkey/*`: register options/verify (session + `allowUserAction` 5/15p), auth options/verify (public + `allowAuthAttempt` IP 10/15p), DELETE `[id]` (ownership qua WHERE user_id). Tất cả mutating route qua `assertSameOrigin` (ADR-037). Challenge verify bằng predicate `consumePasskeyChallenge` trong `expectedChallenge` — client không tự khai được challenge.
- **UI:** PasskeyManager island ở `/wallet#bao-mat` (thêm với nhãn tùy chọn, liệt kê, xóa qua AlertDialog); nút vân tay cạnh Google/GitHub ở `/login` (ẩn khi trình duyệt không hỗ trợ).
- Xóa passkey có popup xác nhận AlertDialog; challenge hết hạn được cron `purgeExpiredAuthData` dọn.

**Phương án đã loại:** conditional UI/autofill passkey (phức tạp tích hợp form, làm sau nếu cần); passkey làm 2FA bắt buộc bước 2 (WebAuthn userVerification đã là xác thực mạnh, 2FA bước 2 gây phiền); bảng credential chung với auth_identities (khác bản chất — auth_identities là liên kết OAuth, passkey cần counter/public key riêng).

**Hệ quả:** mỗi passkey gắn một môi trường — user phải thêm lại passkey khi đổi domain/staging; migration 0008 cần áp remote trước khi deploy (như 0007); tài khoản chỉ có thể THÊM passkey khi đang đăng nhập nên không bao giờ có tài khoản "chỉ passkey" (không có bài toán khóa tài khoản/mất recovery).
## ADR-064 — 2026-10-23 — accepted — Phase 2 MCP: worker `viecnhanhai-mcp` expose matching engine qua token PAT, server hand-rolled stateless Streamable HTTP

**Bối cảnh:** ADR-053 mục 4 chốt Phase 2 có "bộ máy khớp đóng gói MCP server". Hướng đã xác nhận với chủ project trong chat: MCP là CỬA NGÕ cho agent ngoài (Claude/Cursor/…) gọi bộ máy match của app — tầng LLM bên trong vẫn gọi provider trực tiếp theo ADR-007 (đã từng cân nhắc "LLM-via-MCP" và loại: mất zod structured output + validate chống bịa ADR-005 + rotation free tier + kiểm soát chi phí).

**Quyết định:**
1. **Worker riêng `cv-match-mcp`** (`wrangler.mcp.jsonc`, env staging/production như ingest worker): binding D1 dùng chung database của môi trường, KHÔNG binding R2 (ADR-053: tối thiểu + không bao giờ trả file gốc). Deploy kèm deploy.yml (staging auto theo push main; production thủ công).
2. **Server MCP hand-rolled stateless** (Streamable HTTP, `src/lib/mcp/server.ts`): JSON-RPC 2.0 qua POST duy nhất, đáp `application/json` (không SSE server-push → GET/DELETE 405), không `Mcp-Session-Id`; hỗ trợ initialize (đàm phán 2024-11-05/2025-03-26/2025-06-18), notifications → 202, ping, tools/list, tools/call. Không dùng Agents SDK — cùng triết lý hand-rolled như tầng auth (ADR-006), không thêm dependency.
3. **Token PAT kiểu GitHub** (bảng `mcp_tokens`, migration 0009): prefix `cvmpt_`, D1 chỉ lưu SHA-256 hash (pattern ADR-036), raw hiển thị đúng 1 lần; soft revoke chết ngay; `last_used_at` để user thấy token nào đang được agent dùng. Quản lý tại `/mcp` (flag `MCP_ENABLED`, sidebar "Kết nối AI"), tối đa 10 token active/user, rate limit tạo 10 lần/15 phút.
4. **5 tools, scope tách bậc:** `list_jobs`/`get_job`/`list_matches`/`get_profile` (đọc) + `run_match` (scope `match:run` duy nhất có ghi). Token mặc định chỉ đọc; user chủ động tick khi tạo mới thì mới có match:run. Tool lỗi nghiệp vụ trả kết quả `isError` (agent đọc được); chỉ lỗi protocol mới là JSON-RPC error.
5. **`run_match` chạy ĐÚNG chuỗi /api/match** — prefilter 25 job (giới hạn cứng) → LLM tier bulk → validate chống bịa → TTL cache theo `profiles.updated_at` (ADR-054) → upsert; thêm rate limit riêng `mcp-run-match` 5 lần/15 phút/user để agent ngoài không đốt quota free tier. Worker cần secrets LLM riêng (per-worker): đặt bằng `wrangler secret put <NAME> --config wrangler.mcp.jsonc --env <env>`; thiếu thì tools đọc vẫn chạy, run_match báo failed.
6. **`get_profile` trả bản nghề nghiệp rút gọn** (headline/skills/kinh nghiệm/học vấn/ngôn ngữ) — bỏ danh tính liên lạc (fullName/email/phone/…): agent không cần cho match, giảm PII trong log agent ngoài.
7. **Tầng LLM tách kiểu `LlmEnv`** (tập con env mà client/providers đọc) để worker env riêng truyền được mà không khai báo bindings thừa — pattern `SyncEnv` của ingest.

**Supersedes:** không — cụ thể hóa ADR-053 mục 4/8/10 (Phase 2 matching engine + MCP). Đảo ngược quan điểm "wrangler không resolve alias @/" trong comment ingest.ts: wrangler 4 (esbuild + tsconfig `baseUrl`) resolve — đã verify bằng dry-run bundle.

**Phương án đã loại:** Agents SDK/`McpAgent` (dependency nặng cho 5 tools read-mostly); OAuth cho MCP client (PAT header đủ cho agent cá nhân; OAuth connector để sau nếu cần chia sẻ rộng); tools ghi khác (tailor/roadmap qua MCP — để phase sau khi có nhu cầu thật); batch JSON-RPC (không client chính nào cần).

**Hệ quả:** flag `MCP_ENABLED` bật local + staging, production tắt đến khi chủ project duyệt; URL worker hiển thị trên /mcp qua var `MCP_PUBLIC_URL` (điền sau deploy từng env); purge `mcp_tokens` đã thu hồi >30 ngày chưa làm (bảng nhỏ — hẹn chung đợt dọn cleanup); số ADR 057–063 đã được các nhánh song song giữ chỗ (passkey/AdminLayout/rate-limit/security/hero) nên bản này là 064.

## ADR-065 — 2026-10-24 — accepted — Trang Cài đặt /settings + sidebar app-shell v2: nhóm nav gập/mở, tìm nhanh, Ctrl+B, drawer mobile trái, thẻ user kiểu menu

**Bối cảnh:** Sau đợt restyle Stitch (ADR-061/063), chủ project yêu cầu tiếp chuỗi chỉnh sidebar theo ảnh mẫu OmniRoute (nhóm có label gập/mở được, thanh search, nút toggle dưới logo khi thu gọn) và một trang Settings đầy đủ theo ảnh mẫu Perplexity-style (nav danh mục trái + panel phải + droplist) — lưu ý ảnh chỉ là gợi ý phong cách, không code y chang.

**Quyết định:**
- **Trang `/settings` (PRIVATE, không ép onboarding)**: grid `lg:[210px_1fr]` — nav danh mục pill (icon + label, active nền đen) + panel phải đổi bằng SSR `?tab=account|appearance|security|integrations` (mặc định account; pattern giống /security ADR-063). Mobile flush không card (Hard constraint #12), nav thành dải chip cuộn ngang; card chỉ từ `md+`.
- **4 danh mục chỉ chứa tính năng thật**: Tài khoản (avatar/tên/email/mã + lối tắt /wallet), Giao diện (droplist shadcn Select), Bảo mật (lối tắt 3 tab /security — không nhân đôi code), Kết nối AI (lối tắt /mcp). Không bịa thêm mục nào.
- **Droplist Giao diện**: Chủ đề màu Sáng/Tối/Theo hệ thống ("Theo hệ thống" = xóa key `localStorage.theme`, khớp head-script pre-paint Base) + Thanh bên mặc định Mở rộng/Thu gọn (ghi `localStorage.sidebar`, áp luôn phiên hiện tại).
- **Sidebar app-shell v2** (Base.astro): nav chia nhóm có label — Trang chủ lẻ trên cùng, rồi "Ví & hồ sơ" / "Đối chiếu" / "Tích hợp"; label là nút gập/mở (chevron xoay, trạng thái lưu `localStorage.sidebar-sections`, script inline sau aside chạy trước paint); divider hairline giữa nhóm. Thanh "Tìm nhanh" dưới brand: lọc client-side theo label mục/nhóm, `/` focus, Esc xóa, đang tìm thì ép mở mọi nhóm; ẩn ở rail 64px. Nút thu gọn: expanded nằm phải hàng brand (viền vuông), collapsed chuyển cột — logo căn giữa, nút ngay dưới logo. Phím tắt **Ctrl/Cmd+B** toggle sidebar (chặn mặc định Firefox, chỉ ≥1024px). Icon nav đổi sang **react-icons/ti** (Typicons), mỗi mục một màu riêng qua CSS var `--ico` — hover đổi màu icon + phóng nhẹ, nền hover là lớp `::before` fade-in (isolation:isolate + z-index:-1 để không đè text). Thẻ user đáy sidebar theo template menu: hàng avatar+tên+email+chevron › bấm vào mở /settings, divider, hàng Đăng xuất full-width; bỏ stamp "Đã xác thực"/#ID khỏi sidebar. **UserNav bị xóa khỏi topbar desktop** (chỉ còn ThemeToggle; /settings là nơi hồ sơ).
- **Mobile**: drawer menu chuyển `side="left"` + nút hamburger ghost (không card) bên trái header, nội dung drawer mirror cấu trúc sidebar desktop (nhóm + icon Ti màu); nền body toàn app thêm **lưới hairline 32px** dùng `--border` pha 55% (tự theo light/dark) trong `global.css`.

**Phương án đã loại:** embed toàn bộ 3 panel /security vào /settings (nhân đôi code, giữ /security làm trang chuyên sâu); tìm kiếm việc làm/hồ sơ trong sidebar search (cần API — scope khác, hiện chỉ lọc nav); thêm mục cài đặt giả (ngôn ngữ/thông báo — backend chưa có).

**Hệ quả:** dependency mới `react-icons` (~chỉ dùng set ti); localStorage thêm 1 key `sidebar-sections`; ADR-064 note "mobile nav giữ 3 mục chính" vẫn đúng cho tab bar đáy — drawer mobile giờ có thêm Kết nối AI (chấp nhận vì drawer là secondary nav); stamp "Đã xác thực" vẫn còn ở /wallet + /security header (chỉ bỏ khỏi sidebar); file UserNav.tsx không còn được tham chiếu (giữ làm surface dự phòng).

## ADR-066 — 2026-10-24 — accepted — Redesign toàn diện theo Stitch "Studio Velocity": Be Vietnam Pro + palette indigo/emerald sáng + top navbar thay sidebar

**Bối cảnh:** Chủ project xuất bộ design mới từ Stitch (`~/Downloads/stitch_career_credential_wallet_saas` — 3 màn HTML/PNG + `studio_velocity/DESIGN.md`, sản phẩm minh họa "Career Studio Pro" cho career credential wallet SaaS) và yêu cầu "làm lại toàn bộ UIUX theo nó". Bộ này thay thế các quyết định UI hiện hành: aesthetic folio-stamp Space Mono (ADR-061), palette Zinc đen nhám (ADR-043), shell sidebar trái v2 (ADR-065).

**Quyết định:**
1. **Tokens theo DESIGN.md "Studio Velocity"** (light-first): canvas `#f8f9ff`, card trắng viền hairline, primary indigo `#4f46e5` (hover `#4338ca`), secondary emerald `#006c49`/chip mềm `#ecfdf5`+`#047857` (trạng thái tích cực/verified), tertiary slate; radius chuẩn 8px control / 12px panel; shadow micro 4 mức (0.04→0.12); số liệu dùng `tnum`. Dark mode tự suy (surface navy-indigo đậm, primary `#c3c0ff` + chữ `#0f0069` theo cặp inverse-primary của DESIGN.md) vì app giữ theme 3 chế độ — Stitch chỉ định nghĩa light.
2. **Font:** Be Vietnam Pro (self-host `@fontsource/be-vietnam-pro`, weights 400/500/600/700, subset vietnamese) thay Geist Variable; mono JetBrains Mono (`@fontsource-variable/jetbrains-mono`) thay Space Mono. Không dùng Google Fonts CDN hay Material Symbols (CSP prod + self-host).
3. **Shell: top navbar h-16 fixed** (brand RF + chip v1.0, nav ngang `lg+` active nền indigo, nút search mở **palette ⌘K/`/`** lọc nav client-side, avatar dropdown user menu desktop) thay sidebar trái; mobile giữ drawer MobileNav mở từ hamburger, **bỏ tab bar đáy**. **Supersedes ADR-065 phần shell** (nhóm gập/mở, rail 64px, Ctrl+B, tìm nhanh sidebar, lưới hairline nền body) và note "tab bar đáy" của ADR-064; `/settings` bỏ droplist "Thanh bên mặc định" theo (chỉ còn Chủ đề màu); localStorage `sidebar`/`sidebar-sections` hết dùng.
4. **Hệ class `.folio-*`/`.stamp-*`/`.badge-*`/`.score-*` GIỮ TÊN** (25 file đang dùng) nhưng redefine sang Studio Velocity: stamp → chip mềm sans (bỏ mono uppercase cứng), kicker → eyebrow uppercase indigo, panel/paper → card 12px + shadow micro, progress fill emerald. Tránh đụng DOM toàn bộ trang khi không cần thiết.
5. **Không build feature minh họa của Stitch** (lương/ESOP/GPG/Merkle root/n8n canvas/calendar/Google sync là concept bịa của template — cảnh giác như ADR-063): chỉ map **visual language** (chip trạng thái, eyebrow + headline, form fieldset đánh số, telemetry bar, stat tile, record card) vào dữ liệu thật (điểm match, trạng thái điền ví, nguồn việc làm, token MCP).
6. **Icon:** giữ lucide-react + react-icons/ti, không đổi thư viện. **/admin (ADR-057), /security (ADR-063), /settings:** giữ cấu trúc layout, tự hưởng token/class mới.

**Phương án đã loại:** giữ sidebar chỉ đổi màu (lệch yêu cầu "làm lại toàn bộ theo asset" — cả 3 màn asset đều dùng top navbar nhất quán); nhúng Material Symbols/font qua CDN (CSP production, phụ thuộc mạng); dựng kanban/n8n pipeline thật (backend không có, scope quá lớn); viết mới 24 trang từ đầu thay vì redefine class dùng chung (rủi ro regression lớn).

**Hệ quả:** 2 dependency font mới, gỡ 3 import font cũ (`geist`, `geist-mono`, `space-mono` — uninstall package); `UserNav.tsx` sống lại làm dropdown avatar navbar, `SidebarLogoutButton.tsx` đổi vai trò sang logout trong dropdown/drawer; mobile mất tab bar đáy (drawer là nav chính mobile); Hard constraint #12 (mobile flush không card) vẫn áp — Stitch màn 1 card form là desktop-first, giữ pattern `border-0 md:border`.

## ADR-067 — 2026-10-24 — accepted — Điều chỉnh ADR-066: dựng lại UI "đúng hệt asset" — gồm cả khối chưa có backend (UI shell client-side), nav 3 phần theo mockup

**Bối cảnh:** Sau commit tokens + navbar (ADR-066), chủ project làm rõ 2 lần: (1) "đập đi toàn bộ và xây lại theo đúng UI từ bản thiết kế, tính năng chưa có thì kệ nó, sau này thêm sau"; (2) khi thấy ghi chú "feature chưa có backend thì bỏ khối đó" — bác bỏ: "Không phải bỏ mà cứ làm đúng theo giao diện mẫu — đập đi xây lại toàn bộ". Tức là: 3 màn Stitch là blueprint đen trắng của UI user-space, các khối chưa có backend (form lương/chứng chỉ có hash, calendar, todos, n8n canvas) vẫn dựng đầy đủ như UI shell chạy client-side (đúng behavior của mockup — mockup vốn chỉ có JS client-side), backend nối sau.

**Quyết định:**
1. **Nav chính đúng mockup — 3 phần**: `1. Dữ liệu chuẩn xác` → `/wallet` (màn 1: form nhập liệu thực chứng + right rail), `2. Quyết định & Scenarios` → `/dashboard` (màn 2: telemetry + kanban + lịch + todos), `3. Analysis Pipeline` → `/pipeline` (trang MỚI, màn 3: canvas node + inspector, private, không ép onboarding). Trang chủ = brand logo; CV đã lưu/Settings/Bảo mật/Kết nối AI qua avatar menu + drawer + palette.
2. **Dữ liệu thật chiếm slot có thật**: checklist tiến độ ví, records tài liệu, kanban cards (matches thật), telemetry counts, trạng thái xác thực — lấy từ D1 như cũ. **Khối mockup chưa có backend** (fieldset lương/ESOP/GPG, lịch, todos, n8n canvas) dựng đúng như mockup với nội dung mẫu, hành vi client-side giống mockup (thêm record card + hash giả khi submit) — KHÔNG ghi DB; thay ADR-066 mục 5 ("không dựng khối giả").
3. **/dashboard giữ nguyên máy móc matching** (auto-run, run-match, batch apply, filter nguồn/sort) nhưng trình bày lại theo màn 2 (telemetry bar, view switcher Kanban/Lịch/Todos client-side, cột kanban phân đoạn theo dữ liệu thật: Đủ apply ngay / Cần bổ sung / Đã có CV riêng + 2 view Lịch/Todos theo mockup).
4. **/cv/[id] không restyle** (tài liệu xuất PDF); admin giữ console riêng (ADR-057); các trang phụ ([slug], documents, jobs, profiles, mcp, settings, security) theo ngôn ngữ thiết kế (eyebrow + headline + chip) nhưng không có trong mockup nên tự suy.

**Phương án đã loại:** chỉ re-skin class giữ markup cũ (bác bỏ — không "đúng hệt"); dựng khối giả có ghi DB (chưa có schema — nguy cơ rác dữ liệu; client-side trước); bỏ khối thiếu backend (bác bỏ bởi chủ project).

**Hệ quả:** US-30 AC cập nhật theo cách làm này; `/pipeline` thêm vào PRIVATE_PREFIXES middleware + palette; các hòn đảo React (OnboardingBoard, WalletSectionEditor, BatchApplyBar) giữ nguyên props/chức năng, chỉ đổi lớp bọc; mockup JS (zoom canvas, chọn node, submit form) chuyển sang TS inline trong trang, không dependency mới.

## ADR-068 — 2026-10-24 — accepted — Nav chính chuyển sang sidebar trái dưới navbar, bỏ đánh số 1/2/3 (điều chỉnh shell ADR-066/067 theo feedback chủ project)

**Bối cảnh:** Chủ project xem navbar ngang sau khi ship ADR-066/067 và yêu cầu: "chuyển các cái này xuống dạng sidebar, đừng đánh số 1-2-3" — không thích 3 mục nav nằm ngang trên navbar kèm tiền tố số.

**Quyết định:**
1. **Shell hybrid**: giữ top navbar h-16 (brand + palette ⌘K + ThemeToggle + avatar menu/login) nhưng chuyển 3 mục nav chính (Dữ liệu chuẩn xác / Quyết định & Scenarios / Analysis Pipeline) sang **sidebar trái cố định** (`top-16`, `w-60`, ẩn dưới `lg`, main `lg:pl-60`), mỗi mục icon lucide + active pill indigo; **bỏ tiền tố "1./2./3."** ở mọi nhãn nav (sidebar, drawer mobile, palette) và tiêu đề h1 trang ví.
2. Sidebar có nhãn nhóm "Career Studio" (khớp nhóm drawer mobile); mobile vẫn drawer MobileNav (nhãn cũng bỏ số).
3. **Nhãn nav rút gọn** theo chủ project ngay sau đó: `Ví / Đối chiếu / Phân tích` (sidebar + drawer + palette + footer + tiêu đề tab; hint palette giữ mô tả dài).

**Phương án đã loại:** giữ nav ngang chỉ bỏ số (chủ project yêu cầu rõ "xuống dạng sidebar"); sidebar thu gọn/rail 64px lại (vừa bị thay thế hôm trước — giữ cố định đơn giản).

**Hệ quả:** ADR-066 phần "nav ngang giữa navbar" được thay thế bởi ADR-068; palette/footer/avatar menu không đổi; print CSS đã ẩn `.app-sidebar` sẵn trong global.css.

## ADR-069 — 2026-10-24 — accepted — Khôi phục layout sidebar toàn chiều cao ADR-065 theo ảnh mẫu chủ project (supersedes ADR-066/068 phần shell)

**Bối cảnh:** Chủ project gửi ảnh layout sidebar cũ (brand RF + V1.0.0 + nút thu gọn, ô "Tìm nhanh mục điều hướng…" phím `/`, nhóm gập có label + badge 07/MATCH, thẻ user đáy + hàng Đăng xuất) và yêu cầu "design lại theo cái layout này" — sau 2 vòng chỉnh navbar (ADR-066/068).

**Quyết định:**
1. **Khôi phục shell ADR-065 từ git** (commit 1e7c16d) làm Base.astro: sidebar 252px toàn chiều cao (nhóm gập/mở lưu localStorage, tìm nhanh `/` lọc nav, rail 64px + Ctrl+B, thẻ user đáy → /settings + hàng Đăng xuất), topbar h-14 mảnh (breadcrumb + ThemeToggle, không avatar), mobile header + drawer + tab bar đáy — tất cả tự ăn token Studio Velocity (ADR-066) vì dùng class ngữ nghĩa.
2. **Bổ sung /pipeline** vào nhóm "Đối chiếu" (mục "Phân tích", icon TiFlowSwitch) ở sidebar + drawer; chip phiên bản đổi thành **V1.0.0**; PRIVATE_HREFS có /pipeline.
3. **Bỏ navbar trên + palette ⌘K** (ADR-066/068) — tìm nhanh nằm trong sidebar theo layout mẫu; khôi phục `SidebarLogoutButton.tsx` + droplist "Thanh bên mặc định" của /settings (localStorage `sidebar`, áp pre-paint ở head script như cũ).
4. Nhãn nav theo layout mẫu: Trang chủ / Ví & hồ sơ (Ví hồ sơ · 07, CV đã lưu) / Đối chiếu (Đối chiếu · MATCH, Phân tích) / Tích hợp (Kết nối AI).

**Phương án đã loại:** giữ navbar + sidebar dưới (ADR-068) — bị thay bởi ảnh mẫu; dựng lại layout mới từ đầu thay vì khôi phục git (rủi ro cao hơn).

**Hệ quả:** US-30 AC cập nhật lại; ADR-068 được supersede phần shell (nhãn không đánh số vẫn đúng); UserNav.tsx lại thành surface dự phòng; các trang chính (3 màn asset) không đổi — chỉ khung ngoài.

## ADR-070 — 2026-10-24 — accepted — Thẻ user đáy sidebar: bấm mở menu nhiều lựa chọn thay vì link thẳng /settings

**Bối cảnh:** Chủ project bấm thẻ user ở sidebar (đang trỏ thẳng /settings) và yêu cầu: "Click vào thì nó show menu ra nhiều option chứ không nhất thiết phải là Setting".

**Quyết định:**
1. Island mới `SidebarUserMenu.tsx` thay hàng link cũ trong `sidebar-user-card`: cùng visual (avatar + tên + email + chevron, class `sidebar-hide` tương thích rail 64px), bấm mở **DropdownMenu hướng lên** (`side="top"`, `modal={false}`) gồm: Cài đặt (/settings) · Bảo mật (/security) · Kết nối AI (/mcp) · separator · **Đăng xuất** (destructive → LogoutConfirmDialog).
2. Bỏ hàng "Đăng xuất" full-width riêng (đã nằm trong menu) và divider → card gọn còn 1 hàng; `SidebarLogoutButton.tsx` xóa lần nữa (mồ côi).
3. **Đồng bộ mobile + rail thu gọn** (cùng ngày, theo chủ project): drawer mobile dùng lại đúng `SidebarUserMenu` thay card + lưới Bảo mật/Đăng xuất cũ (bỏ stamp "Đã xác thực"/#RF khỏi drawer — xem ở /settings); khi sidebar thu gọn 64px, menu tự bật **sang phải avatar** (`side=right`) kèm header tên/email (theo dõi `html[data-sidebar]` bằng MutationObserver) vì card chỉ còn avatar.

**Hệ quả:** ADR-065/069 pattern "thẻ user link /settings + hàng logout riêng" được thay bằng menu; US-29 AC ghi lịch sử cũ (không sửa — story append-only); chevron xoay 90° khi mở menu (`group-data-open`).

## ADR-071 — 2026-10-24 — accepted — Cài đặt hiển thị dạng popup dialog 2 cột thay vì điều hướng trang (supersedes ADR-070 mục 1 phần "Cài đặt → /settings")

**Bối cảnh:** Chủ project gửi 2 ảnh mẫu (pattern modal cài đặt kiểu Perplexity: modal lớn gần màn hình, nav danh mục trái có ô tìm kiếm + nhóm, panel phải tiêu đề lớn + nút ✕, các hàng label–giá trị) và yêu cầu: "khi click vào cài đặt thay vì hiển thị dạng page thì hiển thị dạng pop up như này thì sao".

**Quyết định:**
1. Island mới `src/components/settings/SettingsDialog.tsx`: Dialog lớn (`w-[min(1000px,94vw)] × h-[min(680px,88vh)]`, rounded-xl, ✕ built-in của dialog.tsx) mở từ mục "Cài đặt" trong `SidebarUserMenu` (cả sidebar lẫn drawer mobile). Bố cục 2 cột: trái nav danh mục (ô "Tìm mục cài đặt…" lọc client-side + nhóm "Tài khoản" / "Bảo mật & tích hợp"; mobile: dải chip cuộn ngang, ẩn ô tìm kiếm), phải panel tiêu đề + mô tả + nội dung.
2. Panel **tái dùng nội dung thật của /settings**: Tài khoản (avatar + tên + stamp "Đã xác thực" + email + lối tắt /wallet + mã tài khoản — cần `user.id` truyền thêm qua prop), Giao diện (render `AppearanceSettings` — droplist theme/sidebar), Bảo mật (3 lối tắt /security?tab=…), Kết nối AI (/mcp). Link trong popup **đóng popup rồi điều hướng** (full page nav).
3. Trang `/settings` **giữ nguyên** làm deep-link trực tiếp (SSR ?tab=, share/bookmark); popup là đường chính từ menu user. Mục "Bảo mật"/"Kết nối AI" trong menu user vẫn điều hướng thẳng trang (chỉ "Cài đặt" đổi sang popup).

**Phương án đã loại:** xóa hẳn trang /settings (mất deep-link + SEO); embed iframe trang /settings vào dialog (không kiểm soát được layout/scroll).

**Hệ quả:** `SidebarUserMenu` nhận thêm `user.id` (Base.astro + MobileNav truyền qua); popup xếp chồng trên drawer mobile (portal Dialog append sau Sheet); FDD 6.9 ghi bổ sung.

## ADR-072 — 2026-10-24 — accepted — Tách "/" thành landing page standalone + trang Tổng quan /overview (dashboard aggregated)

**Bối cảnh:** Chủ project yêu cầu "/" trở thành landing page giới thiệu sản phẩm (làm lại UIUX), còn nav "Trang chủ" đổi thành "Tổng quan" hiển thị dạng dashboard (nội dung do agent recommend). Trước đó "/" vừa là landing (ADR-060) vừa render trong khung Base có sidebar.

**Quyết định:**
- **"/" = landing standalone** (không Base/sidebar): tự render toàn bộ `<html>` — sticky header riêng (logo RF + Đăng nhập ghost + CTA "Tạo Ví hồ sơ"), hero lớn (H1 tới 52px) + scanner mock ADR-060 giữ làm minh hoạ có stamp "Minh hoạ", 4 trụ cột, quy trình 3 bước, CTA band, footer riêng; dark-mode pre-paint script copy từ Base; import trực tiếp `../styles/global.css` (kế thừa token Studio Velocity + nền lưới ADR-065... chú ý: lưới nền thuộc ADR-065). **User đã đăng nhập vào "/" → redirect "/overview"** (trừ khi có `?auth_error=` cần hiển thị lỗi OAuth).
- **"/overview" = Tổng quan** (PRIVATE, KHÔNG ép onboarding; chưa có hồ sơ active → Empty-state dẫn về /wallet). Nội dung recommend: header chào tên + ngày vi-VN + #RF-id; 4 stat tile bấm được (Giấy tờ ví x/7 qua `walletFilledCount`, số match, Fit cao nhất, số CV đã tạo); panel "Đối chiếu cao nhất" (top 5 theo score, tick bar 10 khe, meta company · budget · ngày ghép sẵn); panel "Độ sẵn sàng của Ví" (checklist `walletReadiness` ADR-044, tick tròn xanh/chưa đạt); "Việc cần làm tiếp" (3 nút → /wallet, /dashboard, /profiles).
- **Nav đổi tên**: "Trang chủ" → "Tổng quan" href `/overview`, icon TiThLarge (emerald giữ nguyên), áp cho sidebar desktop (Base.astro), drawer mobile (MobileNav) và tab bar đáy; pageLabel fallback "Tổng quan".
- **Gotcha .astro (lần 2, nghiêm trọng hơn):** expression phức tạp trong template (nested ternary + `Math.round` trong `class:list`, template literal `${}` lồng expression, fragment `<>`) làm astro-compiler sinh TSX hỏng — esbuild báo "Expected ) but found }" ở vị trí SAI (stale sau nhiều edit, dev 500 nhưng tsc không bắt vì .astro không được tsc check). Nguyên tắc: **.astro template chỉ render thuần — mọi phép tính/ghép chuỗi/class điều kiện precompute trong frontmatter**; dùng `<Fragment>` không phải `<>`.

**Phương án đã loại:** "/" phân nhánh theo auth (landing cho khách + dashboard cho user — navigation mơ hồ, SEO kém); Tổng quan đặt ở "/dashboard" (trang đó đã là Đối chiếu matching chi tiết ADR-044); landing dùng Base layout (sidebar bất tiện cho khách).

**Hệ quả:** "/" không còn dùng Base → mọi thay đổi chrome sau này phải rà thêm landing; breadcrumb Base "Trang chủ" giờ là landing public; stat "Lượt đối chiếu" đang hiển thị số match của LIMIT 5 (báo cáo ≤5, đúng ngữ cảnh "gần nhất" — nếu cần tổng số thật phải đếm riêng); route "/overview" thêm vào PRIVATE_PREFIXES.

## ADR-073 — 2026-10-24 — accepted — Phục hồi nền lưới hairline cho body (đảo ngược phần "bỏ lưới" của ADR-066)

**Bối cảnh:** ADR-065 thêm nền body lưới hairline 32px; ADR-066 (Studio Velocity) bỏ theo DESIGN.md asset (canvas phẳng #f8f9ff). Chủ project sau đó chủ động yêu cầu đưa lưới trở lại.

**Quyết định:** giữ `background-image` lưới 1px × `--border` pha 60% (`color-mix`), ô 32px, đặt trên `body` trong `@layer base` của `global.css` — mọi trang (kể cả landing standalone) đều nhận; tự đậm/nhạt theo light/dark vì dùng token `--border`. Không đổi gì khác của ADR-066 (token màu, font giữ nguyên).

**Supersedes:** một phần ADR-066 (mục "bỏ lưới hairline" trong canvas nền). **Hệ quả:** lưới hiện xuyên mọi canvas trống; các panel đặc (card/sidebar) vẫn che như thường.

## ADR-074 — 2026-10-24 — accepted — Redesign layout Không gian Quyết định: rail + featured + ledger + motion layer (animate-ui CountingNumber)

**Bối cảnh:** `/dashboard` (màn 2 Decision Engine, ADR-067) sau thời gian dài adds-on trở nên đơn điệu: kanban 3 cột ngang cao lênh đênh (cột "Cần bổ sung" 9 card còn 2 cột kia gần trống), 12 card cùng một khuôn, 4 stat card + 3 chart card giống hệt nhau. Chủ project yêu cầu redesign layout "cho đa dạng" và dùng animate-ui (https://animate-ui.com) cho UI animation.

**Quyết định:**

1. **Kanban 3 cột → bố cục 2 vùng lệch tỷ lệ** (`xl:grid-cols-[264px_1fr]`): rail trái sticky (Pipeline đối chiếu: 2 stage Đủ apply/Cần bổ sung với count + thanh share; panel "Đã chốt & Lưu trữ" tách riêng — bỏ cột rỗng thứ 3), vùng phải chia 2 khu đối lập: **"Cơ hội sẵn sàng"** (score ≥ 70) = featured cards giàu cấu trúc grid 2 cột, và **"Cần bổ sung"** = ledger rows đánh số `#01…` hairline dày đặc (khớp ngôn ngữ ledger/folio ADR-061). Giữ nguyên contract của BatchApplyBar/SelectCheckbox (`data-batch-row`, `data-ready`, `data-job-id`, `data-title`, `data-apply-url`), `.tailor-btn`, `.run-match-btn`, filter GET, auto-run ADR-044.
2. **Zone stats**: bỏ 4 stat card cùng khuôn → 1 panel readiness (donut 3 tier, tâm = % đủ apply counter) + 1 panel chia 3 ô stat (Điểm cao nhất / Kỹ năng cần bù / Việc làm phù hợp); 2 area chart đổi span 7/5 bất đối xứng.
3. **Motion layer (nguồn animate-ui, license MIT + Commons Clause cho phép dùng trong app):**
   - `src/components/animate-ui/counting-number.tsx` — vendored từ `@animate-ui/react` v2.2.1 `primitives/texts/counting-number`, lược tempo-provider, giữ spring + `prefers-reduced-motion` + sr-only giá trị cuối. Dependency mới: `motion` v14 (chunk riêng ~24.5KB gzip, lazy qua `client:visible`). Lưu ý: SSR hiển thị `fromNumber=0` trước khi hydrate — hành vi chuẩn animate-ui; không dùng cho số trên fold.
   - Reveal stagger CSS thuần: `[data-reveal]` + `is-in` qua IntersectionObserver một lần (không scroll listener), delay theo `--reveal-i`; `js-reveal` class thêm bởi `is:inline` trước paint (không JS → hiện bình thường); `@media print` + `prefers-reduced-motion` luôn ép opacity 1.
   - Đổi view pane (Kanban/Lịch/Todos) thêm fade-in CSS khi unhide.
4. **Hard constraint #12 áp cho filter bar**: mobile bỏ shell card (flush `bg-secondary/50`, không viền/bo góc), chỉ viền+card từ `md`.

**Supersedes:** một phần ADR-067 (layout cột kanban 3 cột của view Kanban; logic view switcher + Lịch/Todos shell giữ nguyên). **Hệ quả:** grip icon trang trí giả (fake affordance) bị bỏ; CountingNumber island hóa các con số (score card, count rail, stat) — thêm ~10 island nhỏ `client:visible` dùng chung 1 chunk motion; ledger cột phải `minmax(18rem,auto)` giữ score/tick-bar thẳng cột tuyệt đối.

## ADR-075 — 2026-10-24 — accepted — Redesign view "Lịch biểu & Slots" thành timeline trong ngày + checklist kết nối (đồng bộ ADR-074)

**Bối cảnh:** tiếp ADR-074, chủ project yêu cầu redesign nốt view "Lịch biểu & Slots" của `/dashboard` (màn 2, shell ADR-067): layout cũ là 2 panel trắng ngang (`max-w-md` + `flex-1`) với 2 row sự kiện đơn điệu, để khoảng trống chết lớn bên dưới panel phải.

**Quyết định:** grid `lg:grid-cols-12` (5/7, cùng nhịp stats zone ADR-074):

1. **Panel lịch tháng** (col-5, `self-start`): giữ nguyên toàn bộ id/logic JS (`mini-calendar-title`, `mini-calendar-grid`, `cal-prev/next`, `cal-week`) — chỉ nâng nhịp (header border-b, legend chips wrap).
2. **Panel "Slots & sự kiện hôm nay"** (col-7): 2 row ngang → **timeline dọc 3 cột** (giờ mono căn phải | rail dot + line | card sự kiện): 14:30 Phỏng vấn Vòng 2 (stamp "Phỏng vấn", note dẫn chứng ví — nhất quán mock với view Todos), 17:00 Hạn phản hồi thư Offer (stamp "Hạn chót", note kịch bản A $4,700), slot cuối dashed "Chưa có slot khác trong ngày" thay khoảng trống chết. Đoạn văn mô tả "sẽ xuất hiện khi kết nối" → 2 chip "Sắp kết nối" (Google Calendar, Deadline deal lương) + 1 dòng chú thích.
3. **Reveal trong pane ẩn hoạt động tự nhiên**: `[data-reveal]` được IO observe từ load; pane `hidden` không intersect → khi bấm tab mở pane, IO fires và stagger chạy (đã smoke: 2/2 is-in sau khi mở tab). Dot/line timeline cùng tâm cột (đo DOM x=870/870).

**Supersedes:** một phần ADR-067 (trình bày view Lịch; tính chất shell mock + logic client-side giữ nguyên). **Hệ quả:** view Todos giữ nguyên cấu trúc (đã ổn, không trong phạm vi yêu cầu); copy mock calendar giờ đồng bộ nội dung với mock Todos ($4,700/+12%, bằng chứng ví).

## ADR-076 — 2026-10-24 — accepted — View Lịch phủ kín body: giãn panel full-height + week strip + hàng "Việc cần làm trước slot"

**Bối cảnh:** sau ADR-075 chủ project phản hồi view Lịch "còn trống chỗ nhiều quá" — 2 panel kết thúc sớm (~600px) để trống dưới calendar và dưới timeline so với body max-w-1480.

**Quyết định:**

1. **2 panel trên giãn bằng nhau**: bỏ `self-start` của panel lịch; legend calendar dùng `mt-auto` ghim đáy panel; panel timeline `flex-1` + ol `flex-1` + slot trống cuối `flex-1` giãn lấp chiều cao (đo DOM: 2 panel 409/409px).
2. **Week strip "tuần hiện tại"** (id `cal-week-strip`, client render cùng script mini calendar): 7 ô T2-CN, hôm nay nền primary — lấp phần đầu panel lịch, cho bối cảnh tuần của các slot.
3. **Hàng full-width "Việc cần làm trước slot"** dưới 2 panel: 3 card (Trước 14:30 Ôn tập Core Banking / Trước 17:00 Phản hồi Offer / Trước 19:30 Nộp hồ sơ VNG) — dùng NGUYÊN copy mock của view Todos (ADR-067), không bịa nội dung mới; stamp thời gian "Trước HH:MM" thay checkbox để không đụng counter `.todo-check` của view Todos.

**Hệ quả:** đáy nội dung view Lịch giờ vượt viewport (1012px > 900px đo DOM) — hết vùng trống chết; các id/logic JS cũ (`mini-calendar-*`, `cal-prev/next`, `cal-week`) giữ nguyên.

## ADR-077 — 2026-10-24 — accepted — Mobile: section đang xem mở full, section chưa xem thu gọn dạng bar icon (accordion đơn)

**Bối cảnh:** chủ project yêu cầu trên mobile view: section đang xem hiển thị đầy đủ, các section chưa hiển thị thu gọn "dạng icon" — trang `/dashboard` mobile dài (rail + featured + ledger + stats + charts xếp dọc ~3500px) gây mệt khi scroll.

**Quyết định:** pattern `.m-sec` (mobile section accordion) áp cho 5 section của view Kanban:

1. **Cấu trúc**: mỗi section bọc `.m-sec` gồm `.m-sec-btn` (bar icon 44px+: icon tile + tên + sub-label/count + chevron) và `.m-sec-body > .m-sec-inner` (nội dung gốc). CSS: mobile (<lg) body `grid-template-rows: 0fr→1fr` animate cubic-bezier(0.16,1,0.3,1) (không animate height — imperceptible reflow); `≥lg` btn `display:none`, body luôn full — desktop không đổi.
2. **Accordion đơn**: mở section mới tự thu section đang mở (một "trang" full tại một thời điểm đúng yêu cầu); `aria-expanded`/`aria-controls`/`role="region"` đầy đủ; tôn trọng `prefers-reduced-motion` (transition none).
3. **Mặc định**: chỉ "Cơ hội sẵn sàng" (featured, section chính) mở sẵn; Pipeline/Cần bổ sung/Phân tích & chỉ số/Xu hướng đối chiếu thu gọn. Header gốc từng section `hidden lg:flex` (mobile btn thay thế).
4. **Tương tác với motion layer sẵn có**: section thu gọn height 0 → `[data-reveal]` và CountingNumber `client:visible` bên trong chưa fire; khi mở section, IO fires → stagger reveal + counter đếm — animation chạy đúng lúc nội dung thực sự nhìn thấy.

**Hệ quả:** smoke mobile 390px: 5 bar hiển thị, body 0px trừ featured 819px; bấm "Cần bổ sung" → mở 1197px + featured thu; desktop 1480px 5 btn display:none, body 458/568/740/250/235 như cũ. Icon dùng toàn bộ lucide đã import (Kanban/CheckCircle2/Target/Puzzle/TrendingUp + ChevronDown mới, đã verify tồn tại v1.59).

## ADR-078 — 2026-10-24 — accepted — /pipeline: graph wires data-driven (NODES/WIRES) + runtime refine theo pin + layer tương tác canvas (hover focus, run animation, pan, minimap sống)

**Bối cảnh:** canvas node màn 3 (`/pipeline`, ADR-067) vẽ 8 đường nối bằng toạ độ `d` hardcode trong template: bezier thoái hoá (control point trùng nhau → đường thẳng), nhiều path lệch 8–22px so với pin thật của card (path cùng y cho các card khác chiều cao, toạ độ 250/320/240/510 đo tay), 2 màu off-token (`#3525cd`, `#ba1a1a`), không nhãn True/False trên cạnh. SVG `pointer-events-none` nên wire không hover được; chọn node không ảnh hưởng wires; "Run Workflow" chỉ đổi chữ nút; Hand tool và minimap là mock tĩnh. Chủ project yêu cầu "làm tương tác lại + tối ưu các đường nối".

**Quyết định:**

1. **NODES + WIRES là nguồn dữ liệu duy nhất** khai báo trong frontmatter `src/pages/pipeline.astro` (vị trí/kích thước node, kết nối + side + offset pin, màu token, dash, nhãn). Frontmatter precompute mọi thứ render (path `d`, `markerUrl`, chuỗi class, vị trí label) — template chỉ map thuần (constraint #13). Path là cubic bezier chuẩn node-editor: control point kéo theo vector pháp tuyến của side (k = 36–110px theo 45% khoảng cách) — hết đường thẳng vô hồn, arrow `markerUnits="userSpaceOnUse"` refX=8 cho mũi tên chạm đúng tâm pin.
2. **Runtime refine:** client đo tâm pin thật qua `getBoundingClientRect` (pin đánh dấu `data-pin`, wire `data-wire`) sau parse + `document.fonts.ready` + `load`, vẽ lại `d` và dịch label về trung điểm bezier — chỉ số `h` ước lượng lúc SSR chỉ còn tác dụng ~1 frame đầu; đổi nội dung card làm đổi chiều cao không bao giờ lệch wire nữa.
3. **Layer tương tác:** hover node/wire → focus mode (wires vào/ra sáng `.wire-hot`, phần còn lại `.wire-dim`/`.node-dim`); click wire chọn node đích (mở inspector); chọn node giữ `.wire-keep` trên wires liên quan; Run Workflow chạy animation theo topology thật (1→2→3→4→TRUE→5a→6→7a/7b, nhánh FALSE/5b nhấp "bypass", wire `.wire-flow` dash chạy, node `.node-running` pulse); Hand tool bật pan-mode (kéo trái vùng trống) + chuột giữa drag mọi lúc; minimap render từ cùng dữ liệu NODES/WIRES (viewBox 0 0 1580 920) với khung viewport cập nhật theo scroll/zoom và click-to-jump.
4. **Bỏ màu off-token**, đưa về bảng: indigo `#4f46e5`, orange `#ea580c`, slate `#64748b`, emerald `#006c49`, red `#ef4444`; nhãn chip mono trên cạnh: TRUE / FALSE / GAP ALERT / INJECT.

**Phương án đã loại:** giữ hardcode + chỉnh số từng path (sửa 1 lần lại lệch khi card đổi nội dung — chính gốc của bug); dùng thư viện graph (react-flow/x6) — overkill cho mockup 9 node, kéo thêm dependency vi phạm tinh thần client-side mock ADR-067; vẽ toàn bộ wire bằng JS sau load (flash trống khi JS chậm) — chọn SSR precompute + refine im lặng.

**Hệ quả:** công thức bezier viết 2 lần (TS frontmatter cho SSR, JS inline cho refine) — chấp nhận cho trang mockup, đã note trong comment; node-6 được thêm width cố định `w-[230px]` để layout deterministic; verify bằng DOM-stub test chạy script thật (15 assert: refine/hover/click/run/pan/minimap) vì không có jsdom trong repo — test này nằm /tmp, không vào CI; US-30 thêm AC canvas tương tác; reduced-motion tắt toàn bộ animation wire/node.

## ADR-079 — 2026-10-24 — accepted — View switcher mobile: tab đang active hiện full, tab không active thu icon + mở rộng accordion sang view Lịch

**Bối cảnh:** phản hồi sau ADR-077: chủ project ví dụ "đang ở tab Lịch mà nó chỉ hiển thị icon, tab Kanban không hiển thị lại hiện full" — vấn đề thật nằm ở **thanh view switcher**: label các tab dùng `hidden sm:inline` cứng theo nút (Kanban luôn hiện nhãn dài kể cả khi không active; Lịch/Todos luôn chỉ icon kể cả khi đang active), ngược với kỳ vọng "tab đang xem full, tab còn lại icon".

**Quyết định:**

1. **Tab bar mobile (<640px)**: mọi label dùng class `.view-tab-label`; CSS hook vào `aria-pressed` (JS switcher đã toggle sẵn) — `[aria-pressed='true'] .view-tab-label` hiện `block` (max-width 12rem, ellipsis; <380px thu 9rem), tab không active `display:none` (icon-only); giảm padding nút mobile để vừa 375-390px; `min-w-0 + shrink-0` icon. ≥640px mọi tab hiện nhãn như cũ. Không đổi JS.
2. **Đồng bộ accordion (ADR-077) sang view Lịch**: panel lịch tháng giữ full (nội dung chính của tab), 2 section phụ — "Slots & sự kiện hôm nay" (ClockIcon) và "Việc cần làm trước slot" (ListTodoIcon) — thu bar icon trên mobile. View Todos giữ nguyên (1 panel duy nhất).

**Hệ quả:** smoke mobile 390px: tab Kanban active → label "Kanban & Scenarios (Tất cả)" hiện, 2 tab kia icon; bấm Lịch → label chuyển sang "Lịch biểu & Slots", Kanban thu icon; 2 bar accordion của Lịch height 0. Desktop 1480px: 3 label full, 2 bar `display:none`, body 399/216px như cũ. Icon mới: ClockIcon (đã verify tồn tại lucide v1.59).

## ADR-080 — 2026-10-24 — accepted — Bỏ trang /pipeline + tổ chức lại /dashboard thành "Hành trình ứng tuyển" (Quyết định / Lịch / Tiến độ)

**Bối cảnh:** chủ project chốt hướng sản phẩm 2026-10-24: (1) màn pipeline mô phỏng hệ thống xử lý (`/pipeline`, dựng từ ADR-067 mockup + wires tương tác ADR-078) mô tả *máy* chứ không phải *việc của người dùng* — chưa cần triển khai cho người dùng cuối; (2) sản phẩm tập trung 3 năng lực ra quyết định nghề nghiệp: **ra quyết định** (todo list), **lên lịch** (calendar), **track trạng thái** (kanban), cùng quay quanh **hành trình ứng tuyển từng vị trí**. Các view Lịch/Todos hiện tại là mock tĩnh không có DB (ADR-067); view Kanban đang là layout featured+ledger của matches (ADR-074/075). Wording toàn bộ UI viết lại theo ngữ nghĩa business (bỏ "Decision Engine & Execution Hub", "Slots", "Scenarios", stamps MEAN/CURR/Gap scan).

**Quyết định:**

1. **Xóa hẳn `/pipeline`** (supersedes phần màn 3 ADR-067 + toàn bộ ADR-078): xóa `src/pages/pipeline.astro`, bỏ mục nav "Phân tích" (Base.astro + MobileNav.tsx), bỏ `/pipeline` khỏi `PRIVATE_PREFIXES` (middleware.ts). Không giữ redirect.
2. **Data model hành trình ứng tuyển** (migration 0010): bảng `board_columns` (cột kanban do user tự định nghĩa theo phong cách Trello), `job_applications` (1 row = 1 vị trí user theo dõi: user_id + job_id UNIQUE, column_id, position, dismissed_at nullable = "đã bỏ qua"), `application_events` (sự kiện lịch: deadline/phỏng vấn/follow-up/nhắc việc, gắn application hoặc tự do). Trạng thái nằm ở bảng riêng user-level, KHÔNG thêm cột vào `matches` (matches là kết quả đối chiếu gắn profile, có thể re-run; quyết định ứng tuyển là của user, độc lập profile).
3. **Cột kanban seed 6 cột chuẩn** lần đầu user mở board (lazy seed): Quan tâm → Đã lên lịch → Đã nộp → Phỏng vấn → Thư mời → Đã đóng; user thêm/đổi tên/xóa (cột trống)/sắp xếp lại cột. Không ép CHECK cứng stage.
4. **Bộ 3 trang "Ứng tuyển" thay toàn bộ view cũ** (theo yêu cầu chủ project cùng ngày: tách sidebar thay vì gộp tab): `/dashboard` = **Quyết định** (todo list matches chưa quyết — "Sẽ ứng tuyển"/"Bỏ qua" + nhóm "Đã bỏ qua" hoàn tác), `/dashboard/board` = **Tiến độ** (kanban + custom columns, DnD HTML5 native), `/dashboard/calendar` = **Lịch** (month calendar + sự kiện). Sidebar nhóm "Ứng tuyển" 3 mục + **badge số liệu thông báo** SSR ngay trong Base.astro (chờ quyết định = stamp-warning / đang theo dõi / sự kiện 7 ngày tới); tab bar đáy mobile giữ 1 mục đại diện + badge. Bỏ featured/ledger/rail/stats/donut/charts + view-switcher (supersedes layout ADR-074/075 và view-switcher ADR-079; đối chiếu sâu từng job vẫn ở /jobs/[id]). Giữ readiness gate, auto-run match, batch tailor. Nav label "Đối chiếu" → "Ứng tuyển".
5. **Không thêm dependency**: DnD HTML5 native (mobile fallback menu "Chuyển cột"), ngày tháng bằng Intl có sẵn. Đảo chiều quyết định: nav label "Đối chiếu" → "Ứng tuyển".

**Phương án đã loại:** thêm cột status vào matches (matches gắn profile_id, re-run đối chiếu sẽ ghi đè; quyết định là user-level); dùng stage CHECK cứng (user muốn custom cột như Trello); drag-drop lib @dnd-kit (thêm dependency, board nhỏ không cần); giữ /pipeline ẩn nav (user chọn xóa hẳn).

**Hệ quả:** ADR-078 (pipeline wires) hết hiệu lực cùng trang; fdd 6.10 + US-30 đánh dấu bỏ /pipeline; API routes mới theo ADR-037 (envelope + assertSameOrigin) cho applications/columns/events; mobile tuân thủ constraint #12 (không card quanh form); CSS `.m-sec` (ADR-077), `.view-tab-label` (ADR-079), `[data-view-pane]` dọn khỏi global.css vì hết dùng. **Gotcha D1 đã ghi nhận:** seed cột chuẩn ban đầu dùng INSERT…SELECT từ chuỗi 6 UNION ALL → runtime D1/workerd fail "too many terms in compound SELECT" (node:sqlite trong test vẫn chạy) — thay bằng SELECT từ `json_each(?)` + `randomblob` (pattern như backfill migration 0006); mọi SQL đa-dòng mới cho D1 phải tránh compound SELECT dài. `isActive` nav đổi sang longest-match để `/dashboard` và `/dashboard/board` không cùng sáng. **Gotcha reveal (bắt sau khi user báo "trang trống"):** trang mới dùng `[data-reveal]` mà thiếu script IntersectionObserver thêm `.is-in` → nội dung nằm `opacity:0` vĩnh viễn — HTML marker + a11y tree + innerText đều "đủ" nên smoke curl không bắt được; script reveal chuyển lên Base.astro chạy mọi trang. Smoke UI phải check computed opacity/visibility, không chỉ marker trong HTML.

## ADR-081 — 2026-10-24 — accepted — Trang Lịch bỏ month grid, chuyển sang "Dòng sự kiện" (agenda flow theo ngày)

- **Bối cảnh:** chủ project yêu cầu làm lại UIUX `/dashboard/calendar` khác hoàn toàn sau 2 vòng iterate theo asset "Aura Calendar" (month grid + panel ngày): (1) lần đầu map sang tokens app bị chê "chả giống", (2) ép sát bảng màu M3 asset xong thì ra lệnh "làm lại khác hoàn toàn". Month grid với data thực tế (ít sự kiện, rải rác) để lưới mostly trống — không phục vụ câu hỏi chính của người tìm việc "sắp tới tôi có gì".

- **Quyết định:**
  1. `/dashboard/calendar` đổi view từ month grid + panel ngày sang **agenda flow dọc theo ngày**: khối ngày bên trái (số ngày cỡ lớn + "Tháng N · Thứ" + badge độ gần "Hôm nay / Ngày mai / Sau N ngày"), thẻ sự kiện chạy trên trục dọc bên phải (node = nút đánh dấu xong, màu theo loại); divider "THÁNG N — YEAR" khi chuyển tháng. Supersedes phần "month calendar + sự kiện" ở mục 4 ADR-080 (data model + API `/api/events` giữ nguyên).
  2. Đầu trang: stats row 4 số thật (Sắp tới / Trong 7 ngày / Hạn nộp gần nhất / Hoàn tất) + segmented **Sắp tới / Đã qua** (tăng/giảm dần theo ngày) + **pill lọc loại sự kiện** bật/tắt client-side (deadline/interview/followup/reminder).
  3. Dialog thêm sự kiện (giữ từ vòng trước): gradient đỉnh, segmented 4 loại màu, ngày/giờ tách ô, ghi chú `notes` (schema sẵn), footer meta gắn vị trí động.
  4. Bảng màu `aura-*` (Material 3 hex từ asset, thêm ở global.css: light đúng asset, dark tự suy cùng hue indigo/navy) tiếp tục dùng cho trang Lịch; không đụng tokens toàn app.

- **Phương án đã loại:** giữ month grid restyle lần nữa (user yêu cầu khác hoàn toàn); view Tuần/Gantt ngang (khó mobile, thêm phức tạp); heatmap năm (đẹp nhưng vô dụng với mật độ sự kiện thấp).

- **Hệ quả:** US-32 AC trang Lịch viết lại theo agenda flow; `ScheduleCalendar.tsx` bỏ state viewYear/viewMonth/gridCells/selectedDay, thêm mode/kindFilter/filteredByDay/visibleDays/stats; h1 trang là sr-only (bỏ folio-panel header); ISO-week helper bỏ. Component giữ tên + props nên `calendar.astro` không đổi interface.

## ADR-082 — 2026-10-25 — accepted — Trang Lịch: week time-grid chuẩn (cột ngày × trục giờ 24h) — supersedes ADR-081

- **Bối cảnh:** sau ADR-081 (agenda flow "Dòng sự kiện"), chủ project phản ứng "giao diện này mà gọi là lịch à" — trang tên Lịch phải nhìn vào thấy khung thời gian, không phải danh sách sự kiện. Month grid (ADR-080 gốc) thì đã bị yêu cầu "làm lại khác hoàn toàn".

- **Quyết định:**
  1. `/dashboard/calendar` = **lịch tuần time-grid**: 7 cột ngày (T2–CN, tuần bắt đầu thứ Hai) × trục giờ 00:00–23:00 (1 giờ = 44px); sự kiện là khối đặt đúng vị trí giờ bắt đầu (viền trái + nền tint theo loại sự kiện, cùng giờ bắt đầu thì chia bề ngang cột), cao 1 giờ mặc định (schema chỉ có startsAt, không có endAt).
  2. **Bấm ô trống bất kỳ** mở dialog thêm sự kiện với sẵn ngày + giờ của ô đó (tính năng lịch thật); click khối sự kiện = đánh dấu hoàn tất (optimistic); nút xóa hiện khi hover khối.
  3. **Now-indicator**: đường đỏ + chấm tại giờ hiện tại trên cột hôm nay, cập nhật mỗi phút; lưới tự cuộn về khung giờ hiện tại khi mở trang; cột hôm nay nền tím nhạt + chip số ngày nền tím.
  4. **Mobile**: dải 7 ngày của tuần cuộn ngang (chip thứ + số + chấm loại sự kiện) + lưới giờ 1 ngày; desktop ẩn/hiện qua `lg:` breakpoint (2 lưới đều render SSR).
  5. Toolbar: khoảng tuần ("20 – 26 tháng 10, 2026") + stepper ‹ Tuần này ›; pill lọc loại sự kiện giữ từ ADR-081; dialog thêm sự kiện giữ nguyên.
  6. Supersedes ADR-081 (agenda flow) — data model + API `/api/events` vẫn như ADR-080.

- **Phương án đã loại:** về lại month grid (bị bác trước đó); view tháng mini + agenda song song (Outlook style — vẫn "danh sách" là chính); time-grid 7 cột cho cả mobile (cột quá hẹp).

- **Hệ quả:** US-32 AC trang Lịch viết lại theo week time-grid; `ScheduleCalendar.tsx` có component con `TimeColumn` (24 slot button + khối sự kiện absolute + now-line), state weekOffset/mobileDay/kindFilter thay mode/visibleDays/stats; giờ hiện tại qua `setInterval` 60s. Bài học ghi nhận: khi user yêu cầu "khác hoàn toàn" với trang mang tên một hình thức quen thuộc (lịch/bảng đồ), đổi cách thể hiện cùng hình thức đó (grid tháng → grid tuần theo giờ), đừng đổi sang hình thức khác hẳn (agenda) làm mất bản chất.

## ADR-083 — 2026-10-25 — accepted — Trang Lịch thêm widget mini-month (cột trái), giữ week time-grid làm lưới chính

- **Bối cảnh:** sau ADR-082, chủ project xác nhận UI week time-grid "ok rồi" nhưng muốn thêm một khối hiển thị "full lịch" theo ảnh minh họa gửi kèm — ảnh là **mini month calendar kiểu widget iOS** (trắng tối giản, tiêu đề tháng giữa + nút mũi tên, hàng weekday viết tắt, ô chỉ chứa SỐ NGÀY, ô tháng kề để trống, không gridline).

- **Quyết định:**
  1. Thêm **mini-month widget** vào cột trái trang `/dashboard/calendar` (desktop `lg:grid-cols-[248px_1fr]`; mobile xếp giữa pill lọc và lưới tuần): tiêu đề `‹ Tháng N, YYYY ›`, hàng T2–CN, grid 7 cột chỉ số ngày — đúng ảnh.
  2. Trạng thái ô: **hôm nay = nền tròn đặc aura-primary chữ trắng**; các ngày **thuộc tuần đang xem = nền tròn aura-primary-fixed/60**; ngày có sự kiện có **chấm 1px** dưới số; hover nền nhạt; ngày tháng kề để trống (theo ảnh).
  3. Tương tác: **bấm ngày → lưới tuần chính nhảy tới tuần chứa ngày đó** (đổi weekOffset + mobileDay); widget **tự bám theo tuần đang xem** (đổi tuần qua stepper → mini-month chuyển tháng theo); mũi tên mini chuyển tháng tự do để xem trước.
  4. Week time-grid (ADR-082) giữ nguyên là lưới chính — không thêm tab/view thứ hai.

- **Phương án đã loại:** tab Tuần/Tháng đầy đủ (user xác nhận UI tuần giữ nguyên, chỉ cần thêm khối "full lịch"); month grid to đè lưới tuần; mini-month có chip sự kiện trong ô (ảnh là mini tối giản chỉ số).

- **Hệ quả:** US-32 AC thêm câu mini-month; `ScheduleCalendar.tsx` root đổi sang grid 2 cột lg, thêm state miniMonthOffset + miniMonth memo + effect bám weekDays + jumpToWeek(); WEEKDAYS_FULL dùng làm title tooltip ô mini.

## ADR-084 — 2026-10-25 — accepted — Trang Lịch: bỏ week time-grid, MONTH calendar làm main section — supersedes ADR-082/083

- **Bối cảnh:** chuỗi iterate UI trang Lịch của chủ project: ADR-082 (week time-grid) → ADR-083 (thêm mini-month cột trái) → chốt "UI đó ok" nhưng ngay sau đó yêu cầu **bỏ week view hẳn** và **mini-month làm main section** ("rồi tôi sẽ nói tiếp" — đang transition giữa chừng,Further chỉ dẫn sẽ tới).

- **Quyết định:**
  1. Xóa toàn bộ week time-grid (TimeColumn 24 slot + now-indicator + dải ngày mobile + auto-scroll) và bố cục 2 cột. Supersedes ADR-082 (week view) + phần widget cột trái của ADR-083.
  2. **Month calendar (phong cách mini-calendar iOS theo ảnh, phóng lớn) = main section** duy nhất: card trắng full-width giãn full chiều cao (`auto-rows-fr`), header "Tháng N, YYYY" + cụm [Hôm nay] ‹ ›, hàng T2–CN, ô = số ngày (không kẻ ô, ô tháng kề trống — đúng ảnh), **hôm nay nền tròn đặc aura-primary**, **ngày đang chọn nền aura-primary-fixed/45** (bấm ô để chọn — state mới selectedDay), **chấm tím nhỏ** = ngày có sự kiện (áp pill lọc).
  3. Toolbar: tiêu đề trang + nút "Thêm sự kiện" (dialog mở với selectedDay 09:00); pill lọc loại giữ; dialog thêm sự kiện giữ nguyên (ADR-081 → nay mở cho ngày đang chọn).
  4. Toggle-done sự kiện tạm không có UI (không còn time-grid) — hàm đã bỏ, sẽ quay lại khi có view chi tiết ngày theo chỉ dẫn kế tiếp của user.

- **Phương án đã loại:** giữ week view ẩn/tab (user nói bỏ); month grid đầy gridline/chip sự kiện trong ô (ảnh user là minimal chỉ số).

- **Hệ quả:** US-32 AC viết lại tạm theo month-main (đang tiếp diễn — đợi chỉ dẫn tiếp); `ScheduleCalendar.tsx` giản xuống còn state monthOffset/selectedDay/kindFilter + dialog; now-interval, weekStartOf, WEEKDAYS_FULL, TimeColumn, jumpToWeek bỏ.

## ADR-085 — 2026-10-25 — accepted — Trang Lịch: ô tháng cao cố định + panel agenda ngày đang chọn — thay layout giãn full-height của ADR-084

- **Bối cảnh:** chỉ dẫn tiếp của chủ project sau bf9952a: ô lịch bị kéo giãn theo viewport (`flex-1` + `auto-rows-fr`) nên quá to, yêu cầu "đừng để ô to như vậy" và làm lại toàn bộ UI trang Lịch.

- **Quyết định:**
  1. Bỏ giãn full-height: lưới tháng dùng **ô cao cố định** (72px mobile / 96px desktop), lưới tự co theo số tuần của tháng; trang không còn wrapper `flex-1 min-h-0`.
  2. Bố cục 2 vùng: lịch tháng (trái) + **panel agenda ngày đang chọn** (phải, 340px, sticky desktop, nằm dưới lưới trên mobile) — hiện giờ, loại, vị trí gắn, ghi chú, empty state + nút thêm; đây là "view chi tiết ngày" mà ADR-084 để ngỏ.
  3. Header trang theo mẫu trang Tiến độ (folio-panel: icon + eyebrow + số sự kiện sắp tới + nút thêm); pill lọc loại giữ, đưa lên header.
  4. Bỏ palette `aura-*` khỏi trang Lịch — dùng token semantic `folio-*`/`foreground`/`muted`/`primary` + màu loại sự kiện (đỏ/hổ phách/primary/xám); dialog thêm sự kiện restyle cùng ngôn ngữ form với dialog trang Tiến độ.

- **Phương án đã loại:** giữ ô giãn theo viewport nhưng giảm max-height (vẫn to ở màn hình cao); nhét chi tiết sự kiện vào ô lịch (ô phải cao mới đủ); drawer/popover chi tiết ngày (panel thường trực hữu ích hơn trên desktop).

- **Hệ quả:** không đổi API/DB; toggle-done vẫn chưa có UI. US-32 AC cập nhật theo bố cục mới. `ScheduleCalendar.tsx` thêm memo `dayEvents`/`upcomingCount` + helper `dayLabel`; bỏ `KIND_STYLE.ring`, `ClockIcon` chỉ còn dùng trong agenda.

## ADR-086 — 2026-10-25 — accepted — Scrollbar macOS-style auto-hide toàn app (CSS-only hover-reveal)

- **Bối cảnh:** chủ project yêu cầu "áp dụng scroll theo macOS, set thành auto hide" khi nhìn trang Tiến độ (board kanban cuộn ngang cả bảng + cuộn dọc trong cột); Chromium trên Linux/Windows vẽ scrollbar classic dày, chiếm chỗ và phá cảm giác UI tinh gọn.

- **Quyết định:**
  1. Thêm 1 block CSS toàn app vào cuối `src/styles/global.css` (không đụng component nào): track + thumb **ẩn mặc định**; thumb = **pill mảnh bo tròn** bán trong suốt (`--foreground` pha 26% qua `color-mix`, lane 10px nhưng pill hiển thị ~4px nhờ border trong suốt + `background-clip: padding-box`) — **hiện khi chuột hover vào vùng cuộn** (`*:hover` — hover lan lên ancestor nên rê vào nội dung con cũng hiện), đậm hơn + dày hơn khi rê trực tiếp lên thumb.
  2. Firefox tương đương bằng `scrollbar-width: thin` + `scrollbar-color: transparent` mặc định → hiện màu theo hover.
  3. Chỉ áp dụng trên thiết bị có chuột (`@media (hover: hover) and (pointer: fine)`); touch (`hover: none`) **ẩn scrollbar hoàn toàn** — mobile native đã có edge-fade.
  4. Không dùng JS lib (OverlayScrollbars/SimpleBar): CSS-only đạt phần lớn cảm giác macOS, không thêm dependency, không rủi ro hydration React island.

- **Phương án đã loại:** lib overlay-scrollbar JS (thêm dep, phải bọc từng container, rủi ro SSR/hydration); `overflow: overlay` (deprecated, không được chuẩn hoá); để OS tự vẽ (Linux chunky — chính là điều user phàn nàn).

- **Hệ quả:** mọi scroller của app (page, board ngang/dọc, calendar, admin) tự nhận style, component không cần class riêng. Giới hạn chấp nhận: thumb hiện theo **hover chuột** chứ không phải theo "đang cuộn rồi fade out" (CSS thuần không bắt được scroll-start cross-browser), cuộn bằng bàn phím không hiện thumb. Không supersedes ADR nào (chưa có ADR về scrollbar).

## ADR-087 — 2026-10-25 — accepted — Bảng Tiến độ: dialog "Chi tiết ứng tuyển" khi click thẻ — chuẩn bị theo đối chiếu AI + CV riêng render trong panel, in A4 ngay

- **Bối cảnh:** chủ project yêu cầu mỗi vị trí đang ứng tuyển phải chỉ ra việc cụ thể để apply luôn — click thẻ kanban thì hiện đầy đủ: cần chuẩn bị những gì, CV ra sao, và có bản CV in ra ngay (user chọn "dialog nổi trên bảng", "nội dung từ đối chiếu AI", "CV hiện ngay trong panel" qua 3 câu hỏi chốt phương án).

- **Quyết định:**
  1. **Click thân thẻ mở `ApplyBriefDialog`** (guard: bỏ qua click vào link/nút/menu; chặn 1 nhịp 350ms sau HTML5 DnD để kéo thẻ không mở dialog). Title-link sang `/jobs/[id]`, dropdown "Việc cần làm" và DnD giữ nguyên. Dialog lớn 2 cột kiểu SettingsDialog (`w-[min(1120px,94vw)]`, phải truyền `sm:max-w-none` đè base — gotcha ADR-071): trái "Chuẩn bị", phải "Bản CV"; mobile thành segmented 2 tab, nội dung flush (constraint #12).
  2. **Dữ liệu qua `GET /api/applications/:id`** (handler GET mới trên route PATCH/DELETE sẵn có; session-auth, read-only nên không cần assertSameOrigin theo ADR-037): trả `{ application, match, tailoredCv }` — match qua `getMatchByJob` (dọn SQL inline của jobs/[id].astro thành hàm chung), CV tailored mới nhất theo (user active profile, jobId) qua `getTailoredCvByJob` + `unwrapTailoredContent` (cũng thay hàm local của /cv/[id].astro).
  3. **Nội dung "chuẩn bị" lấy nguyên từ match AI** (không nhập tay): % kỹ năng đáp ứng + chips "Đã sẵn sàng" / "Cần chuẩn bị bổ sung" + nhận xét AI + ghi chú của user trên thẻ; chưa có match → hướng dẫn chạy đối chiếu ở Quyết định. Stamp `[Đủ apply ngay]` ≥70 / `[Cần bổ sung]` như /jobs/[id].
  4. **CV render ngay trong panel**: `CvDocument.tsx` (React, markup + CSS song hành `/cv/[id].astro` — trang Astro giữ nguyên, sửa section CV phải đổi cả hai, đã comment chéo). Chưa có CV → nút "Tạo CV riêng" (POST /api/tailor, rate limit sẵn) xong refetch; CV lỗi schema → nút tạo lại; kèm link "Mở trang in" sang `/cv/[id]`.
  5. **Print isolation `body.cv-printing`**: `beforeprint` tự bật class khi trong DOM có `.cv-print-area` (áp cả Ctrl+P), `afterprint` gỡ — ẩn mọi body-child không chứa vùng in (`:not(:has(.cv-print-area))`), tháo khung dialog (position static, bỏ viền/nền/animation). `@page A4` nằm trong `<style>` của CvDocument nên chỉ tồn tại khi component mounted. KHÔNG dùng `position:fixed` cho vùng in — fixed chỉ in được trang đầu, CV dài phải nằm trong flow để phân trang.

- **Phương án đã loại:** navigate sang `/jobs/[id]` khi click (mất ngữ cảnh bảng — user chốt dialog); render CV qua iframe `/cv/[id]` (in từ iframe phức tạp + trùng lặp); xuất PDF server-side (Workers không chạy Puppeteer — ADR-005 giữ window.print()).

- **Hệ quả:** route applications có GET (future surface hóa sớm); `ApplicationRow` thêm service `getApplication`; hai bản render CV (Astro + React) duy trì song song — chấp nhận để không refactor trang đang ổn (ADR-072); ownership GET theo `WHERE user_id` — user khác thấy 404 chung như wallet.

## ADR-088 — 2026-10-25 — accepted — Bảng Tiến độ restyle Trello-gradient theo mockup: panel gradient tím–hồng, cột trắng header pastel — thay style zinc của ADR-080

- **Bối cảnh:** chủ project gửi mockup bảng Trello (nền gradient tím #6B4EE6 → magenta → hồng #E85BC8, cột trắng bo góc, **header cột màu pastel riêng** — vàng/mint kiểu "Today/This Week", badge count, nút "+ Add another list" trắng trong suốt) và yêu cầu "edit lại UIUX của section này custom dựa vào mẫu". Bài học từ ADR-066-era: "theo asset" = đúng màu cảm giác, không chỉ layout.

- **Quyết định:**
  1. Trang `/dashboard/board` thành **1 panel gradient fixed-color** (`linear-gradient(130deg,#6B4EE6,#A455C9 45%,#E85BC8)`, rounded-2xl, giống hệt cả 2 theme — brand moment); header trang nằm trực tiếp trên gradient: chữ trắng, icon tile + chip `bg-white/20 backdrop-blur` (bỏ folio-panel trắng); empty state = panel trắng/15 dashed backdrop-blur.
  2. **Cột: trắng cố định** `bg-white/95 backdrop-blur` + shadow tím nhạt, **cả trong dark mode** (như mockup — chữ dùng ink Trello cố định #172B4D / #5E6C84 / #42526E, không theo token theme vì nền cố định sáng); drop-target = ring #6B4EE6.
  3. **Header cột = pill pastel** (`m-2 rounded-xl`) xoay vòng theo **hash column.id** từ palette 6 màu (vàng #F7DE5A, mint #8CE7BE, đào #FBD3A2, lavender #D9D6FE, sky #BEE3F8, rose #FBCFE0; ink đậm riêng mỗi màu đạt tương phản) — hash để màu **không nhảy khi kéo cột hay đổi tên**; chứa title + count pill `bg-black/10` + ellipsis menu; vẫn là drag-handle sắp xếp cột.
  4. Thẻ: trắng, border hairline `#091E421F` hover đậm, radius xl; score pill pastel giữ semantic (emerald ≥80, tím #E7E2FF 70–79, xám #EBECF0) — bỏ biến thể `dark:` vì nền thẻ cố định trắng; note chip #F1F2F4.
  5. "+ Thêm cột" = **pill trắng/25 backdrop-blur chữ trắng** như "Add another list" của mockup; form thêm cột = card trắng cùng ngôn ngữ cột.
  6. **Logic giữ nguyên 100%** (DnD HTML5, menu đổi tên/xóa, dialog ADR-087 hạn/ghi chú/chi tiết, optimistic mutation) — thuần restyle. Scrollbar trong cột (nền trắng cố định): block ADR-086 bổ sung var `--sb-thumb`/`--sb-thumb-strong` + override `.board-col` để thumb tối cả dark mode.

- **Phương án đã loại:** cột theo token theme (mất trắng Trello của mockup); màu header theo label (mất màu khi đổi tên cột) / theo index (nhảy màu khi kéo sắp xếp) → hash id; gradient pha theo token theme (nhạt, sai vibe mockup); thumbnail/numbered badge như mockup (không có dữ liệu — không bịa UI giả).

- **Hệ quả:** `board.astro` đổi wrapper (`.board-page` giờ là panel gradient, giữ nguyên vai trò trong chuỗi flex + cap `main:has`) + header + empty state; `ApplicationBoard.tsx` thêm `COLUMN_ACCENTS`/`columnAccent` + restyle cột/thẻ/ghost-column; `global.css` ADR-086 tách màu thumb thành var. Dark mode trang này cố định theo mockup (gradient + cột trắng như light) — chủ đích. Không đổi API/DB.

## ADR-089 — 2026-10-25 — accepted — MCP OAuth 2.1: Authorization Server trên app origin (DCR + PKCE + refresh rotation) mở connector ChatGPT/Claude web — PAT ADR-064 giữ nguyên

- **Bối cảnh:** ADR-064 expose worker `cv-match-mcp` qua PAT Bearer — Claude Code/Cursor/ZCode nối được bằng token dán tay, nhưng connector kiểu ChatGPT/Claude web chỉ nhận OAuth 2.1 (đã tra spec MCP Authorization 2025-06-18 + tài liệu OpenAI/Anthropic 2026-10). Mục tiêu chủ project: mỗi user kết nối trợ lý AI riêng (bất kỳ client tuân thủ MCP) bằng đúng tài khoản của mình — "mỗi người một con AI riêng".

- **Quyết định:**
  1. **Authorization Server (AS) đặt trên app origin** (issuer = origin của app), worker MCP giữ vai trò resource server thuần theo RFC 9728 — vì session cookie `cvm_session` sống ở domain app nên trang consent dùng được middleware/locals.user sẵn có, không cần chuyển đổi đăng nhập chéo domain. AS gồm: `GET /.well-known/oauth-authorization-server` (RFC 8414), `POST /api/oauth/register` (DCR RFC 7591 — public client, không client_secret), `GET /mcp/connect` (authorization endpoint = trang consent), `POST /api/oauth/authorize` (approve/deny), `POST /api/oauth/token` (authorization_code + refresh_token grant).
  2. Worker MCP thêm `GET /.well-known/oauth-protected-resource` (RFC 9728) trỏ `authorization_servers` về app origin qua **var mới `MCP_APP_URL`**, và mọi 401 kèm `WWW-Authenticate: Bearer resource_metadata="…"` (spec MCP bắt buộc MUST — phần ADR-064 bỏ dở).
  3. **Access token vẫn là PAT `cvmpt_`** (bảng `mcp_tokens`, hash SHA-256) — thêm cột `expires_at` (token OAuth TTL 60 phút; PAT thủ công vô hạn như cũ), `created_via` (`manual`|`oauth`), `client_name`. Refresh token opaque hash riêng bảng `oauth_refresh_tokens` TTL 30 ngày, **rotation bắt buộc** mỗi lần đổi (OAuth 2.1 public client); refresh đã rotate mà bị dùng lại → thu hồi cả chuỗi (dò replay). Thu hồi token ở /mcp lan sang refresh.
  4. **PKCE S256 bắt buộc** mọi flow; authorization code chỉ lưu hash SHA-256 trong `oauth_codes`, TTL 60 giây, single-use (claim bằng UPDATE có điều kiện); redirect_uri exact-match với đăng ký DCR (chỉ https, ngoại lệ http/localhost cho client dev); state echo nguyên văn — client tự đối chiếu.
  5. **Scope giữ đúng mô hình ADR-064**: consent mặc định chỉ đọc (jobs/matches/profile:read), tick chủ động mới có `match:run` — AI không bao giờ có quyền vượt UI của chủ token; mọi tool query vẫn ràng buộc user_id.
  6. Rate limit (tái dùng `auth_rate_limits`): `/register` 20/15p/IP, `/token` 60/15p/IP, `/authorize` 30/15p/user.

- **Phương án đã loại:** AS đặt trên worker MCP origin (session cookie không gửi chéo domain được — phải dựng auth-ticket chuyển đổi phức tạp hơn nhiều); JWT access token (opaque hash đã đủ nhu cầu, không đưa thuật toán ký/verify vào hệ); thư viện/Agents SDK OAuth (ADR-064 đã loại SDK — giữ hand-rolled); cookie `Domain=.workers.dev` chung cho app + worker (public suffix, không tin được); AS bên ngoài Auth0/LogTo (dữ liệu user ra khỏi hệ thống, phí).

- **Hệ quả:** migration 0011 (bảng `oauth_clients`/`oauth_codes`/`oauth_refresh_tokens` + 3 cột mới mcp_tokens); var mới `MCP_APP_URL` khai báo ở cả 3 env của wrangler.mcp.jsonc; PAT thủ công hoạt động như cũ (expires_at NULL = vô hạn); trang /mcp thêm nhóm token OAuth (nhãn client + hạn) + hướng dẫn connector ChatGPT/Claude; RFC tuân thủ: MCP Authorization 2025-06-18 + RFC 8414/7591/9728 (+8707 resource param client tự gửi, AS chấp nhận thêm sau nếu cần chặt). Số ADR 089 vì 088 đã bị session song song (board Trello-gradient) chiếm trong working tree — đúng quy tắc kiểm tra trùng số AGENTS.md.

## ADR-090 — 2026-10-25 — accepted — Bảng Tiến độ đổi sang macOS sáng thuần kiểu System Settings (nền #f5f5f7 + panel trắng hairline + system blue) — supersedes style của ADR-088

- **Bối cảnh:** ngay sau restyle Trello-gradient (ADR-088), chủ project hỏi "ứng dụng style macOS vào section này được không" — chốt qua 3 phương án (glass trên gradient / macOS sáng thuần / tinh chỉnh nhẹ) là **macOS sáng thuần kiểu System Settings**: bỏ gradient, cả section về chất Finder/Cài Đặt macOS.

- **Quyết định:**
  1. **Bộ token scope `--mac-*`** định nghĩa trong `<style is:global>` của `board.astro` trên `.board-page` (island React kế thừa qua CSS var, không truyền props): light đúng macOS (`--mac-bg:#f5f5f7` desktop, `--mac-panel:#ffffff`, hairline `#e4e4e9`, ink `#1d1d1f`/`#6e6e73`, fill `#ececf0`, system blue `#0071e3`) + **dark chuẩn macOS** (`#232326`/`#2c2c2e`/`#3a3a3c`/`#0a84ff`) — cột/thẻ lại theo theme (khác ADR-088 vốn cố định trắng).
  2. Panel `.board-page`: nền `--mac-bg` + viền hairline, bỏ gradient tím–hồng và shadow tím; header chữ ink, icon tile trắng hairline, chip thống kê = fill pill xám.
  3. **Bỏ header pastel của ADR-088** (xóa `COLUMN_ACCENTS`/`columnAccent`): header cột = nền `--mac-panel-2` nhạt + tên cột ink đậm + count pill fill; cột/thẻ = panel trắng viền hairline shadow 1px rất nhẹ; hover thẻ = fill nhạt (chuẩn macOS hover là đổi nền, không đổi viền).
  4. **Accent system blue**: link "Xem tin gốc" xanh không gạch chân (hover underline), drop-target ring + hint line, focus ring input đổi tên/thêm cột; score pill giữ pastel semantic (pill tự chứa tương phản nên dùng được ở cả 2 theme).
  5. "+ Thêm cột" = panel trắng dashed hairline (bỏ pill trắng/25 blur). Logic DnD/menu/dialog giữ nguyên 100% — tiếp tục thuần restyle.
  6. Scrollbar macOS auto-hide (ADR-086) đã sẵn; bỏ override `.board-col` (cột giờ theo theme nên thumb chuẩn hoạt động cả 2 nền).

- **Phương án đã loại:** vibrancy glass trên gradient (giữ vibe 088 — user không chọn); giữ pastel header (không đúng chất System Settings); token macOS đưa vào global.css (scope chỉ trang board, tránh ô nhiễm token app Studio Velocity).

- **Hệ quả:** `board.astro` (panel + token + header + empty state), `ApplicationBoard.tsx` (bỏ palette pastel, đổi toàn bộ sang `var(--mac-*)`), `global.css` (ADR-086 bỏ rule `.board-col`). Dark mode của trang board = macOS dark thật (khác 088 vốn cố định trắng). Font vẫn Be Vietnam Pro toàn app (ADR-066 — không đổi font vì 1 trang). Số ADR 090 vì 089 bị session MCP chiếm ngay giữa 2 lượt grep (gotcha trùng số lần 4).

## ADR-091 — 2026-10-25 — accepted — Bảng Tiến độ: mỗi cột một màu — header pastel đầy màu theo hash id quay lại trên khung macOS của ADR-090

- **Bối cảnh:** sau khi ADR-090 bỏ header pastel cho đúng chất System Settings, chủ project gửi ảnh chụp trạng thái mới: các cột trắng giống hệt nhau, khó phân biệt — "cho mỗi cột một màu khác nhau cho dễ nhìn đi".

- **Quyết định:**
  1. **Header cột = pill pastel đầy màu** (tái dùng cơ chế ADR-088): palette 6 màu (vàng #F7DE5A, mint #8CE7BE, đào #FBD3A2, lavender #D9D6FE, sky #BEE3F8, rose #FBCFE0; ink đậm riêng mỗi màu) gán **theo hash column.id** — bền khi kéo cột sắp xếp hay đổi tên.
  2. Pastel cố định ở **cả light/dark** (kiểu tag màu Apple Notes/Reminders): nền pill tự chứa tương phản nên không cần biến thể theme; phần còn lại của cột/thẻ vẫn theo token `--mac-*` của ADR-090.
  3. Count pill = `bg-black/10` inherit màu ink của accent; nút ellipsis hover `bg-black/10`; input đổi tên trên nền màu = trắng mờ `#FFFFFFCC` + ink cố định #1D1D1F (tránh mac-ink sáng ở dark mode nghịch với nền input trắng).

- **Phương án đã loại:** chỉ chấm màu nhỏ trước tên cột (không đủ "dễ nhìn" theo yêu cầu); màu theo label/index (nhảy khi đổi tên/kéo cột — đã loại từ ADR-088).

- **Hệ quả:** `ApplicationBoard.tsx` thêm lại `COLUMN_ACCENTS`/`columnAccent` (đã dọn ở 090) + header cột đổi từ `--mac-panel-2` sang accent; không đổi gì khác của macOS shell. Toàn bộ vẫn CHƯA COMMIT chung chuỗi 086/088/090.

## ADR-092 — 2026-10-25 — accepted — Bảng Tiến độ: cột co theo nội dung thay vì giãn full khung — chỉnh bố cục full-height của ADR-080/10c006e

- **Bối cảnh:** chủ project chỉ cột trống vẫn hiển thị full chiều cao ("cột chưa có công việc gì mà nó vẫn hiển thị full — fix thành việc tới đâu hiển thị tới đó").

- **Quyết định:** section cột thêm **`self-start` + `max-h-full`**: cột không còn stretch bằng hàng cột mà co đúng theo số thẻ (Trello thật cũng vậy); khi cột dài hơn khung, `max-h-full` (chiều cao hàng cột — chuỗi flex-1/min-h-0 + cap main của 10c006e giữ nguyên) chặn lại và body `overflow-y-auto` cuộn ngầm như trước.

- **Phương án đã loại:** bỏ hẳn cap chiều cao cho cột (cột dài đẩy trang cao vô hạn — mất cuộn ngầm kiểu Trello); min-height cố định cho cột trống (vẫn chiếm chỗ vô ích).

- **Hệ quả:** đo trong IAB verify: cột trống 122px / 1 thẻ 169px / 2 thẻ ~290px so với hàng 775px; computed `max-height: 100%` resolve đúng. Logic DnD/drop-target không đổi (cột trống vẫn là vùng thả với placeholder "Kéo thẻ vào đây"). CHƯA COMMIT chung chuỗi.

## ADR-093 — 2026-10-25 — accepted — Bảng Tiến độ: nền container đậm thêm 1 bậc để cột nổi — chỉnh token --mac-bg/--mac-fill của ADR-090

- **Bối cảnh:** chủ project phàn nàn "background container này màu trắng khó nhìn quá" — nền board `#f5f5f7` gần trắng bằng cột (`--mac-panel #ffffff`) nên cột chìm, thiếu phân tầng.

- **Quyết định:** chỉnh 3 token trong style scope `.board-page` (không đụng gì ngoài trang board): light `--mac-bg` #f5f5f7 → **#ebecf0** (xám bảng đậm 1 bậc kiểu Trello/Finder, cột trắng nổi rõ), `--mac-hairline` → #dcdde3 và `--mac-fill` → #e3e4e9 đậm theo để chip/hover vẫn thấy trên nền mới; dark `--mac-bg` #232326 → **#1e1e20** (cột #2c2c2e tách bạch hơn). Tương phản giữ: ink #1d1d1f trên #ebecf0 ≈ 12:1, ink-2 #6e6e73 ≈ 4.6:1.

- **Phương án đã loại:** nền có màu/tint (phá chất macOS trung tính); chỉ đổi nền riêng hàng cột bằng class cục bộ (token đã scope sẵn — sửa 1 chỗ nhất quán cả header/empty state).

- **Hệ quả:** chỉ đổi giá trị token trong `board.astro` style block; đo IAB dark mode xác nhận container #1e1e20 vs cột #2c2c2e. CHƯA COMMIT chung chuỗi.

## ADR-095 — 2026-10-25 — accepted — Bảng Tiến độ: thẻ VÀ cột LUÔN trắng (cả dark mode) + bộ ink cố định cho nền trắng — user yêu cầu sau ADR-093

- **Bối cảnh:** thẻ đang dùng `--mac-panel` nên ở dark mode trùng màu cột (#2c2c2e), chìm mất ranh giới — chủ project yêu cầu "set color của cái card này auto màu trắng đi"; xong thẻ user nói tiếp "cả background của cái div này nữa" (cột section) — mở rộng cố định trắng ra cả cột.

- **Quyết định:**
  1. **Thẻ** (`motion.article`) màu cố định không theo theme: `bg-white`, border đen nhạt `#091E421F`, hover fill `#F5F6F8`; chữ/chip trong thẻ dùng bộ cố định cho nền trắng — ink `#1D1D1F`, phụ `#6E6E73`, note chip `#F1F2F4`/`#42526E`, link + progress bar `#0071E3` (system blue light đạt tương phản trên trắng; --mac-blue dark #0a84ff không đạt ở chữ 11px trên trắng). Score pill pastel + badge ĐẬU/RỚT (ADR-094) giữ nguyên (tự chứa tương phản).
  2. **Cột** (section) cũng cố định `bg-white` + border `#091E421F` — look Trello gốc: container đậm (ADR-093) → cột trắng → thẻ trắng viền + shadow phân tầng 3 lớp; empty zone "Kéo thẻ vào đây", ghost "+ Thêm cột" (bg-white/60), form thêm cột và input đổi tên đổi sang bộ fixed cho nền trắng; drop-target ring + hint line `#0071E3` fixed.
  3. Header cột pastel (ADR-091) vốn đã fixed — không đổi. Dialog/dropdown (portal ngoài board) vẫn theo theme app.

- **Phương án đã loại:** `bg-white dark:bg-panel` (user nói trắng, không phải chỉ light); đổi token `--mac-panel` của cả trang (kéo header/empty-state board-page theo trắng — ngoài phạm vi user chỉ).

- **Hệ quả:** đo IAB dark mode: 3 tầng rõ — container #1e1e20 → cột trắng → thẻ trắng viền. Số ADR: ghi ban đầu là 094, trùng với ADR-094 "Lộ trình ứng tuyển AI" của session song song (trùng số lần 5 trong 2 ngày) — session kia renumber thành 095 khi phát hiện. CHƯA COMMIT chung chuỗi.

## ADR-094 — 2026-10-25 — accepted — Lộ trình ứng tuyển AI trong dialog thẻ (stepper apply→phỏng vấn→Đậu/Rớt) + liên kết 2 chiều Board ↔ Lịch

- **Bối cảnh:** user phản hồi dialog Chi tiết ứng tuyển (ADR-087) "khác gì cái cũ đâu" — phần match AI trùng trang /jobs/[id]. Ý muốn: click thẻ phải thấy **plan lộ trình từ lúc apply đến lúc phỏng vấn xong, đậu hay rớt**, góc nhìn người đi phỏng vấn, AI gợi ý chi tiết (phỏng vấn ở đâu/lúc nào, chuẩn bị kiến thức gì) và **minh bạch chính xác, không được bịa**. Yêu cầu thêm: liên kết với cả tab Tiến độ lẫn tab Lịch.

- **Quyết định:**
  1. **Bảng `application_steps`** (migration 0012): label/position/focus/prep_json/timeline_hint/state(pending|done|skipped)/done_at/**outcome(offer|reject)**. Plan là dữ liệu user (tick/sửa/xóa) — không TTL, seed lazy lần đầu.
  2. **AI sinh plan lần đầu** (`generate-interview-plan.ts`, tier bulk, prompt build thuần test được): 4–6 vòng theo góc nhìn ứng viên — mỗi vòng: focus (nội dung NEO JD), prep (việc chuẩn bị trước khi đi, ưu tiên kỹ năng còn thiếu), timelineHint **tương đối "T+3–7 ngày"**. App tự nối bước "Kết quả cuối". Chống bịa (`interviewPlanViolations` + unit test): cấm URL, cấm ngày tuyệt đối (LLM không biết lịch công ty — mốc thật do user đặt), cấm label trùng; prompt cấm tên người/link/địa điểm; JD là dữ liệu ngoài (ADR-048). Rate limit 10/15p như tailor.
  3. **UI stepper trong ApplyBriefDialog** (rework cột trái): node check/ring + connector; tick Hoàn thành (optimistic) / Hoàn tác; thêm/đổi tên/xóa bước; bước cuối: **Đậu/Rớt** — `setStepOutcome` tự chuyển thẻ sang cột "Thư mời"/"Đã đóng" (đổi tên cột rồi thì chỉ stamp) + stamp ĐẬU/RỚT; thẻ board hiện progress "1/5" (SSR subselects + refetch GET /api/applications mới). Đối chiếu AI thu gọn 1 dòng + link /jobs/[id]; cột Bản CV + In A4 giữ nguyên ADR-087.
  4. **Liên kết 2 chiều:** mỗi bước có nút **"Đặt lịch"** → callback mở dialog thêm event của trang đang đứng (kind/tiêu đề gợi ý theo tên bước) → sự kiện hiện trên /dashboard/calendar; ngược lại agenda card của sự kiện gắn vị trí có nút **"Xem lộ trình ứng tuyển"** mở chính dialog này tại trang Lịch (ApplyBriefDialog đổi sang nhận `applicationId`, tự fetch — dùng chung board + calendar). Dải "Lịch đã đặt" trong dialog hiển thị sự kiện thật + ghi chú khung thời gian AI chỉ là ước lượng.
  5. **API:** GET /api/applications (list cho refetch), GET /api/applications/:id (+steps +events), POST /api/applications/:id/plan, POST /api/applications/:id/steps, PATCH/DELETE /api/steps/:id — envelope ADR-037, ownership WHERE user_id.

- **Phương án đã loại:** lộ trình cố định không sửa được (user chốt bộ chuẩn + tự chỉnh); lưu tiến độ vào matches (bị re-run ghi đè — ADR-080); AI tự khẳng định ngày giờ phỏng vấn cụ thể (bịa — thay bằng timeline tương đối + lịch thật của user); PDF server-side (Workers, ADR-005).

- **Hệ quả:** ScheduleCalendar (bản ADR-085 chưa commit của session song song) được gắn nút mở dialog — phần đó vào commit của session đó; commit này partial-stage replay để không nuốt restyle ADR-090–093. Migration trùng số 0011 với mcp_oauth đã bị 1 lần — renumber 0012 (rule ADR/US numbering giờ áp cả cho migration). Điểm chưa làm: kéo sắp xếp bước, prep-item tick riêng, roadmap học lồng vào bước.

## ADR-096 — 2026-10-25 — accepted — Lộ trình ứng tuyển chuyển từ dialog sang trang full-page /dashboard/board/[id]

- **Bối cảnh:** sau khi dùng dialog lộ trình (ADR-094), chủ project gửi screenshot và yêu cầu "chuyển thành dạng full page" — modal 1120px chật cho stepper dài + cột CV; trang riêng cho không gian đọc và URL chia sẻ được.

- **Quyết định:**
  1. Trang riêng `/dashboard/board/[id].astro` (SSR check ownership + truyền fallback header, 404 chung như wallet); nội dung là island `ApplyBriefPage.tsx` tự fetch `GET /api/applications/:id` — markup/logic chuyển nguyên từ ApplyBriefDialog, bỏ Dialog wrapper: header trang có nút "← Bảng Tiến độ" + stamps + score + Apply; grid 2 cột, cột CV sticky desktop (`md:sticky md:top-20` + cuộn ngầm); mobile giữ segmented 2 tab.
  2. Click thân thẻ board → `window.location.assign('/dashboard/board/:id')` (bỏ state briefApp + refetchApps — trang board SSR lại khi quay lại bằng nút back). Nút "Xem lộ trình ứng tuyển" trên agenda trang Lịch thành `<a>` navigate.
  3. Form "Đặt lịch" cho bước chuyển INTO trang full-page (tự chứa — không còn callback onSchedule giữa các island); sau khi thêm sự kiện refetch brief để dải "Lịch đã đặt" cập nhật.
  4. `ApplyBriefDialog.tsx` xóa hẳn (không còn chỗ dùng); print isolation giữ nguyên qua CvDocument — thêm rule reset `main#main-content` (max-width/padding) khi `body.cv-printing` vì vùng in giờ nằm trong main thay vì portal dialog.

- **Phương án đã loại:** dialog phóng max viewport (vẫn là modal, không có URL/back); SSR toàn bộ không island (cần interactivity tick/Đậu/Rớt dày).

- **Hệ quả:** một navigation full-page load thay vì dialog tức thời — chấp nhận đổi lấy không gian + URL; phần liên kết lịch trong ScheduleCalendar (ADR-085 chưa commit của session song song) giờ là link navigate; API không đổi gì so ADR-094.

## ADR-097 — 2026-10-25 — accepted — Step-up passkey khi sinh token MCP: user có passkey thì tạo PAT và OAuth approve phải kèm assertion WebAuthn

- **Bối cảnh:** token MCP là credential truy cập dữ liệu cá nhân (PAT vô hạn hạn ADR-064, OAuth refresh 30 ngày ADR-089) — nhưng cả 2 đường cấp chỉ cần session cookie: session bị cắp là tự sinh token được. Chủ project yêu cầu "gen token bằng passkey cho bảo mật". Repo đã có WebAuthn hoàn chỉnh (ADR-059) — tái dụng thay vì dựng lớp 2FA mới.

- **Quyết định:**
  1. **Step-up assertion** tái dùng hạ tầng passkey: purpose challenge mới `'stepup'` trong `passkey_challenges` (cột purpose không có CHECK — không cần migration), bind user_id của session, TTL 5 phút single-use như mọi challenge.
  2. `verifyStepUp` (`src/lib/auth/stepup.ts`): credential PHẢI thuộc user session (không mượn passkey người khác), origin/rpID suy từ request như ADR-059, counter cập nhật chống replay; giữ policy `userVerification: 'preferred'` + không bắt buộc UV (gotcha Linux software passkey UV=false của ADR-059).
  3. Áp cho **cả 2 đường cấp token**: `POST /api/mcp/tokens` (PAT tay) và `POST /api/oauth/authorize` action approve (consent OAuth). Từ chối (deny) không cần — không cấp gì. `GET /api/mcp/tokens` trả thêm `passkeyRequired` cho UI; endpoint mới `GET /api/mcp/tokens/passkey-options` sinh authentication options (allowCredentials đúng passkey của user).
  4. User **chưa có passkey → đi như cũ** session-only (không chặn người chưa kịp tạo passkey; options trả 404 `no_passkey`).
  5. UI: TokenManager chạy ceremony trước POST (icon vân tay trên nút + dòng chú thích); consent `/mcp/connect` đổi nút Đồng ý thành island `PasskeyApprove` khi user có passkey (form thuần khi không); authorize route trả JSON `{redirect}` khi `Accept: application/json` vì fetch browser không đọc được header Location của 302 (opaqueredirect).

- **Phương án đã loại:** bắt buộc mọi user phải có passkey mới được tạo token (chặn user mới/chưa setup — soft step-up là điểm cân bằng đúng); TOTP 2FA (chưa có hạ tầng, phức tạp hơn WebAuthn sẵn có); re-enter password (yếu hơn — password có thể bị keylogger/phishing, authenticator thì không).

- **Hệ quả:** user có passkey mà session bị cắp vẫn an toàn ở tầng cấp token; E2E script tự động sau này phải kèm ceremony nếu dùng user có passkey (demo local chưa có passkey nên flow test giữ nguyên); số ADR 097 sau khi kiểm tra working tree + origin (session song song đang ở 096).

## ADR-098 — 2026-10-25 — accepted — Nới CSP cho font data: URI và Cloudflare Web Analytics beacon — mở rộng ADR-048

- **Bối cảnh:** console browser trên staging (app.khoa.engineer) báo 2 lỗi CSP sau khi gắn custom domain: (1) `Loading the font 'data:font/woff2;base64,…' violates "font-src 'self'"` — Vite inline mọi asset < 4KB (`assetsInlineLimit` mặc định) thành data URI, subset woff2 nhỏ của Fontsource (JetBrains Mono Variable *cyrillic-ext* ~2KB) nằm ngay trong CSS build nên bị chặn; (2) `Loading the script 'https://static.cloudflareinsights.com/beacon.min.js' violates "script-src"` — zone Cloudflare bật Web Analytics tự inject beacon vào mọi trang (script không hề nằm trong code app), và beacon còn POST số liệu RUM về `cloudflareinsights.com` (bị `connect-src` chặn tiếp nếu chỉ mở script).

- **Quyết định:** trong `withSecurityHeaders` (src/middleware.ts): `font-src 'self' data:`; `script-src` thêm `https://static.cloudflareinsights.com`; `connect-src` thêm `https://cloudflareinsights.com`.

- **Phương án đã loại:** tắt Vite inline (`vite.build.assetsInlineLimit: 0`) — đổi hành vi build toàn cục chỉ để né 1 subset font mà app Việt Nam không bao giờ render (cyrillic), trong khi `data:` ở font-src không tạo kênh exfil/injection mới; tắt Web Analytics trên zone — mất số liệu RUM miễn phí không cookie mà user không yêu cầu tắt.

- **Hệ quả:** 2 lỗi console biến mất, analytics CF bắt đầu thu thập thật (trước đó beacon bị chặn hoàn toàn = không có số liệu); `data:` chỉ thêm đúng font-src — KHÔNG thêm cho script/object (giữ nguyên tư tưởng chống injection của ADR-048); nếu sau này tắt Web Analytics trên dashboard thì gỡ đồng thời 2 origin cloudflareinsights khỏi CSP.

## ADR-099 — 2026-10-27 — accepted — MCP tool ghi ví hồ sơ: scope `wallet:write` cho `add_wallet_item` (chỉ THÊM) + `get_wallet` đọc ví có id — mở rộng ADR-064/089, giữ mô hình "AI quyền ≤ UI"

- **Bối cảnh:** test E2E kênh MCP (2026-10-27, PAT account thật) xác nhận 5 tool đọc + run_match hoạt động, nhưng chủ project muốn trợ lý AI đã nối (Claude/ZCode/ChatGPT qua PAT hoặc OAuth ADR-089) THÊM được thông tin cá nhân vào ví /wallet thay vì chỉ đọc — đúng tầm nhìn "mỗi người một con AI riêng" (ADR-089). Cho tới giờ mọi tool ghi đều bị loại theo mặc định read-only của ADR-064/053.

- **Quyết định:**
  1. Scope mới `wallet:write` — opt-in bằng checkbox riêng ở CẢ HAI đường cấp token (tạo PAT tay /mcp + consent OAuth /mcp/connect), mặc định vẫn chỉ đọc.
  2. Tool `add_wallet_item` (scope `wallet:write`, rate limit riêng `mcp-wallet-write` 30 lần/15 phút/user): input `{kind, data}` với kind ∈ 7 loại ví; gọi đúng `saveWalletItem` của service layer nên mọi ràng buộc của UI giữ nguyên — zod `walletKindSchemas`, ownership `user_id`, write-through `rebuildActiveProfile` (ADR-041), seed-vì-từ-profile lần đầu (ADR-054).
  3. Guard riêng cho kênh AI mà UI không cần: `basic_info` là mục đơn nên tool GỘP các trường được gửi vào dữ liệu hiện có (agent gửi `{phone}` không được phép xoá `fullName` sẵn có — chống ghi mất dữ liệu); `skill` trùng tên (không phân biệt hoa thường) trả về id cũ kèm `existed: true` thay vì thêm bản sao.
  4. Tool `get_wallet` (scope `profile:read`) trả toàn bộ ví kèm `id` từng mục — `get_profile` chỉ trả bản chiếu rút gọn không có id, agent không đủ ngữ cảnh để ghi an toàn.
  5. CHỈ THÊM: không expose update/delete wallet qua MCP trong ADR này — sửa/xoá vẫn phải vào app (thu nhỏ mặt tấn công khi token bị lộ).
  6. Hardening theo yêu cầu chủ project ("AI chỉ được dùng tính năng, không được làm gì hệ thống" — audit 2026-10-27): payload `data` cap 8KB riêng cho kênh MCP (schema ví không maxLength từng trường text — không cap thì token lộ nhét được chuỗi ~1MB vào ví 30 lần/15 phút); skill do AI thêm LUÔN `source: 'extracted'`, xoá `confirmedAt` — quyền "user_confirmed" chỉ user bấm xác nhận trong app mới có (ADR-056).

- **Phương án đã loại:** tool `mutate_wallet` chung thêm/sửa/xoá (quyền quá rộng cho v1 ghi); ghi thẳng `profiles.structured_json` (vi phạm ADR-041 — profiles là bản chiếu chỉ sinh lại từ ví); dùng chung scope `match:run` cho mọi thao tác ghi (một scope một ý nghĩa, ghi ví không tốn quota LLM); bỏ rate limit (token lộ = spam vô hạn vào ví).

- **Hệ quả:** worker có 7 tools; token cũ không có `wallet:write` gọi tool mới nhận `insufficient_scope` (cùng hành vi đã xác nhận khi test); `ALL_SCOPES` (khai báo RFC 8414/9728) tự thêm `wallet:write`; FDD 3.9 + US-36.

## ADR-100 — 2026-10-28 — accepted — Dựng lại /mcp theo paradigm trang Cài đặt: nav danh mục pill + panel phải SSR `?tab=` (connect/tokens/scopes) — thống nhất ngôn ngữ UI với /settings (ADR-065) và /security (ADR-063)

- **Bối cảnh:** /mcp từ ADR-089 dùng layout 2 cột ad-hoc (ConnectPanel 7/12 + TokenManager 5/12, mỗi island tự vẽ shell card riêng) — lệch hẳn ngôn ngữ "settings" app đã chuẩn hóa ở /settings (nav pill + panel) và /security (nav danh mục + panel). Chủ project yêu cầu đập đi xây lại "giống mấy cái setting" (2026-10-28).

- **Quyết định:**
  1. /mcp dùng đúng paradigm /settings: nav danh mục pill (mobile = dải chip cuộn ngang, desktop = cột 210px) + 1 panel phải duy nhất `md:rounded-xl md:border md:bg-card md:p-5` (mobile flush không card — Hard constraint #12); tab SSR qua `?tab=`: `connect` (mặc định) / `tokens` / `scopes`.
  2. Header panel (icon + tiêu đề + phụ đề + stamp trạng thái) render SSR ở trang; ConnectPanel/TokenManager chỉ còn phần thân (bỏ shell + heading riêng), row hairline `min-h-14 border-b border-border/70` như AppearanceSettings.
  3. Tab mới `scopes` (SSR thuần, không island): 7 tool theo 2 nhóm "Đọc dữ liệu — luôn bật" / "Chạy & ghi — chỉ khi cấp quyền" kèm scope chip + rate limit, kèm checklist "Luôn được đảm bảo" — nội dung THẬT theo tools.ts/tokens.ts (ADR-064/089/099).
  4. Badge nav + stamp panel đếm SSR bằng `listMcpTokens` (lọc revoked + hết hạn): số kết nối OAuth, số token hoạt động.

- **Phương án đã loại:** gộp /mcp thành tab của /settings (đổi IA, sidebar và client OAuth đã anchor /mcp); giữ layout 2 cột cũ chỉ restyle CSS (bố cục chính là thứ bị đập).

- **Hệ quả:** island chỉ tải ở tab tương ứng — trang mặc định nhẹ hơn bản cũ (không còn tải TokenManager ở /mcp trần); badge đếm SSR stale tới khi refresh (cùng tradeoff /security); FDD 3.5 + US-28 cập nhật mô tả UI.

## ADR-101 — 2026-10-28 — accepted — Tháo cap nội dung 1480px của shell Base: main + footer fill toàn khung app (topbar vốn đã full-width) — trang cần hẹp tự cap riêng

- **Bối cảnh:** trên màn 1920px, khung nội dung bên sidebar 252px rộng ~1668px nhưng `main` của Base.astro cap `max-w-[1480px]` (từ shell Studio Velocity) → mọi trang để trống dải ~190px bên phải, trong khi topbar lại full-width — nội dung lệch cột với chrome. Chủ project: "cho cái container ra fill width luôn" (2026-10-28, khi nhìn /mcp ADR-100).

- **Quyết định:** bỏ `max-w-[1480px]` (+ `mx-auto` vô nghĩa) ở `main` và ở wrapper trong `app-footer` của Base.astro — nội dung Base fill hết khung; các trang cần bố cục hẹp đã tự cap sẵn (/security 1200 ADR-062, /wallet 1400, landing tự cap, login dùng AuthLayout riêng không qua Base này).

- **Phương án đã loại:** chỉ breakout riêng /mcp bằng margin âm (không thoát được max-w của cha, hack mong manh, lệch footer); nâng cap lên con số lớn hơn (vẫn còn dải trống trên màn lớn hơn).

- **Hệ quả:** các trang từng dựa vào cap 1480 (/mcp, /overview, /settings, /dashboard/*, /jobs, /profiles) giờ fill width — đúng ý "fill width luôn"; /security giữ 1200 như thiết kế dual-column; docs/ui-design-prompt.md dòng "Content max-width ~1480px" cập nhật theo.

## ADR-102 — 2026-10-28 — accepted — Tab Kết nối nhanh /mcp chuyển sang 2 card (Trợ lý AI + Custom endpoint) với chấm xanh "đã kết nối" — tinh chỉnh hiển thị của ADR-100

- **Bối cảnh:** chủ project muốn tab connect bớt dạng danh sách hàng: "1 card chứa các AI, 1 card chứa custom endpoint, mỗi AI một nút bấm để connect, connect xong hiện chấm xanh" (2026-10-28).

- **Quyết định:**
  1. Tab connect bỏ panel đơn: grid 2 card — "Trợ lý AI" (lg:col-span-2, grid tile 2 cột từng client, nút Kết nối/Chi tiết mở dialog hướng dẫn như cũ) + "Custom endpoint" (endpoint + copy + JSON mcpServers + link tab Token).
  2. Chấm xanh (animate-ping emerald) trên tile + label "Đã kết nối ·" khi có token OAuth đang sống khớp client: trang SSR dedupe `client_name` từ listMcpTokens, ConnectPanel khớp bằng `matchClientId` (contains lowercase; "claude code" check trước "claude"; cursor nhóm cursor/cline/windsurf/zcode/vscode) — có test riêng connect-panel.test.ts.
  3. Tab tokens/scopes giữ nguyên panel ADR-100.

- **Phương án đã loại:** nút Kết nối deep-link thẳng vào cài đặt từng client (không có đường link chuẩn công khai, dialog hướng dẫn vẫn là flow thật); Poll trạng thái connected realtime (SSR theo refresh là đủ, token OAuth do client chủ động tạo).

- **Hệ quả:** trạng thái connected chỉ cập nhật khi load lại trang (giống badge đếm /mcp khác); client_name lạ không khớp tile nào → không có chấm xanh (dữ liệu vẫn thấy ở tab Token); FDD 3.5 + US-28 cập nhật.

## ADR-103 — 2026-10-28 — accepted — Nút Kết nối tile AI nhảy thẳng trang thêm connector của client ("kiểu proxy"): mở tab mới + copy endpoint sẵn + dialog hướng dẫn vẫn mở ở tab VIECNHANHAI

- **Bối cảnh:** chủ project muốn bấm Kết nối là "chuyển hướng sang con AI đó để user đăng nhập luôn, kiểu làm proxy" — thay vì chỉ hiện dialog hướng dẫn (ADR-102).

- **Quyết định:**
  1. CLIENTS thêm `connectUrl` best-effort: Claude `claude.ai/settings/connectors`, ChatGPT `chatgpt.com/#settings/Connectors` — UI bên họ có thể đổi, chấp nhận drift.
  2. Bấm "Kết nối": mở tab mới sang connectUrl TRƯỚC (giữ user-gesture cho popup blocker) → copy endpoint vào clipboard (toast hướng dẫn) → vẫn mở dialog guide ở tab mình để user tra bước khi quay lại (ChatGPT cần Developer mode, v.v.). Thân tile bấm được = mở guide; đã kết nối nút thành "Chi tiết". Dialog cũng có nút "Mở trang kết nối <tên>".
  3. Client không có URL web (Gemini CLI, Claude Code, Cursor & editor) giữ hành vi cũ: nút mở dialog.
- **Phương án đã loại:** proxy/danh hộ phía server — MCP OAuth là client-initiated (RFC 8414/7591: client đăng ký rồi mới mở consent của AS), app không thể thay user đăng nhập vào Claude/ChatGPT; URL scheme `cursor://` không chính thức.
- **Hệ quả:** trải nghiệm gần "proxy" nhất trong chuẩn MCP; connectUrl là liên kết mềm — hỏng thì user vẫn có dialog từng bước; FDD 3.5 + US-28 sync.

## ADR-104 — 2026-10-28 — accepted — Tinh chỉnh tile AI /mcp theo phản hồi: hướng dẫn từng bước chuyển sang icon ? cạnh tên; nút Kết nối chỉ trỏ sang client (không mở dialog); đã kết nối hiện badge "Đã kết nối" thay nút

- **Bối cảnh:** sau ADR-103 chủ project phản hồi: dialog bước hiện ra cùng lúc forward gây rối; muốn hướng dẫn thu về một icon dấu hỏi cạnh tên AI, bấm Kết nối thì "chỉ trỏ sang thôi", và trạng thái đã kết nối phải nhận biết được ngay.
- **Quyết định:** tile AI = tên + icon `CircleHelpIcon` (mở dialog guide, có aria-label/title); nút "Kết nối" chỉ forward (tab mới → fallback same-tab) + copy endpoint, KHÔNG mở dialog; client CLI không có URL web thì nút vẫn mở dialog (đó là flow connect của chúng); đã kết nối → badge stamp-success "Đã kết nối" kèm dot ping thay hẳn nút.
- **Hệ quả:** bớt tiếng ồn khi bấm Kết nối; trạng thái kết nối là visual duy nhất thay thế nút hành động (muốn xem lại hướng dẫn luôn có icon ?); FDD 3.5 + US-28 sync.

## ADR-105 — 2026-10-28 — accepted — Custom endpoint tách khỏi card Trợ lý AI thành tab riêng thứ 2 trong nav /mcp — tinh chỉnh ADR-102

- **Bối cảnh:** chủ project chọn card Custom endpoint (nằm cạnh card Trợ lý AI từ ADR-102) và yêu cầu "chuyển thành 1 section riêng luôn".
- **Quyết định:** nav /mcp thành 4 mục: Kết nối nhanh / **Custom endpoint** / Token truy cập / Quyền & phạm vi. Nội dung custom (endpoint + copy + JSON mcpServers + link tab Token) chuyển sang island riêng `CustomEndpoint.tsx` render trong panel chuẩn cùng PANEL_META header (icon Terminal); card Trợ lý AI giờ chiếm toàn chiều rộng panel — grid tile 2 cột sm, 3 cột xl.
- **Hệ quả:** ConnectPanel chỉ còn trách nhiệm Trợ lý AI (đơn giản island); badge nav tokens/oauth giữ nguyên; FDD 3.5 + US-28 sync.

## ADR-106 — 2026-10-28 — accepted — Restyle tab Token truy cập theo tinh thần GitHub Settings/Stripe (bỏ look "AI dashboard"): metadata đồng nhất, scope chip trung tính, filter + search thật; fix bug parse expires_at đúp Z

- **Bối cảnh:** chủ project giao task refactor chuẩn "Remove the Generic AI Dashboard Look": quá nhiều badge xanh/tím, thiếu phân cấp, khó quét; yêu cầu giữ nguyên API/nghiệp vụ.
- **Quyết định:**
  1. Form tạo token: input rộng (sm:max-w-md) + nút phải, placeholder hướng dẫn "VD: MCP server production", 2 checkbox quyền thành cặp title + mô tả hạn mức (grid 2 cột sm) — bỏ icon trang trí; banner token một-lần đổi neutral (border + bg-muted/50 thay tint tím).
  2. Danh sách: heading "Token của bạn" + bộ lọc Tất cả/Hoạt động/Đã thu hồi (đếm thật) + ô tìm theo tên (client-side, dữ liệu có sẵn); mỗi token 3 hàng cố định — tên + trạng thái text trung tính (Đã thu hồi / Đã hết hạn / OAuth) + action; metadata 1 định dạng "Tạo dd/mm/yyyy · Dùng gần nhất …/chưa dùng · Hết hạn …/Không hết hạn" (+ Client name, Tự động gia hạn cho OAuth); scope thành chip mono `bg-muted` trung tính thay Badge secondary; hairline border-t thay card; revoked dim + line-through tên; nút Thu hồi ghost (đỏ chỉ khi hover/xác nhận), giữ confirm 2 bước inline + passkey step-up (ADR-097) nguyên vẹn.
  3. Bug fix kèm theo: parse thời gian D1 — expiresAt OAuth lưu "YYYY-MM-DD HH:MM:SSZ" (có sẵn Z) bị nối thêm Z thành "…ZZ" → NaN → hiển thị chuỗi thô VÀ isAlive SSR (badge "N hoạt động") đếm sai token OAuth còn sống. Helper parseDbTime mới: có space → ISO hoá, chỉ thêm Z khi thiếu timezone marker — dùng ở cả TokenManager và mcp.astro.
- **Hệ quả:** trạng thái active/revoked/expired phân biệt bằng text + dim (không chỉ màu); "Hoạt động" giờ loại cả token hết hạn — khớp stamp SSR; FDD 3.5 + US-28 sync.

## ADR-107 — 2026-10-28 — accepted — Tạo token chuyển vào modal (Enterprise SaaS / Developer Console): trang chính chỉ còn tabs + search + danh sách; permissions hiển thị baseline + "Tùy chọn nâng cao" thu gọn; thu hồi qua menu "…" + AlertDialog

- **Bối cảnh:** task refactor tiếp theo của chủ project (sau ADR-106): bỏ form tạo token thường trực, một trang quản lý gọn — tạo qua modal, quyền cấu hình trong modal, danh sách là nội dung chính.
- **Quyết định:**
  1. Trang chính: hàng tabs trạng thái (Tất cả / Đang hoạt động / **Đã hết hạn** — trạng thái có thật trong data model qua expiresAt / Đã thu hồi, đếm thật) + nút primary "Tạo token" bên phải; toolbar tìm tên + đếm "n/N token"; danh sách row 3 hàng như ADR-106 giữ nguyên.
  2. Modal tạo (Dialog sm:max-w-md): tên (label + input + hint 1–60 ký tự + note passkey ADR-097, submit disabled khi trống/đang tạo); mục "Quyền truy cập" LIỆT KÊ 3 read scope cơ bản dạng khoá (Lock + tên dễ hiểu + scope mono — backend cấp cố định, không cho bỏ); "Tùy chọn nâng cao" THU GỘN mặc định (chevron + badge +n) chứa 2 quyền opt-in kèm scope mono và mô tả tác động quota — wallet:write gắn tag "Ghi dữ liệu" (amber) vì là quyền ghi nhạy cảm; footer Hủy/Tạo token, lỗi API giữ modal mở (toast), passkey step-up giữ trong submit.
  3. Success flow trong modal: đổi sang màn "Token đã tạo" — secret + copy + cảnh báo chỉ-hiển-lần-này + nút Xong (reset state, secret không log); danh sách refetch sau khi server xác nhận (như cũ).
  4. Thu hồi: menu "…" (DropdownMenu, item destructive "Thu hồi…") → AlertDialog xác nhận (tên token + không hoàn tác, loading "Đang thu hồi…") → DELETE như cũ; token revoked không có menu.
- **Phương án đã loại:** dropdown menu rỗng cho token revoked (không hành động hợp lệ); thêm pagination (API trả toàn bộ list, số lượng nhỏ).
- **Hệ quả:** không còn form thường trực; secret chỉ tồn tại trong state màn thành công của modal; verify E2E trên tab thật (mở modal, bung nâng cao, validation disable/enable, Esc đóng); FDD 3.5 + US-28 sync.

## ADR-108 — 2026-10-28 — accepted — Xóa tab "Quyền & phạm vi" khỏi /mcp — supersedes phần tab tĩnh của ADR-100

- **Bối cảnh:** sau ADR-107, modal tạo token đã liệt kê 3 read scope cơ bản (khoá cố định) + 2 quyền nâng cao kèm mô tả quota/tag "Ghi dữ liệu" ĐÚNG LÚC người dùng cần quyết định — tab tham chiếu "Quyền & phạm vi" (7 tool theo nhóm + checklist) thành thông tin trùng lặp. Chủ project: "xóa đi, user có bao giờ để ý mấy cái này đâu" (2026-10-28).
- **Quyết định:** bỏ tab scopes khỏi nav /mcp (còn 3 mục: Kết nối nhanh / Custom endpoint / Token truy cập), xóa SCOPE_GROUPS + PRIVACY_ROWS + branch render trong mcp.astro; `?tab=scopes` cũ fallback về connect (same pattern ?tab lạ).
- **Phương án đã loại:** giữ làm trang tra cứu (không ai đọc — đúng phản hồi user); gộp vào tab Token (vẫn là văn giải thích thừa).
- **Hệ quả:** thông tin quyền sống ở 2 nơi có ngữ cảnh: modal tạo token (ADR-107) và consent OAuth `/mcp/connect` (ADR-089/099); scope thật của từng token vẫn hiện trong list row; FDD 3.5 + US-28 sync.

## ADR-109 — 2026-10-28 — accepted — Danh sách token chuyển sang bảng compact 5 cột (Token/Trạng thái/Sử dụng gần nhất/Hết hạn/Thao tác) + hàng mở rộng scope — tinh chỉnh ADR-106/107

- **Bối cảnh:** chủ project yêu cầu bảng console gọn hơn: hàng token cũ quá cao, metadata lặp (Tạo/Dùng/Hết hạn + chip scope mỗi dòng), khó quét trạng thái.
- **Quyết định:**
  1. Bảng grid 5 cột desktop (Token | Trạng thái | Sử dụng gần nhất | Hết hạn | Thao tác căn phải), header cột chữ hoa nhỏ, hairline border-b, py-2 compact; mobile xếp dọc — status + metadata xuống dòng phụ dưới tên, không cuộn ngang.
  2. Cột Trạng thái icon + label theo domain model: revoked (BanIcon, xám) > expired (ClockIcon, amber) > active (CheckCircle2Icon, xanh tiết chế) — precedence giữ nguyên backend, không suy đoán.
  3. Scope rút thành nút "n quyền ▾" trên dòng chính — bấm/mục "Xem chi tiết" mở HÀNG MỞ RỘNG (bg-muted/20) chứa scope chips thật + metadata phụ (Tạo, PAT/OAuth, Client, Tự động gia hạn) — đúng spec D "metadata phụ vào phần chi tiết".
  4. Metadata dòng chính chỉ còn Sử dụng gần nhất ("Chưa sử dụng") + Hết hạn ("Không hết hạn") — bỏ ngày tạo khỏi dòng chính (nằm trong chi tiết).
  5. Nút "Tạo token" chuyển lên header panel (SSR id=mcp-create-token, styled primary) — island TokenManager gắn listener mở modal; toolbar chỉ còn tabs + search + đếm n/N cùng hàng.
  6. Actions theo trạng thái: active → Xem chi tiết + Thu hồi… (destructive → AlertDialog như ADR-107); expired → chỉ Xem chi tiết (không có API gia hạn); revoked → không menu.
- **Hệ quả:** 1 viewport thấy được nhiều token hơn hẳn; thông tin quyền không mất (hàng mở rộng + modal tạo); filter/search/count giữ nguyên ADR-106/107; FDD 3.5 + US-28 sync.

## ADR-110 — 2026-10-28 — accepted — Chuẩn hóa logo nhà cung cấp + card provider /mcp theo nhóm (Ứng dụng web / Công cụ lập trình) — component ProviderLogo, ChatGPT dùng monogram trung tính

- **Bối cảnh:** task redesign "Kết nối AI" + thay icon giả: ChatGPT đang dùng BotIcon lucide (giả), Claude Code dùng TerminalIcon (giả) — vi phạm quy tắc không dùng icon ngẫu nhiên đại diện thương hiệu.
- **Quyết định:**
  1. Component `ProviderLogo` (src/components/mcp): map provider id → logo Simple Icons qua react-icons (CC0, đóng gói bundle, không CDN runtime) — Claude (SiClaude), Claude Code (SiClaudecode), Gemini (SiGooglegemini), Cursor (SiCursor); role="img" + aria-label; fallback monogram 3 chữ cái trung tính cho id lạ (không giả vờ logo).
  2. **OpenAI/ChatGPT không có logo**: Simple Icons gỡ OpenAI theo yêu cầu pháp lý của họ; openai.com chặn tải asset tự động (403 cả favicon.svg/ico/apple-touch-icon, cdn 404) → dùng monogram trung tính "GPT" + ghi rõ nguồn/lý do trong code — đúng nguyên tắc "không tìm được logo đáng tin cậy thì fallback trung tính, không giả vờ logo chính thức". Khi nào chủ project tải tay asset từ openai.com/brand (press kit chính thức) thì thay vào là xong.
  3. Card provider mới: chia 2 nhóm thật — "Ứng dụng web" (ChatGPT, Claude) / "Công cụ lập trình" (Gemini CLI, Claude Code, Cursor); card flex-col đồng nhất (logo ô muted/60 + trạng thái badge phải-trên + tên & ? hướng dẫn + mô tả + nút full-width dưới cùng mt-auto); hover chỉ đổi border-primary/30 (cả card KHÔNG phải nút bấm); chưa kết nối → nút primary "Kết nối" (forward ADR-103); đã kết nối → nút outline "Quản lý token" dẫn /mcp?tab=tokens (luồng thật — token OAuth quản lý/thu hồi ở đó, không tạo nút "Ngắt kết nối" giả); dialog title dùng ProviderLogo thay icon màu.
  4. CLIENTS bỏ field icon/color (logo + tint cũ), thêm group + hint chính xác hơn (ghi rõ yêu cầu gói Plus/Pro).
- **Hệ quả:** grid sm:2 / xl:3 cột, chiều cao card đều (mt-auto); không phụ thuộc CDN; logo đổi màu theo theme qua currentColor; FDD 3.5 + US-28 sync.

## ADR-111 — 2026-10-28 — accepted — Polish UI /mcp: bỏ nền lưới toàn trang (supersedes ADR-073), logo OpenAI chính thức từ Wikimedia Commons, header 1 trục, card hover trung tính + nút Kết nối secondary

- **Bối cảnh:** task UI POLISH tiếp theo: nền lưới hairline phủ toàn trang cạnh tranh nội dung; #MCP nằm lẻ góc phải; card hover viền tím + 5 nút primary cùng lúc gây ồn; ChatGPT vẫn monogram "GPT".
- **Quyết định:**
  1. Bỏ `background-image` lưới hairline của body (ADR-073) — app nền sạch trung tính; nhận diện thương hiệu bằng typography + folio-stamps. Ảnh hưởng toàn app, đúng yêu cầu "giảm mạnh nền lưới, nền sạch".
  2. Logo OpenAI: tải "OpenAI logo 2025 (symbol).svg" từ Wikimedia Commons (file có trang nguồn riêng) về `src/assets/providers/openai.svg`, import `?url` (tránh type SvgComponent của Astro), render `<img object-contain>` + `dark:invert` = biến thể trắng chính thức của OpenAI; thay monogram "GPT" trong ProviderLogo.
  3. Header /mcp: h1 + stamp MCP + stamp trạng thái + `#MCP-xxxx` (font-mono, muted) cùng một trục; bỏ span góc phải.
  4. Card provider: `border-border/80`, hover `border-foreground/20` (trung tính, bỏ viền tím), p-4; nút "Kết nối" đổi `variant="secondary"` (tím primary chỉ còn cho nút "Tạo token"); "Quản lý token" outline giữ nguyên.
- **Hệ quả:** trang sạch, hierarchy nút rõ (1 primary tối đa mỗi view); grid nhóm web 2 cột / dev 2-3 cột giữ nguyên ADR-110; verify thật: body backgroundImage=none, img OpenAI/Claude/Claude Code có aria-label, mobile 390px ổn; screenshot IAB bị timeout surface nên verify bằng evaluate + domSnapshot; FDD 3.5 + US-28 sync.

## ADR-112 — 2026-10-28 — accepted — /mcp dựng lại THEO MOCKUP chủ project: 1 card lớn duy nhất (header icon-badge + pill trạng thái + 3 tile lựa chọn + divider + section) thay nav-trái/panel của ADR-100; provider = row ngang logo tròn + nút pill

- **Bối cảnh:** chủ project gửi kèm task polish một ảnh — hóa ra là MOCKUP thiết kế đích (không phải screenshot trang hiện tại như mình hiểu nhầm lúc đầu), phản hồi "sao không làm giống như trong ảnh".
- **Quyết định:**
  1. Bố cục: bỏ nav trái + panel riêng — MỘT card trắng lớn (max-w 1080, rounded-3xl từ md, mobile flush theo HC#12) chứa: header (icon badge muted + "Kết nối AI" + mô tả + pill xanh "n đang hoạt động" khi có token OAuth sống), 3 TILE LỰA CHỌN (Kết nối nhanh/Custom endpoint/Access tokens — thay nav, active nền muted, SSR ?tab= giữ nguyên), divider, section header (tiêu đề lớn + mô tả + note/primary phải).
  2. Provider list: row ngang full-width (bỏ grid card + nhóm web/dev của ADR-110) — logo TRÒN size-12 (Claude vòng màu brand #D97757 chữ trắng; các provider khác vòng trắng viền + logo đen — mọi theme), tên 15-16px + mô tả, nút pill rounded-full bên phải (Kết nối / Quản lý token khi đã nối, dot xanh cạnh tên); divider hairline giữa row.
  3. Nút "Tạo token" (tab tokens) giữ vị trí primary ở header section (pill primary), listener pattern ADR-109 không đổi; CustomEndpoint/TokenManager nội dung giữ nguyên.
  4. Logo: bỏ dark:invert của asset OpenAI (logo giờ luôn nằm trên vòng trắng theo mock).
- **Phương án đã loại:** tile-tab client-side (mất SSR/refresh an toàn); tách nhóm web/dev trong list (mock là list phẳng).
- **Hệ quả:** trang gọn như mock, 1 viewport chứa đủ; mất badge "n/5 đã kết nối" (thay bằng pill header + dot từng row); FDD 3.5 + US-28 sync. Bài học: ảnh đính kèm task UI phải hỏi/hỏi lại "đây là mockup đích hay ảnh hiện trạng" trước khi xử lý theo văn bản.

## ADR-113 — 2026-10-28 — accepted — /mcp full-width: bỏ khung mockup max-w-1080 mx-auto (ADR-112), provider chuyển row-dọc → grid card responsive 1/2/3/4 cột

- **Bối cảnh:** sau khi dựng theo mockup (ADR-112, card căn giữa max-w-1080), chủ project yêu cầu FIX LAYOUT FULL-WIDTH: viewport rộng nhưng trang chỉ chiếm vùng nhỏ giữa màn hình — muốn tận dụng toàn khung bên phải sidebar, cấm "tăng max-width từ nhỏ lên lớn" mà phải bỏ constraint đúng cấp.
- **Quyết định:**
  1. Nguyên nhân gốc: chính wrapper của trang (`mx-auto max-w-[1080px]` đặt khi dựng mockup ADR-112) — parent `main` của Base vốn full-width từ ADR-101. Bỏ `mx-auto + max-w-[1080px]`, wrapper còn `w-full`; padding ngang giữ nguyên chuỗi `px-4/6/8` của shell (không thêm clamp riêng).
  2. Danh sách provider từ row ngang (mock) chuyển lại GRID CARD responsive để dùng tốt chiều rộng: `grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4` — card giữ ngôn ngữ mockup (logo tròn size-12, Claude vòng #D97757, nút pill rounded-full mt-auto, dot xanh khi đã kết nối); 3 tile lựa chọn giữ nguyên 3 cột.
  3. min-w-0 giữ ở text spans (truncate) — không overflow.
- **Hệ quả:** đo thật trên app chạy: desktop rộng card=1263/1327px khung main (~95% sau padding), provider 4 cột (286px/card); laptop 1280: 3 cột; mobile 390: 1 cột, KHÔNG scroll ngang ở size nào; FDD 3.5 + US-28 sync.

## ADR-114 — 2026-10-28 — accepted — Phục hồi nền lưới hairline toàn trang — supersedes ADR-111 (phần nền)

- **Bối cảnh:** sau khi ADR-111 bỏ lưới theo task polish ("giảm mạnh nền lưới"), chủ project hỏi "background dạng lưới đâu rồi" — muốn lại.
- **Quyết định:** trả về nguyên trạng ADR-073: `body` kẻ lưới hairline bằng `--border` pha 60%, ô 32px, tự theo light/dark. Đây là lần lật quyết định thứ 2 của cùng hiệu ứng (066 bỏ → 073 đặt → 111 bỏ → 114 đặt) — ghi nhận đây là preference hay đảo chiều: các task sau có đề cập "nền/trang trí" thì hỏi lại chủ project trước khi bỏ đặt vành đai an toàn.
- **Hệ quả:** mọi trang có lại nền lưới như trước; các thay đổi khác của ADR-111 (logo OpenAI, header 1 trục) không đổi.

## ADR-115 — 2026-10-29 — accepted — Modal Cài đặt: điều hướng cấp 2 cho Bảo mật (Passkey/Mật khẩu/Phiên) ngay trong panel phải — supersedes ADR-071 (mục 2 phần "Bảo mật = 3 lối tắt /security?tab=… đóng popup rồi điều hướng")

- **Bối cảnh:** chủ project yêu cầu luồng Cài đặt nhất quán: mục Bảo mật trong popup hiển thị danh sách Passkey/Mật khẩu/Phiên, nhưng bấm Passkey lại đóng popup rồi sang trang `/security` (ADR-062/063) với layout khác hẳn — mất ngữ cảnh modal. Yêu cầu: mọi thao tác giữ nguyên ngữ cảnh modal, tái dùng tối đa UI hiện có, không phá chức năng.
- **Quyết định:**
  1. `SettingsDialog` thêm state `securityView` (`list|passkey|password|sessions`): hàng danh sách Bảo mật đổi từ link sang nút; màn chi tiết có nút "← Bảo mật" quay lại đúng danh sách; reset về `list` khi đóng modal hoặc chuyển mục sidebar; Esc đóng cả modal (Radix mặc định); focus: vào chi tiết → focus nút quay lại, quay lại → focus hàng vừa mở.
  2. Dữ liệu on-demand qua **GET /api/security** (endpoint MỚI, chỉ đọc, session-auth, GET không cần assertSameOrigin theo ADR-037) — cùng query với frontmatter `/security`, tránh query D1 trên mọi trang (modal mount ở Base khắp app). Refetch sau thêm/xóa passkey và sau đổi mật khẩu để danh sách phiên luôn tươi.
  3. Trích 3 panel dùng chung `src/components/security/{PasskeyPanel,PasswordPanel,SessionsPanel}.tsx` (+ `types.ts`): trang `/security` thay markup inline bằng các panel này (UI giữ nguyên — header/chips/list form port nguyên class); modal render thẳng không card bọc. Một nguồn duy nhất, không bản sao.
  4. `PasskeyManager` thêm prop `onChange?` và `ChangePasswordForm` thêm prop `onSuccess?` (tuỳ chọn, tương thích ngược): có prop thì refetch tại chỗ thay vì `window.location.reload()` — giữ ngữ cảnh modal; trang `/security` không truyền → hành vi reload như trước.
  5. `/security` và `/settings` GIỮ làm deep-link (chủ project duyệt); mục "Bảo mật" trong menu user vẫn dẫn thẳng trang.
  6. Tối ưu không gian: nội dung Bảo mật trong modal cap `max-w-[720px]`; màn chi tiết bỏ header mục chung, chỉ còn nút quay lại (panel tự có header riêng) — bớt khoảng trắng thừa của modal 1292px.
- **Phương án đã loại:** nhét iframe `/security` vào modal (ADR-071 đã loại — không kiểm soát layout/scroll); truyền dữ liệu SSR qua props cho `SidebarUserMenu` (query D1 passkey/phiên trên MỌI trang); giữ `window.location.reload()` trong modal (mất ngữ cảnh — chính là vấn đề đang sửa).
- **Hệ quả:** `GET /api/security` là API đọc đầu tiên của nhóm security (chỉ session-auth, không đổi logic auth/CSRF); `SessionsPanel` nhận `onManagePassword?` (modal chuyển view tại chỗ thay vì link `?tab=password`); Astro island SSR giữ nguyên — panel có HTML server-render (không mất nội dung trước hydrate). Sync FDD 6.8/6.9 + US-37.

## ADR-116 — 2026-10-29 — accepted — Redesign Tổng quan Modern Minimal SaaS + bỏ nền lưới toàn trang (lần 3, theo lệnh văn bản của chủ project) — supersedes ADR-114 (phần nền) và thay UI /overview của ADR-072

- **Bối cảnh:** chủ project giao task redesign /overview theo định hướng Modern Minimal SaaS (tham chiếu Linear): bỏ **hoàn toàn** nền lưới ô vuông (không thay bằng họa tiết khác), bảng màu slate/indigo (#4F46E5 / #F5F7FB / #0F172A / #64748B / #E2E8F0), phân cấp typography rõ, dashboard 2 cột 60/40, metadata dễ đọc — không chỉ đổi màu/bo góc. ADR-114 có dặn "hỏi lại chủ project trước khi bỏ lưới": lần này chủ project bỏ bằng chính task văn bản (explicit) — lượt lật thứ 3 của hiệu ứng này (066 bỏ → 073 đặt → 111 bỏ → 114 đặt → 116 bỏ).
- **Quyết định:**
  1. Xóa `background-image` lưới trên `body` (global.css), không thay thế. supersedes ADR-114 phần nền (ADR-073/111 nay đều hết hiệu lực phần nền).
  2. Token light suy theo bảng màu tham chiếu: `--background #f5f7fb`, `--foreground #0f172a`, `--muted-foreground #64748b`, `--border #e2e8f0`, `--input #cbd5e1`, `--muted`/`--accent` trung tính `#f1f5f9`, `--secondary` giữ tint indigo `#eef2ff` (fg `#4338ca`); `--primary #4f46e5` giữ; **dark mode giữ nguyên** (hạn chế blast radius).
  3. Shell Base (gồm các trang khác — chủ động chấp nhận vì là chuẩn hoá theo task §4A): sidebar 252→**240px**; mục nav active đổi pill đặc `bg-primary text-primary-foreground` → tint tiết chế `bg-primary/10 text-primary font-medium`; topbar + hàng brand sidebar h-14→**h-12** (hai đường viền vẫn thẳng hàng vì đổi cùng nhau; mobile header giữ h-14); bỏ stamp "Workspace" trên topbar; footer bỏ nền `bg-card/55` (chỉ còn border-t).
  4. /overview dựng lại: (a) heading "Tổng quan" 28–30px bold làm điểm bắt đầu thị giác, greeting + ngày màu phụ bên dưới, mã tài khoản `#RF-…` mono khiêm tốn góc phải, **bỏ stamp "OVERVIEW"** và mọi label mono-uppercase siêu nhỏ; (b) 4 stat card: icon chip `bg-primary/10 text-primary` đồng nhất, value sans 26px `tabular-nums` (bỏ mono cho số lớn — mono chỉ còn mã tài khoản/score), label sm + hint 13px, bỏ mũi tên trang trí, giữ nguyên href điều hướng; (c) vùng chính `grid-cols-5` = 3/2 (60/40), nội dung trang tự cap `max-w-[1200px] mx-auto` (theo ADR-101 trang tự cap riêng); (d) Đối chiếu cao nhất = MỘT card duy nhất (header trong card + rows chia bằng hairline divider, không phải card từng hàng): score chip tint (`≥70` = emerald-50/emerald-700, dưới = muted) thay tile đặc, thanh progress mảnh w-20 + "score/100" thay tick 10 khe; (e) Readiness: chip trạng thái văn bản Sẵn sàng/Chưa đủ (emerald/amber tint) + check icon tint `bg-emerald-600/10` thay tròn đặc, phân biệt trạng thái bằng hình dạng (✓ vs –) không chỉ màu; (f) Việc cần làm tiếp: card action rows phân cấp — "Chạy đối chiếu việc mới" primary solid, 2 action còn lại outline.
  5. Giữ nguyên 100% logic nghiệp vụ: query D1, công thức điểm, href/route, empty-state chưa có profile active, callback.
- **Phương án đã loại:** giữ tick-bar 10 khe (đặc thù thương hiệu nhưng khó đọc hơn progress %); icon chip 4 màu khác nhau (vi phạm "màu tiết chế"); đổi cả token dark (phạm vi ngoài task).
- **Hệ quả:** token light đổi trầm hơn ảnh hưởng tinh tế toàn app (nền/xám trung tính thay tint indigo) — chủ đích thống nhất hướng SaaS tối giản; value stat bỏ font-mono là ngoại lệ có chủ ý của quy ước "mono cho mã/số" (số lớn đọc tốt hơn bằng sans). Sync FDD 6.11 + US-31 (mô tả tick-bar → progress).

## ADR-117 — 2026-10-29 — accepted — Redesign Passkey Modern Minimal SaaS + Cài đặt mobile full-screen (bỏ modal nhỏ giữa màn hình < md) — bổ sung vào ADR-115 (điều hướng cấp 2 giữ nguyên), dùng token light mới của ADR-116

- **Bối cảnh:** chủ project giao task redesign UI/UX Passkey theo hướng Modern Minimal SaaS (bảng màu indigo/slate trùng token light ADR-116 vừa land) và yêu cầu bắt buộc: mobile KHÔNG hiển thị modal nhỏ + backdrop mà là trải nghiệm full-screen; giữ 100% nghiệp vụ WebAuthn, desktop giữ modal, /security vẫn là deep-link.
- **Quyết định:**
  1. **Mobile full-screen (ADR-115 giữ điều hướng, đổi container):** `DialogContent` của SettingsDialog dưới `md` = `top-0 left-0 h-dvh w-full rounded-none border-0` (override base qua twMerge, `sm:max-w-none` như gotcha ADR-071); app-bar h-14 riêng (DialogTitle hiện trên mobile / `md:sr-only`, DialogClose riêng — tắt `showCloseButton` builtin, tự render 2 nút đóng theo breakpoint); nav chip là hàng 2; MỘT vùng cuộn nội dung + `pb-[env(safe-area-inset-bottom)]`; nút quay lại Bảo mật chuyển lên app-bar ở mobile (desktop giữ đầu nội dung), focus chọn nút theo `matchMedia(min-width:768px)`. md+ giữ nguyên modal 2 cột ADR-071/115.
  2. **PasskeyPanel:** header gọn 1 hàng (icon tile `bg-primary/10 text-primary` + mô tả "Đăng nhập an toàn bằng sinh trắc học hoặc khóa bảo mật." + badge tint emerald "Khuyến nghị"); lưới `lg:grid-cols-[minmax(0,1fr)_240px]`: vùng chính = PasskeyManager, vùng phụ = "Thiết bị hỗ trợ" (chips giữ nguyên nhãn/icon + dòng "Tùy thiết bị và trình duyệt bạn đang dùng." — không misleading) + block "Chuẩn FIDO2 / WebAuthn" GỘP 2 note cũ (chống phishing + gắn tên miền) — không lặp thông tin.
  3. **PasskeyManager:** empty state dùng `Empty` component chung (icon fingerprint tint + "Chưa có Passkey" + "Tạo Passkey để đăng nhập nhanh và bảo vệ tài khoản tốt hơn."); list item mới (icon tile indigo + badge trạng thái dot emerald/xám + 1 dòng meta "Tạo… · Đăng nhập… · ID…" + nút trash ghost destructive); nhóm thêm = input (không bắt buộc) + `Button` default (CTA indigo) — mobile xếp dọc full-width, `sm:` cùng hàng; unsupported browser → notice amber; logic fetch/WebAuthn/onChange/onSuccess/AlertDialog xóa giữ nguyên 100%._
  4. **PasswordPanel/SessionsPanel:** chỉ align header (cùng pattern icon tile + mô tả 1 dòng, bỏ stamp trùng thông tin); thân panel giữ nguyên.
  5. **Token:** dùng token hệ thống (`primary`, `border`, `muted`, emerald) — bảng màu task trùng token light ADR-116 nên KHÔNG hardcode hex, dark mode tự theo token.
- **Phương án đã loại:** route /settings mobile riêng (thêm kiến trúc route không cần — responsive trong 1 component ít thay đổi nhất); giữ modal + thu padding (vẫn là "cửa sổ nhỏ + backdrop" — trái yêu cầu); hardcode hex bảng màu task (phá dark mode + trùng lặp token).
- **Hệ quả:** `DialogContent showCloseButton={false}` cho settings — tự quản lý 2 nút đóng; verify browser 1440/1024/768/390 + SSR /security; gotcha mới ghi memory: KHÔNG remove node portal Radix khỏi DOM khi debug (React mất reference → render sau đó hỏng — phải reload). Sync FDD 6.8/6.9 + US-38.

## ADR-118 — 2026-10-29 — accepted — Redesign /wallet Modern Minimal SaaS: index thành trang tổng quan, trang mới /wallet/cv quản lý CV tối ưu, restyle /wallet/[slug] — supersedes phần UI của ADR-067 (mockup màn 1)

- **Bối cảnh:** task redesign chủ project: /wallet đang quá tải — form "Nạp Dữ Liệu Thực Chứng" 3 fieldset (Lương & Đãi ngộ / Bằng cấp & Chứng chỉ / Thành tựu Kỹ thuật) + quick-paste + tracker + danh mục + CV tối ưu cùng lúc trên một trang. Quan trọng: form và quick-paste đó là **UI shell mockup của ADR-067** ("backend nối sau") — submit chỉ tạo bản ghi SHA-256 GIẢ client-side, không lưu gì; quick-paste input không nối logic nào. Chip "Tài khoản đã xác thực" cũng hardcode.
- **Quyết định:**
  1. **Xóa mockup**: bỏ form 3 fieldset + script hash giả + quick-paste + dòng "Đồng bộ tự động mỗi 5 phút" (không tồn tại thật). Đây không phải mất chức năng — không có nghiệp vụ nào phía sau. Nhóm "Lương & Đãi ngộ"/"Thành tựu mã nguồn" chưa có backend: nếu chủ project muốn thật, cần schema + API mới (báo cáo chờ xác nhận, không tự làm).
  2. `/wallet` index → **trang tổng quan** theo ngôn ngữ ADR-116: header "Ví nghề nghiệp" + chip xác thực THẬT (query `auth_identities.verified_at`) + lần cập nhật gần nhất + mã #RF; 4 KPI thật (nhóm đã có x/7, tổng mục trong ví, kỹ năng, CV tối ưu); grid 3/2 — trái: danh mục 7 nhóm (MỘT list duy nhất thay vì 2 như cũ: catalog + tracker lặp) + CV tối ưu gần đây (5 mới nhất + link tất cả); phải: "Việc cần làm" (readiness ADR-044 thật + kỹ năng chưa xác nhận ADR-056 + CTA chạy đối chiếu khi sẵn sàng) + shortcuts nhập liệu (WalletImportCv, tài liệu gốc, CV đã lưu). OnboardingBoard (ADR-041) giữ nguyên vị trí đầu trang khi `!onboarded`; JSON export bản ghi (thật) giữ lại dạng link nhỏ.
  3. **Trang mới `/wallet/cv`** (static route thắng [slug] dynamic): quản lý CV tối ưu — tìm kiếm `?q=` + sắp xếp `?sort=date|score` hoàn toàn SSR qua URL params (0 JS, 0 API mới), list gọn: tên việc · ngày tạo · chip điểm match · hành động Xem & xuất PDF (/cv/[id], xuất = window.print theo ADR-005). KHÔNG có nút xóa — chưa tồn tại API delete tailored_cvs, không bịa.
  4. `/wallet/[slug]` restyle: bỏ promo card "Đồng bộ hai chiều" + ping animation + panel 3 stat; giữ 100% WalletSectionEditor + ConfirmSkills + CRUD; thêm nav pills 7 nhóm (điểm trạng thái, active indigo, mobile cuộn ngang ẩn scrollbar) để chuyển nhóm không phải quay lại index.
  5. Không đổi API/schema/auth; mọi query D1 hiện có tái sử dụng (getWalletBundle, listWalletDocuments, walletReadiness).
- **Phương án đã loại:** wizard nhiều bước cho form (tăng số lần chuyển màn, khó sửa dữ liệu sẵn — task cấm); giữ mockup form mà thêm note "sắp có" (vẫn là UI dối); invent API delete tailored CV (ngoài phạm vi).
- **Hệ quả:** /wallet gọn từ ~544 dòng 2 cột nặng → overview 1 màn; US-17 cập nhật AC (layout cũ "xấp giấy tờ một cột" đã thay 2 lần: Stitch ADR-061 → mockup ADR-067 → nay ADR-118); FDD thêm 1.9 /wallet/cv. Session song song chiếm ADR-117 (Passkey) — số này lấy sau khi re-grep đúng protocol.

## ADR-119 — 2026-10-29 — accepted — /wallet chuyển sang TAB THEO CHỨC NĂNG (Hồ sơ / CV tối ưu / Tài liệu gốc) + GỘP 7 trang nhóm thành MỘT form — supersedes ADR-118 (phần layout index + trang con)

- **Bối cảnh:** sau khi xem /wallet dạng overview (ADR-118), chủ project phản hồi: "đây không phải dashboard mà để nhiều section như thế" — muốn MỖI TAB LÀ MỘT CHỨC NĂNG riêng, phần nhập liệu là MỘT form điền liền thay vì chia thành 7 trang topic.
- **Quyết định:**
  1. `/wallet` = tab bar SSR `?tab=` (pill, cùng ngôn ngữ ADR-116): **Hồ sơ** (mặc định) · **CV tối ưu** (n) · **Tài liệu gốc** (chỉ khi flag `walletEnabled`, ADR-053). Tab sai/không hợp lệ → về Hồ sơ. Bỏ toàn bộ layout dashboard của ADR-118 (KPI cards, "Việc cần làm" — readiness đã sống trên /overview; shortcuts).
  2. Tab **Hồ sơ** = MỘT form dài: 7 khối xếp dọc (Hồ sơ cơ bản → Dự án), mỗi khối header icon + tên + số mục + chip trạng thái + island `WalletSectionEditor` (**client:visible** — hydrate khi cuộn tới, thay vì client:load ×7) + `ConfirmSkills` cho kỹ năng; dải anchor chip 7 nhóm (chấm trạng thái) cuộn tới khối (`scroll-smooth` + `scroll-mt`); hàng meta "x/7 nhóm · cập nhật gần nhất" + nút "Nhập từ file CV" (WalletImportCv); OnboardingBoard (ADR-041) giữ đầu tab khi chưa onboarded. Không đổi ANY logic CRUD — thuần composition các island hiện có.
  3. Tab **CV tối ưu**: nội dung trang /wallet/cv của ADR-118 (search `?q=` + sort `?sort=` + list gọn + JSON export) chuyển thành tab, param cùng tồn tại `?tab=cv&q&sort`.
  4. Tab **Tài liệu gốc**: banner chứng chỉ sắp hết hạn + `DocumentBoard` (nguyên trang /wallet/documents cũ).
  5. **Route cũ thành redirect shim** (không dead-link): `/wallet/[slug]` → `/wallet?tab=ho-so#<slug>` (đúng khối nhờ anchor); `/wallet/cv` → `/wallet?tab=cv`; `/wallet/documents` → `/wallet?tab=tai-lieu` (flag off → `?tab=ho-so`). Link sẵn có (NavUser → /wallet/basic-info, wallet-readiness → /wallet/skill|experience từ /overview + /dashboard) tự land đúng chỗ.
- **Phương án đã loại:** viết lại mega-form 1 nút Lưu chung (phải đổi service/api — phạm vi nghiệp vụ, island hiện có đã có validate/save riêng từng nhóm); giữ [slug] song song với form (đúng cái user chê: chia topic).
- **Hệ quả:** index.astro gọn còn 1 trang tab; [slug]/cv/documents chỉ còn shim redirect (vài dòng); số island trên trang Hồ sơ = 7 nhưng client:visible nên hydrate dần; US-17 + FDD 1.7/1.11 sync.

## ADR-120 — 2026-10-29 — accepted — Tab Hồ sơ /wallet chuyển sang Compact Section List: mỗi lĩnh vực MỘT hàng tiêu đề, bỏ empty-state card lớn — tinh chỉnh ADR-119

- **Bối cảnh:** sau ADR-119, chủ project phản hồi tab Hồ sơ "quá thừa không gian": mỗi lĩnh vực chiếm vùng lớn, lĩnh vực chưa có dữ liệu vẫn hiện empty-state card cao (icon + mô tả + nút "Thêm mục đầu tiên") — 7 card trống lặp liên tục, cuộn quá nhiều. Yêu cầu: compact section list — hàng tiêu đề gọn [icon + tên + số mục + nút Thêm], hairline divider, form chỉ mở inline khi cần, KHÔNG card lớn.
- **Quyết định:**
  1. `WalletSectionEditor` (giờ chỉ còn 1 nơi dùng: /wallet) tự render header row mỗi lĩnh vực qua map nội bộ `SECTION_META` (icon/label/unit theo kind — props island phải serializable nên không truyền từ .astro). Hàng: icon 16px + tên sm semibold + "n unit" muted + nút "Thêm mục" outline h-8 bên phải.
  2. **Bỏ empty-state card** ở ListEditor + SkillEditor; **Bỏ header/chip trạng thái/mô tả lặp** từng section khỏi index.astro (anchor chips đầu trang vẫn có chấm trạng thái). Section = anchor wrapper + island, phân cách `border-t hairline`.
  3. Item rows: py-5 → py-2, title + meta CÙNG dòng (baseline wrap), nút thao tác size-7 (up/down/sửa/xóa 2 bước giữ nguyên).
  4. Form thêm/sửa: inline ngay dưới header (add) hoặc tại chỗ row (edit) — lĩnh vực khác giữ thu gọn; giữ nguyên ItemForm + toàn bộ validate/save qua /api/wallet/items.
  5. BasicInfoEditor: đóng theo mặc định khi đã có dữ liệu — hàng summary "tên · headline · email/địa chỉ" + nút "Chỉnh sửa"; user chưa có → mở form như trước (onboarding logic giữ nguyên).
  6. Kỹ năng: rows → **chips wrap** (tên + level + nămKN); bấm chip mở dialog sửa (dialog nhỏ giữ gợi ý + thêm nhiều bằng dấu phẩy); × hover xóa 2 bước; **nút up/down đổi thứ tự chuyển vào dialog footer** (giữ nguyên endpoint move, không mất chức năng). Readiness strip thu thành 1 dòng text.
  7. Content tab bỏ cap `max-w-[1000px]` → **full-width** theo yêu cầu chủ project ("Cho full screen chưa") — cùng pattern ADR-101/113 (main Base vốn full-width, trang tự quyết cap).
- **Phương án đã loại:** giữ rows cho skill (17 mục vẫn cao); ẩn items sau toggle (giấu dữ liệu khỏi tổng quan); bỏ nút reorder skill (mất chức năng).
- **Hệ quả:** trang Hồ sơ ngắn rõ rệt (7 header rows thay 7 khối lớn; skill 17 mục chiếm ~2-3 dòng chips); mọi CRUD/validate/move/delete giữ nguyên 100%. Sync US-17.

## ADR-121 — 2026-10-29 — accepted — Tab Hồ sơ /wallet nâng cấp Clean Professional Dashboard + Accordion Sections — tinh chỉnh ADR-120 (list phẳng → accordion) và bỏ full-width ADR-120 mục 7

- **Bối cảnh:** sau compact list (ADR-120) + full-width theo yêu cầu tức thời, chủ project ra task redesign đầy đủ: hàng ngang vẫn "khó sử dụng" — muốn trang quản lý hồ sơ có cấu trúc: accordion/expandable groups (một nhóm mở tại một thời điểm), khu tổng quan tiến độ nhỏ đầu trang, cột phụ hợp lý, chiều rộng dễ đọc (lùi từ full-width), empty state NHỎ có hướng dẫn + nút thêm, sau save giữ nguyên nhóm đang mở.
- **Quyết định:**
  1. Island mới `WalletAccordion.tsx` (client:load): render header 7 nhóm (icon + tên + n unit + trạng thái check-emerald/circle-amber + chevron xoay) + nội dung nhóm đang mở; `openKind` ĐƠN (không bung đồng loạt); **trạng thái mở ghi vào URL hash `#slug`** — save theo cơ chế hiện có là `location.reload()` nên sau reload island mount đọc hash → nhóm vừa sửa vẫn mở + script cuộn tới; redirect shim `/wallet/[slug]#slug` và cột "Cần bổ sung" mở nhóm qua custom event `wallet:open-section` (link có `data-wallet-open`).
  2. `WalletSectionEditor` thêm prop `hideHeader` — trong accordion editor chỉ còn nội dung: items + form inline + **nút "+ Thêm mục" cả hàng cuối list** (mờ, màu primary) + empty state MỘT dòng "Chưa có mục nào trong nhóm này."; export `SECTION_META` cho accordion tái dùng; mọi CRUD/validate/toast/move/delete giữ nguyên.
  3. Bố cục 2 cột `lg:grid-cols-3` cap `max-w-[1200px]` (lùi full-width ADR-120.7): cột chính 2/3 = OnboardingBoard (khi chưa onboarded) + accordion; cột phụ 1/3 (mobile nằm TRÊN via order) = card "Tiến độ hồ sơ" (x/7 nhóm + progress bar + kỹ năng n/3 tối thiểu + ngày cập nhật — toàn bộ số thật từ D1, KHÔNG KPI card lớn) + card "Nhập dữ liệu" (WalletImportCv) + card dashed "Cần bổ sung" (link nhóm chưa có dữ liệu, ẩn khi đủ 7/7).
  4. Bỏ anchor chips row + hàng meta cũ (thông tin gộp vào cột phụ).
- **Phương án đã loại:** accordion multi-open (trái yêu cầu "chỉ mở nhóm đó"); đổi save sang client-state không reload (đụng cơ chế SSR-lại-đàng-hoàng hiện có); KPI cards lớn (đã bị chê ở ADR-119).
- **Hệ quả:** WalletSectionEditor giờ có 2 chế độ (độc lập có header / embedded hideHeader) nhưng chỉ còn /wallet dùng; hash giờ mang nghĩa "nhóm đang mở" trên tab Hồ sơ; US-17 sync.

## ADR-122 — 2026-10-31 — accepted — Board Tiến độ mobile (<md): pill chuyển cột + MỘT cột full-width + nút "Chuyển" dialog — thay kéo thả (touch không có HTML5 DnD)

- **Bối cảnh:** chủ project phàn nàn board kanban trên mobile "bị thu hẹp lại nên không kéo thả được". Hai gốc rễ: (1) HTML5 DnD (`dragstart`/`drop`) không tồn tại trên touch — mobile chưa bao giờ kéo được, chỉ còn menu "Chuyển sang" chôn trong dropdown "Việc cần làm" 2 cấp; (2) layout chỉ có MỘT dạng: 6 cột fixed `w-[280px]` trong scroll ngang — viewport 380–690px thấy ~1–2.3 cột méo mó, không có chế độ mobile thật.
- **Quyết định:** mobile-first theo pattern Trello mobile (thay vì polyfill drag trên touch — janky và mỏng):
  1. **< md: hàng pill chuyển cột** đầu board (scroll ngang `snap-proximity`, pill active tự căn giữa qua `scrollIntoView` trong `useEffect` — không đụng window lúc render theo gotcha island). Pill active = nền pastel accent của chính cột đó (tái dùng palette ADR-091, refactor `COLUMN_ACCENTS` từ class-string thành cặp `{bg, ink}` để dot màu dùng inline style — tránh dynamic class Tailwind); pill inactive trắng hairline + dot pastel; cuối hàng pill "+" thêm cột (form mở ngay dưới pill row).
  2. **Chỉ MỘT cột hiển thị full-width** (`w-full self-stretch`, các cột khác `hidden`; rail đổi trục: `flex-col overflow-y-auto md:flex-row md:overflow-x-auto`). Cột giữ nguyên renderer 1:1 với desktop — header pastel (đổi tên/xóa qua ⋮) + thẻ + empty state riêng mobile ("Chưa có thẻ nào — bấm Chuyển…"). Thẻ full-width, touch target thoải mái.
  3. **Nút "Chuyển" first-class** trên mỗi thẻ (chỉ mobile, `md:hidden`, cạnh "Việc cần làm"): mở dialog chọn cột đích — hàng lớn min-h-11 (dot pastel + tên + count) → PATCH như moveCard cũ (optimistic, index 0 như menu desktop) và **tự mở pill cột đích** để thấy thẻ rơi vào chỗ mới. Thêm cột xong cũng tự mở cột mới.
  4. **Desktop (≥ md) giữ 100%**: kanban ngang 280px + HTML5 DnD + kéo header sắp cột + ghost "Thêm cột" (form thêm cột tách thành element JSX dùng chung 2 vị trí — không phải component trong render, tránh remount mất focus). Copy header board.astro responsive theo breakpoint ("kéo thả" desktop / "chuyển thẻ" mobile).
- **Phương án đã loại:** pointer-events long-press drag tự viết (auto-scroll 2 trục + hit-test phức tạp, dễ janky trên iOS); dnd-kit (~20KB thêm cho 1 trang); accordion dọc mọi cột (mất focus 1 cột, phải cuộn tìm); giữ nguyên + chỉ nới cột (vẫn không kéo được trên touch).
- **Giới hạn chấp nhận:** sắp xếp THỨ TỰ cột bằng kéo header vẫn desktop-only (mobile đổi thứ tự cột chưa có UI); sắp xếp thẻ trong cột trên mobile cũng chưa (moveCard luôn index 0) — làm sau nếu user cần.
- **Hệ quả:** 1 island duy nhất render cả 2 layout bằng class responsive (không nhân đôi DOM thẻ); mobile không tràn ngang (pill row `overflow-x-auto` tự chứa, cột `w-full`); US-32 + FDD 3.6 sync.

## ADR-123 — 2026-10-31 — accepted — Hỗ trợ review mobile qua Cloudflare quick tunnel: Vite allowedHosts + hiểu X-Forwarded-Proto (DEV) + cookie session không Secure khi dev

- **Bối cảnh:** chủ project cần mở dev server `npm run dev` (localhost:4321) từ điện thoại thật để review UI. Dùng `cloudflared tunnel --url` (quick tunnel `*.trycloudflare.com`, ẩn danh, không cấu hình dashboard). 3 thứ trong app chặn request đi qua tunnel: (1) Vite (post-CVE) từ chối Host không phải localhost → 403 "This host is not allowed" ngay tại dev server; (2) `assertSameOrigin` (ADR-037) so Origin của trình duyệt (`https://…`) với URL app tự thấy (`http://…` — TLS kết thúc ở edge cloudflared, nối về origin bằng HTTP thường) → mọi POST 403 `origin_mismatch`; (3) `sessionCookieOptions` bật `secure` theo `ENVIRONMENT !== 'local'` mà dưới `npm run dev` platformProxy expose env staging → `ENVIRONMENT='staging'` → cookie luôn Secure — browser TỪ CHỐI lưu cookie Secure trên http thường NGOÀI localhost (localhost được đặc lệ tin cậy nên bug không lộ khi dev thường) → đăng nhập "thành công" nhưng mất phiên, vòng lặp 302 về /login.
- **Quyết định:**
  1. `astro.config.mjs`: `vite.server.allowedHosts: ['.trycloudflare.com', 'dev.khoa.engineer', 'localhost.khoa.engineer']` — chỉ mở đúng domain tunnel (quick tunnel + named tunnel chủ project tự tạo, subdomain đặt là `localhost`), dev-only.
  2. `src/lib/api.ts`: thêm `effectiveOrigin(request, url)` — khi `import.meta.env.DEV` + `url.protocol === 'http:'` + header `x-forwarded-proto: 'https'` (cloudflared gắn) thì so Origin với `https://{host}`; `assertSameOrigin` dùng helper này. DEV-only vì prod (Workers) nhận URL đúng scheme sẵn và header này client tự gắn được (không tin ở prod). 6 route vốn copy logic so Origin inline → đổi sang dùng `assertSameOrigin` chung (xóa bản lặp): `api/auth/email/[action].ts`, `api/auth/logout.ts`, `api/auth/password.ts`, `api/auth/email/verify.ts`, `api/admin/login.ts`, `api/admin/logout.ts` (2 route admin đồng thời dựng URL redirect từ `effectiveOrigin` để không rơi xuống http://).
  3. `src/lib/auth/session.ts`: `secure: !import.meta.env.DEV && (env.ENVIRONMENT ?? 'local') !== 'local'` — dev luôn http (localhost lẫn tunnel) nên không bao giờ Secure; build thật giữ quy tắc cũ. Cookie không Secure vẫn dùng tốt trên https.
  4. 4 route OAuth (`api/auth/login.ts`, `api/auth/callback.ts`, `api/auth/github/login.ts`, `api/auth/github/callback.ts`): `redirect_uri` xây từ `effectiveOrigin(request, url)` thay vì `url.origin` — sau tunnel origin thấy là http:// còn Google cấm redirect_uri http trên domain công khai (GitHub cũng yêu cầu khớp tuyệt đối); localhost trực tiếp giữ nguyên http://localhost:4321.
- **Phương án đã loại:** bật HTTPS cho Vite dev bằng self-signed cert (phá workflow http://localhost của các session song song); tin `x-forwarded-proto` ở prod (header giả mạo được); so Origin bỏ qua scheme vô điều kiện (yếu hóa CSRF).
- **Named tunnel (cùng ngày):** chủ project tự tạo tunnel `cv` qua dashboard Zero Trust (remotely-managed) + route public hostname `localhost.khoa.engineer` → `http://localhost:4321`; connector chạy bằng token lưu `~/.cloudflared/cv-tunnel.token` (lệnh `cloudflared tunnel run --token …`, domain cố định bất chấp restart). Lưu ý vận hành: token định dạng mới của Cloudflare là secret 72 ký tự (2 UUID nối) — token cũ 36 ký tự sẽ bị "Invalid tunnel secret"; copy bằng nút 📋 chứ bôi đen thủ công dễ hỏng ký tự giữa chừng.
- **Giới hạn chấp nhận:** qua tunnel chỉ đăng nhập được bằng email/password (OAuth Google/GitHub có redirect URI đăng ký cho localhost/staging — muốn OAuth qua `localhost.khoa.engineer` thì chủ thêm URI vào Google Console/GitHub app; passkey gắn rpID theo hostname); quick tunnel đổi URL mỗi lần chạy lại (đã thay bằng named tunnel); domain named tunnel đoán được nên coi như public — muốn khóa thêm dùng Cloudflare Access.
- **Hệ quả:** cả `http://` và `https://` của tunnel đều đăng nhập + thao tác đầy đủ (verify curl: login 200 + Set-Cookie không Secure + `/dashboard` 200 cả hai đường; 428 test xanh; tsc sạch); FDD không leaf mới (không đổi tính năng sản phẩm), US không ảnh hưởng.

## ADR-124 — 2026-10-31 — accepted — Fix passkey toàn tập: @simplewebauthn/server v14 encode kép challenge string → "Custom challenge verifier returned false" mọi lượt đăng ký/đăng nhập passkey

- **Bối cảnh:** chủ project báo thêm passkey fail 400 `[passkey-register] Custom challenge verifier returned false for registration response challenge "VW9T…"`. Giải mã challenge browser echo (58 ký tự) ra đúng format chuỗi DB đang lưu (43 ký tự) → browser nhận bản **base64url encode 2 lần**. Cội nguồn: `generateRegistrationOptions`/`generateAuthenticationOptions` của v14 nhận tham số `challenge` kiểu `string` sẽ **coi đó là văn bản UTF-8 rồi base64url thêm một lần** (source: `isoUint8Array.fromUTF8String(challenge)` → `isoBase64URL.fromBuffer`) — ADR-059 viết theo API cũ truyền chuỗi base64url sẵn, lên v14 bị encode kép: browser echo bản kép, `consumePasskeyChallenge` tra bản đơn trong `passkey_challenges` → miss → predicate false. Tức là passkey register/login/stepup **không hoạt động ở mọi môi trường** từ khi thư viện lên v14, không riêng tunnel.
- **Quyết định:**
  1. `src/lib/auth/passkey.ts`: thêm `passkeyChallengeInput(challenge)` — `fromBase64Url` sang `Uint8Array`; truyền bytes cho lib thì nó encode đúng MỘT lần, `options.challenge` trả về trùng từng ký tự chuỗi đã lưu DB. Áp dụng ở 3 route sinh options: `passkey/register/options.ts`, `passkey/auth/options.ts`, `mcp/tokens/passkey-options.ts`.
  2. `passkeyRp(url)` → `passkeyRp(request, url)`: origin đi qua `effectiveOrigin` (ADR-123) — sau reverse proxy tunnel app thấy `http://` mà browser thực hiện ceremony ở `https://`, `expectedOrigin` phải khớp browser; rpID là hostname nên không đổi. Cập nhật 6 call site (+`verifyStepUp` thêm tham số `request`, 2 caller tokens/index + oauth/authorize).
  3. Regression test `passkey.test.ts`: gọi lib thật với bytes từ `passkeyChallengeInput` → khẳng định `options.challenge === challenge` đã lưu (trước fix fail, sau fix pass) + case tunnel `x-forwarded-proto` nâng origin https.
- **Phương án đã loại:** lưu bản challenge kép vào DB (lệ thuộc hành vi encode của lib, đổi version lại vỡ); tự sinh options không qua lib (đi ngược thư viện).
- **Hệ quả:** verify bằng vòng thật: login demo → `register/options` → challenge 43 ký tự khớp 100% hàng `passkey_challenges` mới nhất (hàng cũ 43 ký tự của lần fail vẫn còn làm bằng chứng); 430/430 test xanh, tsc sạch. Gotcha ghi vào comment `passkeyChallengeInput` — sau này thêm flow WebAuthn mới (reset password bằng passkey…) phải dùng helper này, không truyền string.

## ADR-125 — 2026-10-28 — accepted — /security thay vỏ template cũ (ADR-063) bằng khuôn mockup /mcp; bỏ mục "Bảo mật" khỏi menu user

- **Bối cảnh:** chủ project hỏi vì sao /security (từ menu user) trông khác /settings → Bảo mật; sau khi được giải thích (một bên trang thật, một bên lối tắt; /security còn giao diện thế hệ cũ) liền yêu cầu: "bỏ cái button bảo mật ở menu này đi và xóa luôn cái UIUX như trên".
- **Quyết định:**
  1. SidebarUserMenu: xóa mục "Bảo mật" (đường vào /security giờ là qua Cài đặt → tab Bảo mật; deep-link ?tab= vẫn sống).
  2. /security: thay toàn bộ vỏ ADR-063 (dual-column nav trái + 3 ô stat + dải icon + checklist tick) bằng khuôn mockup ADR-112/113 — 1 card lớn full-width: header icon-badge + pill "n phương thức đăng nhập" + 3 tile lựa chọn Passkey/Mật khẩu/Phiên (SSR ?tab=, desc là số liệu thật) + divider + section header + nội dung.
  3. Giữ nguyên 100% phần đã làm ở ADR-115 (session song song): 3 panel dùng chung src/components/security/* cùng props (PasskeyPanel/PasswordPanel/SessionsPanel), toàn bộ queries D1 (passkeys, hasPassword, oauthProviders, sessions + hash cookie hiện tại).
- **Hệ quả:** /security đồng bộ ngôn ngữ thị giác với /mcp; mất stat/checklist trang trí (số liệu thật vẫn ở pill + tile desc); FDD 6.x + US sync.

## ADR-126 — 2026-10-31 — accepted — Nav modal Cài đặt dễ nhận biết hơn: mobile = tab-bar ngang sticky (bg-card/95 + blur), desktop giữ sidebar; mọi item có ô icon size-7

- **Bối cảnh:** chủ project phản hồi nav "Danh mục cài đặt" trong modal Cài đặt (ADR-115/117) khó nhận thấy, hỏi nên sidebar hay navbar.
- **Quyết định:** cả hai theo ngữ cảnh — desktop GIỮ sidebar cột (chuẩn GitHub/Linear settings, đã đúng); mobile đổi dải chip bệt thành TAB-BAR NGANG STICKY (`sticky top-0` + `bg-card/95 backdrop-blur-md`, tĩnh lại `md:static`) để mục đang chọn luôn nhìn thấy khi cuộn nội dung; aside mobile đổi nền `bg-card` (đDesktop giữ `md:bg-muted/30`). Mọi item có ô icon `size-7 rounded-md` (active: nền primary-foreground/15, idle: bg-muted) — quét nhanh bằng icon thay vì chỉ text.
- **Hệ quả:** không đổi logic section/panel (ADR-115 giữ nguyên); FDD 6.9 sync. Lưu ý verify: dev server chạy lâu không nhận module mới (phải restart npm run dev) — bản build có đủ class mới.

## ADR-127 — 2026-10-31 — accepted — Settings mobile-first: bỏ modal + nav chip trên mobile — /settings thành danh sách dọc 4 mục + trang con có back; /security và /mcp có back mobile; desktop giữ nguyên

- **Bối cảnh:** task redesign mobile Settings: modal 4 mục chia 2 hàng gây chật, Passkey/con-settings thiếu luồng mobile; yêu cầu mobile-first clean SaaS, touch ≥44px, không modal trung tâm.
- **Quyết định:**
  1. Mobile (<lg): menu user "Cài đặt" (SidebarUserMenu mobile) chuyển từ mở modal sang **route /settings** — landing là DANH SÁCH DỌC đúng 4 mục (Tài khoản / Bảo mật / Giao diện / Kết nối AI): icon ô size-10 nền muted + tên + mô tả thật + chevron, row min-h-14 (56px), hairline divider, flush không card (HC#12).
  2. Trang con nội bộ ?tab=account|appearance: header back (nút ← + tiêu đề mục) về /settings; browser back hoạt động tự nhiên (SSR navigation thêm history). Bảo mật → /security, Kết nối AI → /mcp (route riêng sẵn có, toàn màn hình, Passkey là panel inline không popup — ADR-115/117/125).
  3. /security + /mcp: thêm link back mobile (lg:hidden) về /settings — khép vòng điều hướng; deep-link/refresh /security không đổi.
  4. Desktop (lg+): GIỮ NGUYÊN nav trái + panel (và modal SettingsDialog từ menu user desktop — ADR-115/117/126 không đổi); nav chip mobile bị loại bỏ (chỉ là cột desktop).
- **Phương án đã loại:** modal full-screen tiếp (ADR-117) — vẫn là portal không phải route, back browser không tự nhiên; viết trang con riêng cho Bảo mật (trùng /security).
- **Hệ quả:** mobile không còn modal/popup Settings; Passkey mobile = full page; verify 474px: list 4 mục + back + /security back; desktop smoke SETTINGS header + panel như cũ; FDD 6.9 + US-29 sync.

## ADR-128 — 2026-10-31 — accepted — Chuẩn hóa shell các trang con Settings mobile: component dùng chung SettingsSubpageShell (back + tiêu đề + pill + subtitle ngoài card); mobile bỏ card-trắng-toàn-trang của /security & /mcp

- **Bối cảnh:** sau ADR-125/127, 4 trang con Settings mobile có 3 kiểu header: ?tab= có back+title ngoài card, /security + /mcp có back đứng một mình còn tiêu đề nằm trong card trắng lớn — chủ project yêu cầu chuẩn hóa bằng component chung, cấm nhân bản markup.
- **Quyết định:**
  1. Component `src/components/settings/SettingsSubpageShell.astro` (mobile-only lg:hidden): hàng [boxed back → /settings 36px] + [tiêu đề 18px] + [pill tùy chọn dữ liệu thật], subtitle 13px dưới, mb-4 nhất quán. Dùng chung cả 4 trang: Tài khoản/Giao diện (?tab= /settings), Bảo mật (/security, pill "n phương thức"), Kết nối AI (/mcp, pill "n đang hoạt động").
  2. /security + /mcp mobile: BỎ card trắng toàn trang (nền trong suốt theo nền trang, flush — "chỉ dùng card để nhóm nội dung"); header icon-badge trong card chuyển desktop-only (hidden lg:flex); các nhóm nội dung bên trong (tile, provider cards, bảng token, panel) giữ nguyên.
  3. Desktop: không đổi gì (shell ẩn hoàn toàn; card lớn + header icon-badge vẫn md+ như ADR-112/125).
- **Hệ quả:** 4 trang cùng vị trí/cấu trúc/khoảng cách header (đã verify 375/390/430px: back + đúng h1 + không overflow; desktop 1280: shell display:none); xóa markup back nhân bản ở từng trang; FDD 6.9 + US-29 sync.

## ADR-129 — 2026-10-31 — accepted — Audit mobile/desktop G3: AccountPanel dùng chung (trang /settings SSR + modal SettingsDialog) và tab bar mobile DERIVE từ NAV_SECTIONS — một nguồn định nghĩa nav

- **Bối cảnh:** xử lý tiếp báo cáo audit (F-02 account markup nhân đôi, F-03 hai mảng nav riêng dễ lệch khi thêm route).
- **Quyết định:**
  1. `AccountPanel.tsx` (React) dùng chung: /settings render SSR không hydrate; SettingsDialog truyền `onNavigate=handleClose` để đóng modal khi bấm link — xóa 2 bản markup avatar + rows.
  2. Base.astro: MOBILE_NAV_ITEMS giờ DERIVE từ NAV_SECTIONS theo MOBILE_NAV_HREFS; label tab bar khác label sidebar giữ qua field `mobileLabel` ('/dashboard' → "Ứng tuyển", ADR-080) — thêm route chỉ sửa 1 chỗ.
- **Hệ quả:** hành vi/deep-link không đổi (verify 'Ứng tuyển' vẫn render, build + 430 test xanh); audit G4 sweep 9 route × 375/768/1280 = 27/27 không tràn ngang, không thiếu tiêu đề.

## ADR-130 — 2026-10-31 — accepted — Redesign /security minimal security-settings: 1 header mọi viewport, segmented tabs thay 3 tile card, panels ẩn header riêng (showHeader), phụ chú Passkey gom vào details thu gọn

- **Bối cảnh:** chủ project thấy trang Bảo mật dài, lặp thành phần (header shell + header card + header từng panel), 3 tile card to chỉ để chuyển tab, empty state Passkey cao — yêu cầu minimal SaaS, mobile-first, đồng bộ desktop.
- **Quyết định:**
  1. Bỏ card lớn + header icon-badge + 3 tile + section header của ADR-125: trang = 1 header duy nhất MỌI viewport (SettingsSubpageShell nâng cấp prop `everyViewport` — bỏ lg:hidden; back + "Bảo mật" + mô tả + pill "n phương thức"), nội dung flush nền trang, desktop max-w-3xl.
  2. 3 khu vực chuyển bằng SEGMENTED TABS (grid-cols-3 trong khung bg-muted, active nền card + shadow, label Passkey/Mật khẩu/Phiên đăng nhập — không nowrap nên 320px xuống dòng thay vì cắt chữ); SSR ?tab= + deep-link giữ nguyên; dòng note mảnh dưới tabs thay header panel (đếm khóa/loại mật khẩu/số phiên — dữ liệu thật).
  3. Panels ADR-115 thêm prop `showHeader` (mặc định true): /security truyền false để không lặp tiêu đề — modal Cài đặt không đổi. PasskeyPanel: aside "Thiết bị hỗ trợ + FIDO2" gom vào <details> thu gọn thay 2 cột; PasskeyManager empty state gọn (py-10→py-6, icon size-12→size-9).
- **Hệ quả:** giảm ~50% chiều dọc đầu trang; verify 320/375/390/430/768/1024/1280: 1 h1 duy nhất + visible, 0 h2 lặp, tab đủ 3 label không cắt (320 wrap), không tràn ngang; deep-link ?tab=password|sessions sống; API/WebAuthn/session không đổi; FDD 6.8 + US-27 sync.

## ADR-131 — 2026-10-31 — accepted — Thẻ kanban board: bỏ link tiêu đề sang trang chi tiết việc làm /jobs/[id] (renumber từ 126 — session song song đã lấy 126–130)

- **Bối cảnh:** chủ project yêu cầu thẻ trên /dashboard/board không click sang trang JD nữa — "JD sẽ xem trong phần dashboard" (khu đối chiếu /dashboard), còn click thẻ phải dẫn đến nơi xem lộ trình. Trước đây tiêu đề thẻ là link `/jobs/[id]` (trang JD + khối Độ phù hợp/roadmap CHỈ render khi có match — không match thì chỉ thấy JD, gây hiểu lầm "không có lộ trình").
- **Quyết định:** tiêu đề thẻ đổi từ `<a href="/jobs/[id]>` sang `<span>` thuần — click tiêu đề nay theo click thân thẻ (ADR-096) vào trang **Lộ trình ứng tuyển** `/dashboard/board/[id]`. Đường vào trang JD vẫn còn từ danh sách đối chiếu `/dashboard` (và "Xem tin gốc" trên thẻ vẫn mở tin gốc bên ngoài).
- **Hệ quả:** không route/query nào đổi; US-32 (board) mô tả hành vi thẻ cập nhật ngầm theo ADR-096.

## ADR-132 — 2026-10-31 — accepted — Menu user đáy sidebar fit kích thước sidebar và chuẩn hóa UI/UX SaaS (header định danh, boxed icon, shortcut ⌘,)

- **Bối cảnh:** Chủ project gửi ảnh menu user đáy sidebar (`SidebarUserMenu.tsx`) và yêu cầu: "Cho cái menu này fit với size của sidebar đi và design lại UIUX sao cho giống với SaaS". Trước đó, menu mở ra với độ rộng `w-64` (256px) tràn mép sidebar 240px, thẻ user bị bọc 2 lớp viền lồng nhau, menu thiếu header tài khoản khi expanded, chỉ có 3 mục text trần thiếu phong thái SaaS.
- **Quyết định:**
  1. **Fit kích thước sidebar:** Bỏ bọc viền/padding lồng nhau ở `.sidebar-user-card` trong `Base.astro` và `MobileNav.tsx`; button trigger tự làm card full-width `min-h-12 w-full rounded-xl border border-sidebar-border bg-sidebar p-2` có `ChevronsUpDownIcon` chuẩn SaaS và dot xanh online. Menu popup sử dụng `w-[var(--radix-dropdown-menu-trigger-width,224px)] min-w-[220px]` (khi collapsed rail 64px giữ `w-64`), căn `align="start"` trên trigger — khớp khít chính xác độ rộng 224px của footer sidebar, hai mép trái/phải thẳng hàng tuyệt đối.
  2. **UI/UX chuẩn SaaS:** Thêm Header định danh tài khoản ở đầu menu (avatar + chấm xanh trực tuyến + tên in đậm + email + badge `#RF-xxxx`/`FREE`), các mục menu (Cài đặt, Kết nối MCP, Đăng xuất) có ô icon `size-7 rounded-md bg-muted/60` (đồng bộ visual language ADR-126), shortcut hint `⌘,` / `Ctrl+,` (và phím tắt hoạt động thật trên desktop), badge `AI`, phân cách hairline mờ và hiệu ứng glassmorphism popover (`backdrop-blur-md shadow-xl`).
  3. **Tương thích mobile & collapsed:** Drawer mobile tự fit chiều rộng trigger của drawer; collapsed rail 64px avatar căn giữa hoàn hảo và popover mở sang phải `side="right"`. ADR-127 (mobile mở route `/settings`, desktop mở modal) giữ nguyên 100%.
- **Hệ quả:** Thẻ và menu user đáy sidebar đồng bộ ngôn ngữ SaaS cao cấp; không còn tình trạng menu tràn ra ngoài thanh sidebar; `npm run build` vượt qua gọn gàng.


## ADR-133 — 2026-10-31 — accepted — Board mobile đồng bộ kanban ngang như desktop — supersedes ADR-122 phần layout (bỏ hàng pill + chế độ MỘT cột)

- **Bối cảnh:** chủ project xem board trên điện thoại thật (qua tunnel localhost.khoa.engineer) và chê chế độ mobile của ADR-122 ("đồng bộ cái kanban đi, như vậy khó nhìn quá"): hàng pill chuyển cột + mỗi lần chỉ MỘT cột full-width làm mất hình dáng kanban, phải bấm pill mới thấy cột khác.
- **Quyết định:** bỏ hẳn chế độ mobile riêng của board — MỌI viewport dùng CHUNG layout desktop: rail `flex-row overflow-x-auto`, cột cố định `w-[280px] shrink-0 self-start`, ghost "Thêm cột" cuối hàng hiển thị mọi viewport (bỏ form mobile riêng). Xóa state activeColumnId/pillRefs + effect auto-center pill + logic "tự mở cột đích sau Chuyển/thêm cột". Nút "Chuyển" trên thẻ (md:hidden) GIỮ NGUYÊN — vẫn là cách duy nhất di chuyển thẻ trên touch (HTML5 DnD không có dragstart).
- **Đọn header trang (cùng ngày, theo yêu cầu "làm gọn/xóa phần không cần thiết — user chủ yếu làm trên kanban"):** header từ 3 khối 5 dòng văn bản phụ (eyebrow "ỨNG TUYỂN" + dot status "Cột tùy chỉnh…" + chú thích "Chuyển thẻ bằng nút…") về MỘT hàng: icon chip size-9 + h1 (17px mobile / 22px sm+) + pill "{n} vị trí"; padding container mobile p-4→p-3, gap-4→gap-3. Trước đây mobile board bị đẩy khỏi màn hình đầu; sau: thẻ đầu xuất hiện ở y≈208/844.
- **Zoom toàn cảnh + In riêng board (cùng ngày, yêu cầu "section này zoom out và in để nhìn được — chỉ áp dụng mobile"):** hàng điều khiển MD-HIDDEN (− % +) + nút "Toàn cảnh" (fit-to-width: `rail.scrollWidth/zoom` quy về 100% rồi chia `clientWidth`, clamp 12–100%) + nút "In" (`window.print()`) + **pinch 2 ngón ngay trên board** (touchstart/touchmove native `{passive:false}` trên rail — React root gắn passive nên không preventDefault được; chặn mặc định lúc pinch để không cuộn trang song song); zoom dùng CSS `zoom` (WebKit/Chrome/Firefox 126+, co layout thật nên scroll tự co) trên wrapper riêng trong rail, mức lưu localStorage `board-zoom` (đọc trong effect — không đọc trong useState initializer, gotcha ADR-121). Print CSS scoped trang board: `@media print` ẩn shell (visibility), .board-page absolute trắng full, cột flex-wrap, reset zoom=1, `@page A4 landscape` — mobile "In" thành lưu PDF ngang nhìn trọn board. Pinch-zoom toàn app vẫn khóa (ADR zoom-disabled) — chỉ board có zoom chủ đích. GOTCHA: Chromium `element.scrollWidth` của node bị zoom trả giá trị CHƯA scale — phải đo ở scroll-container (rail) mới đúng.
- **Phóng to thẻ full-screen mobile (cùng ngày, yêu cầu riêng):** chạm thân thẻ ở <md mở overlay ĐẦY MÀN HÌNH (pattern SettingsDialog ADR-117: inset-0 + h-dvh + translate-0) hiển thị thẻ phóng to — tiêu đề, điểm, công ty, badge ĐẬU/RỚT hoặc progress lộ trình, ghi chú + 3 hành động (Xem lộ trình đầy đủ → /dashboard/board/[id] giữ đường ADR-096; Chuyển cột → dialog Chuyển; Xem tin gốc). Desktop (≥md) giữ hành vi cũ: click thẻ điều hướng thẳng trang Lộ trình.
- **Touch iOS tinh chỉnh (cùng ngày, sau khi chủ project thử trên iPhone):** (1) XÓA hàng nút zoom (− % + / Toàn cảnh / In) — pinch 2 ngón là đủ, không cần nút; (2) **chặn tap sau swipe**: touchmove >10px trên thẻ đặt cờ chặn click — trước đây mọi lần cuộn board bằng ngón trên thẻ lại mở overlay phóng to, cảm giác "khó di chuyển job"; (3) rail thêm `touch-pan-x touch-pan-y`; tap nhanh vẫn mở overlay phóng to, desktop không đổi.
- **KÉO THẢ touch thay dialog chọn (cùng ngày, chủ project yêu cầu "dạng kéo thả chứ không phải dạng chọn"):** nhấn giữ ~400ms trên thẻ → thẻ "nhấc" lên (ghost = clone article fixed theo ngón + scale/shadow, thẻ gốc mờ 0.3, rung nếu hỗ trợ) → kéo: ghost theo ngón, `elementFromPoint` dò cột đích (section thêm `data-column-id`) + ring xanh tái dùng state HTML5 DnD (`setDrag`/`setDragOverColumnId`), **tự cuộn rail ±12px khi ngón cách mép 64px** → thả: `moveCard` (PATCH optimistic như mọi flow). Thả ngoài cột/ cancel = hoàn nguyên. Thẻ `select-none` + `-webkit-touch-callout:none` chống loupe khi giữ; `moveCardRef` cập nhật mỗi render vì listener sống suốt vòng đời (deps [applications]); touchmove non-passive để preventDefault lúc kéo. Dialog "Chuyển" giữ cho nút trên thẻ (phụ). GOTCHA test: `elementFromPoint` trả null với điểm ngoài viewport — synthetic test phải lấy điểm trong cột VÀ trong màn (ngón thật luôn thỏa).
- **Mobile FULL-BLEED (cùng ngày, chủ project chê "dưới còn khoảng trống + margin 2 bên"):** trang board <md: main bỏ `px-4` (board chạm 2 mép screen), **ẩn cả .app-footer (~106px) LẪN tab bar đáy .app-mobile-nav (chủ project "Bỏ")** — board tràn tới đáy screen (chỉ chừa safe-area iPhone), board-page bỏ viền/bo góc (max-md:rounded-none border-0) + p-2. Page-scoped qua `main#main-content:has(> .board-page)` + `body:has(...)` — mọi trang khác giữ nguyên; desktop giữ nguyên panel viền bo góc.
- **Xóa menu ⋮ "Việc cần làm" trên thẻ (cùng ngày, chủ project "xóa"):** bỏ DropdownMenu (Tạo CV riêng / Thêm hạn / Ghi chú / Bỏ khỏi bảng / Chuyển sang…) khỏi footer thẻ — các thao tác vẫn reachable: Tạo CV + hạn + ghi chú ở trang Lộ trình đầy đủ /dashboard/board/[id]; "Bỏ khỏi bảng" chuyển vào overlay phóng to thẻ (nút ghost đỏ); chuyển cột = kéo thả touch hoặc nút Chuyển (mobile). Menu ⋮ header cột (đổi tên/xóa cột) giữ nguyên.
- **Phương án đã loại:** long-press mở dialog chọn cột (chủ project bác — muốn kéo thả thật); pointer-events polyfill dnd-kit (~20KB, đụng layout zoom); giữ pill làm quick-jump song song kanban ngang.
- **Hệ quả:** mobile thấy kanban ngang cuộn ngang như desktop (thấy trọn ~1 cột + lề cột kế bên, vuốt sang); mọi CRUD/DnD desktop/optimistic update giữ nguyên; FDD 3.6 + US-32/33 sync.

## ADR-134 — 2026-10-31 — accepted — Career Intelligence theo modular monolith (không microservices, không queue) — bộ ADR 134→148 duyệt triển khai toàn bộ theo roadmap `docs/architecture/career-intelligence/` (rev 2)

**Bối cảnh:** Master task "Career Intelligence & Compensation Engine" (đã duyệt 2026-10-31): 6 module mới trên Workers + D1 hiện có. Toàn bộ thiết kế, ERD, methodology, roadmap, 26 câu hỏi nghiệm thu nằm trong `docs/architecture/career-intelligence/` (14 file) — đây là bản ghi tóm quyết định để decisions.md dẫn chiếu.

**Quyết định (134→148, mỗi ADR chi tiết trong file 12-adrs-proposed.md):**
- **134** Modular monolith: bounded contexts là module `src/lib/careers|evidence|assessment|market|compensation`; domain events = gọi hàm cùng request; việc trễ qua staleness flag + cron; KHÔNG Cloudflare Queues.
- **135** Taxonomy MỘT bảng `occupations` tự tham chiếu (`parent_id` + `kind`); seed duy nhất Software Engineering + mapping ESCO (verify license trước seed); nghề sau = import admin, không code.
- **136** Skill Catalog bảng `skills` hai chiều (job ↔ wallet), khởi nguồn từ từ điển ADR-051.
- **137** Evidence: tái dùng documents (ADR-056) + `evidence_links`/`verification_records`; 6 tier; AI extraction mãi ≠ verified; user API không gán tier > document_extracted.
- **138** Career Level = gates + 7 dimension có phiên bản; SỐ NĂM KHÔNG nằm trong công thức level (chỉ confidence); rubric khởi điểm 1 nghề (SWE), dogfood chủ dự án, nghề chưa có rubric → insufficient_data.
- **139** Assessment runs idempotent theo wallet_fingerprint; invalidate chọn lọc theo nhóm dữ liệu ví (Flow D).
- **140/141** Market 3 tầng sources→observations→snapshots; provenance + min-sample gate versioned; thiếu → 200 `insufficient_market_data`, KHÔNG sinh range giả.
- **142/143** Compensation: 1 bảng scenarios (kind employee|freelance), 2 calculator riêng; recommendation immutable theo calculator_version; freelance 3 lớp cost/market/value có nhãn, value cần evidence từng nhân tố.
- **144** Phân quyền 4 lớp (public catalog / user / ops token / cvm_admin); DTO tách nội bộ — rules/weights/trace KHÔNG ra user; CI grep guard.
- **145** Fairness by design: không attribut nhạy cảm, không phạt gap nghề, không dùng thu nhập quá khứ; fairness tests bắt buộc CI từ Phase 2.
- **146** Không /v2 URL — ổn định qua DTO + calculator_version + rule version.
- **147** Rollout bằng feature flags tái dùng ADR-053 (`careerIntelEnabled`, `marketEnabled`, `compensationEnabled` — mặc định OFF) + **kill-switch metric mỗi phase** (11-roadmap): dưới ngưỡng thì không build phase sau.
- **148** Phase 1.5 level-aware matching thin slice: occupation context + skill levels vào match prompt cùng 1 call LLM → `matches.details_json` (level_compat + skill_level_gaps) TRƯỚC assessment engine.

**Phương án đã loại:** microservices/queue sớm; 4 bảng taxonomy tách; regression theo năm kinh nghiệm; range giả khi thiếu benchmark.

**Hệ quả:** migrations 0013+ append-only, bảng hiện có chỉ ADD COLUMN — rollback = flag OFF + `wrangler rollback` deploy; thứ tự triển khai: Phase −1 (dọn WIP + production deploy) → 1 → 1.5 → 2 → … theo 11-roadmap; mọi phase build+tsc+vitest xanh mới commit.

## ADR-150 — 2026-10-31 — accepted — MCP worker: protected-resource metadata trả về CẢ path-suffixed well-known (spec MCP Authorization 2025-06-18) — fix ChatGPT connector reject "app settings were rejected"

**Bối cảnh:** user tạo connector ChatGPT (developer mode) tới `https://mcp.khoa.engineer/mcp` bị reject ngay lúc Save: "Some app settings were rejected. Check the server URL or tunnel ID, icon, and authentication settings". Claude.ai + Grok đã kết nối OK qua cùng flow (ADR-089). Probe bằng tay: `POST /mcp` không token → 401 + `WWW-Authenticate: Bearer resource_metadata` đúng chuẩn; root `GET /.well-known/oauth-protected-resource` → 200 JSON đúng; NHƯNG `GET /.well-known/oauth-protected-resource/mcp` (path-suffixed variant) → **405 text/plain** (rơi vào nhánh `method !== POST` của route /mcp). Spec MCP Authorization bản 2025-06-18 (client SDK mới, OpenAI dùng) yêu cầu client discovery metadata tại well-known **kèm path của resource** — client cũ (Claude/Grok) chỉ query root variant nên chưa từng vướng.

**Quyết định:** route discovery trong `handleMcpRequest` match GET cả `/.well-known/oauth-protected-resource` lẫn `/.well-known/oauth-protected-resource/mcp*` (chỉ suffix bắt đầu bằng `mcp` — không mở prefix tự do, suffix khác vẫn 405 như trước). Body JSON trả về GIỮ NGUYÊN `resource: url.origin` + `authorization_servers: [MCP_APP_URL]` cho cả hai variant — không đổi resource identity để không phá flow Claude/Grok đang sống (worker không verify audience nên origin-based an toàn).

**Hệ quả:** cần deploy lại worker MCP staging (`wrangler deploy --config wrangler.mcp.jsonc --env staging`); regression test trong `server.test.ts` phủ cả 2 variant + suffix lạ vẫn 405. Nếu ChatGPT vẫn reject sau fix này → nguyên nhân còn lại ở FORM phía OpenAI (icon phải upload PNG vuông ≥512px, Authentication phải chọn chế độ OAuth/sign-in vì server LUÔN yêu cầu token — không hỗ trợ anonymous).

## ADR-151 — 2026-10-31 — accepted — LLM usage telemetry + quota + ngân sách + định hướng AI Gateway (audit LLM P0a/P0b)

- **Bối cảnh:** audit LLM (cùng ngày) phát hiện: `chatJson` bỏ qua `usage`/`model` trong response provider (không tính được token/chi phí), `/api/match` không rate limit theo user, tailor không reuse kết quả, không có quota/ngân sách. Định hướng được chủ project duyệt: nối **AI Gateway OpenAI-compatible** qua slot `BULK_LLM_*`/`PREMIUM_LLM_*` sẵn có (không viết lại tầng LLM), telemetry + quota giữ hoàn toàn phía VIECNHANHAI.
- **Đã triển khai (commit b520e07 + 0b3c430 + fix nghiệm thu):**
  1. Bảng `llm_usage` (migration 0017): mỗi ATTEMPT provider 1 dòng (kể cả fail — tiền thật) — user_id, task (match/extract/roadmap/plan/tailor), provider, model THỰC TẾ từ response (Gateway fallback đổi model), tokens_in/out, estimated (1 = ước lượng chars/3.5 khi Gateway thiếu usage), status 4 loại (ok/http_error/schema_error/fabrication/timeout/no_content), duration_ms. KHÔNG lưu prompt/output/API key. Ghi bằng `db.batch` (usage.ts).
  2. `chatJson` (client.ts): đọc usage/model, trả `attempts[]` cho caller ghi (client giữ side-effect-free); gửi `user` (chỉ user id) + `task` trong body chuẩn OpenAI; định tuyến model per-task qua env `LLM_MODEL_<TASK>` override; cooldown 5 phút cho lỗi chất lượng (schema/fabrication — lỗi của model, không phải hạ tầng); **cut-off sau 2 lỗi chất lượng liên tiếp** trong cùng request (prompt hỏng thì model nào cũng rác — không đốt nốt chuỗi provider).
  3. 5 task module xuyên usage ra caller; 7 điểm gọi (web + MCP) ghi llm_usage sau batch.
  4. Quota (quota.ts + routes): match 3/15 phút bucket chung web+MCP (`llm-match` — khóa luôn lỗ hổng gọi API trực tiếp), roadmap 5/15p, tailor 5/tháng + **reuse 24h theo `tailored_cvs.input_hash`**; ngân sách `LLM_MONTHLY_BUDGET_USD` (mặc định 50) — SUM(tokens × bảng giá theo model thực tế, cache isolate 5p), chặn call mới ở 100%, cảnh báo 70/90; mọi mức override bằng env vars (wrangler.jsonc staging/production).
  5. Fix nghiệm thu (bug tìm thấy bằng smoke thật): matchOneJob nhánh THÀNH CÔNG từng vứt attempts → llm_usage không bao giờ có dòng 'ok' (tái hiện: match updated=1 nhưng COUNT ok=0) — đã sửa + regression test.
- **Nghiệm thu đã chạy:** match thật qua dev (10 job, provider bulk-custom/gpt-load): 24 dòng fail (http_error/fabrication) có đủ token thật + model thực tế (`gpt-5.6-luna` ≠ alias — bằng chứng Gateway fallback được ghi đúng); tsc sạch; 468/468 test xanh (4 test mới: usage-thành-công, cut-off, không-cut-off-khi-1-lỗi, match-fail-trả-attempts).
- **Phương án đã loại:** quota phía Gateway (mất quyền kiểm soát user-level); bảng quota riêng (tháng = đếm llm_usage đủ dùng); retry cùng provider (nhân chi phí); lưu prompt vào telemetry (rò rỉ CV).
- **Còn hở (P1+/chờ chủ project):** số quota chính thức mặc định (3/5/5 hiện là default an toàn, chờ duyệt); admin console usage (P2); BYOK (P3 — mở rộng `resolveProviders(env, userKeys?)` đã thiết kế sẵn chữ ký); **production chưa có key LLM nào** — mọi tính năng AI ở prod chết tới khi cấp key Gateway.

## ADR-152 — 2026-10-31 — accepted — Landing page "/" redesign Colorful AI SaaS: gradient brand + blobs pastel + scanner composition — giữ mọi chức năng, KHÔNG đụng tokens app (renumber từ 151 — session song song đã lấy 151 cho LLM telemetry)

**Bối cảnh:** chủ project yêu cầu redesign toàn bộ landing (spec task 2026-10-31): giao diện cũ "quá nhạt, đơn điệu, thiếu cá tính thị giác" — trắng + indigo phẳng, 4 card giống nhau, khung trắng lặp trong quy trình. Hướng: Colorful SaaS / Modern AI Product Landing — nhiều màu CÓ CHỦ ĐÍCH, chiều sâu, ấn tượng ngay khi vào, vẫn chuyên nghiệp.

**Quyết định:**
- **Hệ màu landing** theo vai trò ngữ nghĩa, toàn bộ bằng palette Tailwind chuẩn (không token mới, không đụng design system app ADR-116): indigo/violet #4f46e5→#7c3aed = brand + CTA; blue #2563eb = chiều sâu công nghệ; cyan #06b6d4 = AI/dữ liệu; pink #ec4899 = điểm nhấn nhỏ (blob CTA); emerald #10b981 = khớp/thành công; amber #d97706 = kỹ năng thiếu/cần bù. Nền section xen kẽ trắng ↔ lavender (indigo-50/60) ↔ light-blue (cyan-50/50) qua gradient dọc rất nhẹ; dark mode dùng dark: variants trên nền navy sẵn.
- **Hero:** 2 cột 7/5 giữ (ADR-060); 3 radial blobs pastel (indigo/cyan/violet, blur-3xl, opacity thấp, pointer-events-none) — KHÔNG nền lưới, không cyberpunk; nhấn headline "đặt đúng chỗ." bằng gradient text indigo→violet→cyan (dark: bản sáng pastel); CTA chính gradient indigo→violet + shadow màu + hiệu ứng chạy gradient bg-position (bg-[length:200%] hover:bg-right); status dot emerald có ping.
- **Scanner composition (bên phải):** card trắng shadow-2xl + header bar gradient indigo→violet→cyan (chữ "Live" + dot pulse); **vòng Fit Score SVG 84px stroke linearGradient 3 màu** (indigo→cyan→emerald), số 94 giữa, vòng chạy animation stroke-dashoffset 1.4s (var --lp-ring-offset truyền từ frontmatter); 10 ô match gradient emerald + shimmer quét trắng 2.8s; hàng kỹ năng chip ✓ emerald / ! amber; **2 badge nổi (floaty ±7px, lệch pha 3.2s)** quanh card (md+: ẩn mobile hẹp) — toàn khối aria-hidden + stamp "Dữ liệu demo" (không đánh lừa là task đang chạy thật).
- **4 trụ cột:** mỗi card 1 màu nhận diện cố định — 7 nhóm thông tin=cyan, Điểm đối chiếu=indigo, Lộ trình bù=amber, CV A4=emerald: icon chip size-10 nền màu + gradient nền card rất nhẹ (to-{màu}-50/80) + hover -translate-y-1 + border/shadow màu accent (chuỗi class precompute ở frontmatter qua ACCENTS map — HC#13).
- **Quy trình 3 bước:** timeline dọc — line gradient indigo→cyan→emerald (opacity .55) xuyên suốt nối 3 circle icon gradient riêng (indigo→violet / cyan→blue / emerald→teal, ring-4 nền); cột intro sticky trái + card nguồn giữ nguyên; 2 khối con "Đủ điều kiện"/"Khoảng cách cần bù" đổi sang tint màu thật (emerald-50/amber-50 + border tương ứng).
- **CTA cuối:** panel rounded-3xl gradient indigo→violet→cyan (br) + 3 blobs sáng trắng/cyan/pink + shadow-indigo lớn; nút CTA trắng chữ indigo (đảo màu).
- **Animation:** reveal-on-scroll tự viết (IntersectionObserver, threshold .12, unobserve sau khi hiện, translateY 16px + opacity .55s) — fallback no-JS/reduced-motion tự thêm is-in; mọi keyframes (ring/shimmer/floaty) đều có @media prefers-reduced-motion: none. KHÔNG thư viện mới.
- **Giữ nguyên 100%:** logic frontmatter (redirect /overview khi đã login, nhánh ?auth_error=), mọi route/CTA (/login, #quy-trinh), toàn bộ copy tiếng Việt (không phóng đại), footer, LogoMark, folio-stamp.

**Rev 2 (cùng ngày, theo mockup user gửi — "giống UIUX như này"):** bản rev 1 bị nhận xét "chỉ là đổi background". Làm lại hero theo composition mockup SaaS chuẩn: nền TRẮNG SẠCH (bỏ toàn bộ blob trang), chữ headline ĐEN không gradient (dòng 2 extrabold), nút CTA ĐEN đặc bo tròn (bg-foreground) + nút phụ viền — MÀU SẮC nằm HẾT trong các lớp card/widget thay vì nhuộm nền; pill badge trắng viền + icon tròn indigo; hàng logotype xám 4 nguồn thay status row. Cột phải (7/12) = composition đa lớp: vòng gradient pastel violet→teal LỚN duy nhất phía sau (.lp-halo radial blur, clip trong section overflow-hidden) + card dashboard mock (sidebar mini 4 icon, topbar 3 chấm đỏ/vàng/xanh, chart 3 cột teal/indigo/xám + 3 hàng việc avatar chữ + điểm pill màu) + card Match Score vòng SVG 94% gradient teal→violet nổi trên-phải (floaty) + card "Chúc mừng!" amber + nút "Xem" đen dưới-trái + navigation dots 4 màu dọc phải. Features đổi nền trắng-muted/30 (bỏ gradient indigo→cyan), CTA cuối đổi panel ĐEN + halo gradient + nút trắng (khớp nút đen mockup). GOTCHA LỚN (bug thật 3 tầng khi verify mobile): (a) dev server 4321 đang bị session khác giữ + stale CSS — phải tự spawn server riêng port 4399 + verify qua http://127.0.0.1:4399 (host 127.0.0.1 khác localhost → không nhận cookie login → thấy landing dạng khách); (b) grid item mặc định min-width:auto → span `truncate` (white-space:nowrap, min-content = full text) đẩy grid track 436px > viewport 380 → TRÀN NGANG mobile — fix `min-w-0` cho grid item 2 cột hero + card intro + ol + card bước (quy trình); (c) IAB viewport free-size hay tự co lại (390→322) — luôn set lại trước khi đo.

**Rev 2.1 (sửa "bị đè" card nổi):** 2 bug ẩn thú vị: (1) bản Tailwind v4 này KHÔNG sinh negative utility non-responsive (`-top-4`, `-bottom-5`, `-translate-y-1/2` — kiểm tra CSS build: thiếu hoàn toàn, dù `sm:-right-4` responsive lại sinh) → mọi vị trí âm đổi sang arbitrary values (`top-[-1rem]`, `bottom-[-1.25rem]`, `translate-y-[-50%]`…) — luôn sinh đúng; (2) CSS dev qua tunnel "già": module `/src/styles/global.css` đi qua Cloudflare bị cache (CF + browser max-age 14400) → tab tunnel giữ CSS cũ trong khi origin đã mới — HTML luôn DYNAMIC (không cache). Cứu tab: `fetch(url, {cache:'reload'})` rồi reload; nhớ cả Vite phát `cache-control: immutable max-age=31536000` cho module `?import` — khi đổi style qua tunnel mà không thấy cập nhật, nghi cache trước khi nghi code.

**Hệ quả:** landing tách biệt ngôn ngữ thị giác với app (app vẫn Modern Minimal SaaS zinc của ADR-116 — có chủ đích: marketing page cần cá tính, app cần tỉnh); reveal opacity-0 có script cùng trang (không lặp bệnh ADR-080 vì observer sống trong chính file); verify thị giác 4 viewport desktop 1440 / tablet 768 (2 cột, không tràn) / mobile 390 (không tràn, floaty ẩn) / dark mode qua tunnel https://localhost.khoa.engineer (domain không cookie → thấy landing dạng khách). FDD 6.11 + US-31 sync.

## ADR-153 — 2026-11-01 — accepted — Admin console v2: wallet metadata-only (privacy-by-default), khóa/mở khóa user + thu hồi phiên, bảng admin_audit_logs, trang AI & Chi phí — supersede một phần ADR-045 (read-only thuần)

**Bối cảnh:** task audit + refactor Admin Dashboard (2026-11-01). Audit xác minh console /admin KHÔNG phải mock như task mô tả — 9 trang SSR query D1 thật, read-only (ADR-045/047), 0 mock data. Gap thật: (1) `users/[id].astro` hiển thị NỘI DUNG ví (SĐT, github/website, chức danh+công ty+thời gian, bằng cấp, kỹ năng, dự án) — vượt mức metadata cần cho vận hành; (2) bảng `llm_usage` (ADR-151) chưa trang admin nào hiển thị; (3) không có khóa/mở khóa tài khoản, thu hồi phiên, audit log thao tác quản trị; (4) mobile bottom nav thiếu "Nguồn việc làm", không có drawer.

**Quyết định (chủ project duyệt phạm vi "Đầy đủ: khóa/mở + thu hồi phiên", verify local-only):**
1. **Privacy-by-default ở user detail:** chỉ hiển thị metadata ví — số mục theo 7 kind, tỷ lệ hoàn thiện (định nghĩa: số kind đã có ≥1 mục / 7), trạng thái onboarded, số phiên còn hạn, số match/tailored. KHÔNG hiển thị nội dung mục ví (kinh nghiệm, học vấn, SĐT, link cá nhân...). Định danh tài khoản giữ tối thiểu: email (chính là credential), tên hiển thị, ngày tham gia. Không xây viewer nội dung ví trong MVP.
2. **Migration 0018 (additive):** `users.status TEXT NOT NULL DEFAULT 'active' CHECK(active|locked)` + `users.locked_at`; bảng `admin_audit_logs` (actor = username quản trị — admin không phải user row nên không FK users; `target_user_id` TEXT không FK để audit sống sót khi user bị xóa; action CHECK `user_lock|user_unlock|user_revoke_sessions|admin_login`; result CHECK `ok|error`; reason ≤280 ký tự; meta_json). Audit ghi ở BACKBEND trong mọi API quản trị + đăng nhập admin thành công; UI chỉ đọc.
3. **Enforcement khóa tài khoản:** `getSessionUser` chỉ trả user `status='active'` (khóa = mọi phiên hiện có chết ngay, phủ toàn bộ trang + API session); `createSession` trả `null` nếu user bị khóa (5 call site: callback Google/GitHub, passkey verify, email verify, email-flow login — hiển thị "Tài khoản đã bị khóa"); `authenticateMcpToken` (PAT MCP) JOIN check `users.status`.
4. **API quản trị mới** `POST /api/admin/users/[id]/{lock,unlock,revoke-sessions}`: guard `hasAdminAccess` (cookie cvm_admin) + `assertSameOrigin` (ADR-037) + envelope apiError; body `{reason?}`; no-op nếu trạng thái không đổi (không ghi audit); audit cả result error.
5. **Trang mới:** `/admin/ai-usage` (aggregates từ llm_usage: theo ngày/task/model/status, token thật vs estimated, top users; chi phí LUÔN nhãn "ước tính theo bảng giá nội bộ — không phải billing provider" vì llm_usage không có cột cost — tính runtime bằng MODEL_PRICES như guard ngân sách); `/admin/audit` (filter action/actor/result + phân trang). Nav: thêm nhóm AI + Nhật ký quản trị; mobile thêm drawer Sheet (full nav) — hết gap thiếu Nguồn việc làm.
6. **Ops config read-only:** `llmLimits` + `getFeatureFlags` hiển thị trong console kèm caption "đổi qua biến môi trường + deploy" — KHÔNG UI edit (không có cơ chế runtime, không bịa).

**Phương án đã loại:** cột role trên users (quản trị là route riêng ADR-047, không cần role); bảng quota per-user (quota env-global đang đủ, chưa nhu cầu); ghi audit admin vào `audit_logs` cũ (user_id FK NOT NULL, không có khái niệm actor); nút "Sync ngay" trong console (ADR-045 vẫn giữ — ingest chỉ qua cron + INGEST_TOKEN); impersonation user.

**Hạn chế ghi nhận:** phiên quản trị stateless HMAC TTL 8h không thu hồi riêng được (đổi AUTH_SECRET = đá toàn bộ, chấp nhận); "hoạt động gần nhất" của user không hiển thị vì sessions không có last_used_at — không có dữ liệu đáng tin cậy, không bịa số.

**Hệ quả:** fdd.md + user-stories.md cập nhật cùng commit; data-layer mới nằm ở `src/lib/admin/` (audit/users/usage), trang cũ giữ inline SQL; mọi số liệu console vẫn SSR D1 thật — không thêm mock nào.

## ADR-154 — 2026-11-01 — accepted — Redesign UI/UX xác thực: layout chia đôi bất đối xứng (aside giá trị gradient indigo + panel form), đồng bộ ngôn ngữ landing ADR-152 — backend giữ nguyên 100%

**Bối cảnh:** task spec "Redesign Authentication UI/UX" (2026-11-01): trang /login đang là card zinc nhạt giữa nền phẳng — đúng kiểu "template đăng nhập mặc định" spec chê. Audit: toàn bộ auth UI nằm trong 1 island `AuthScreen.tsx` (4 mode login/register/forgot/reset qua ?mode=, tabs 2 mode chính, Google/GitHub/Passkey, error/notice inline) + `Auth.astro` (shell trần) + `login.astro` (mỏng) + confirmation page inline trong `api/auth/email/verify.ts`. API contract ADR-006/039 + OAuth + passkey ADR-059 giữ nguyên.

**Quyết định:**
- **Layout chia đôi bất đối xứng (desktop lg+):** aside trái 46% nền gradient indigo-950→slate-950 chéo + 2 halo radial pastel (violet→teal, blur, tĩnh không animation — tiết chế theo spec) + logo, headline "Hồ sơ nghề nghiệp của bạn, đặt đúng việc." (đúng bản sắc landing), 3 bullet giá trị THẬT (7 nhóm giấy tờ / fit 0–100 4 nguồn / CV A4 100% dữ liệu thật), footer 4 nguồn việc; panel phải nền card sáng chứa form. Mobile (<lg): chỉ form flush trên canvas (#12) + halo mờ giản lược phía trên; tablet tự gộp.
- **AuthScreen restyle (giữ nguyên 100% logic fetch/passkey/OAuth/error):** tabs segmented zinc → pill rounded-full active đen `bg-foreground` (khớp CTA landing); input zinc-fill → viền hairline bg-card rounded-xl + focus ring indigo brand; label uppercase mono → proper-case 13px; nút submit đen bo tròn + Loader2Icon spin khi busy; hint mật khẩu "tối thiểu 12 ký tự" hiện dưới field register/reset; nút Google/GitHub/Passkey bo tròn viền (logo SVG giữ nguyên); notice box xanh emerald (không còn zinc).
- **Confirmation page verify.ts:** inline CSS viết lại cùng ngôn ngữ — nền gradient #1e1b4b→#020617 + halo, card trắng rounded-24, nút đen bo tròn; vẫn no-store + không tải stylesheet app.
- **Không đổi:** API endpoints, envelope lỗi, session cookie, OAuth redirect/callback, rate limit, passkey usernameless, autoComplete/minLength, sanitizeRedirect, ERROR_MESSAGES mapping; không thêm provider mới; không thêm "ghi nhớ đăng nhập" (backend không hỗ trợ).

**Kiểm chứng:** build + tsc + 468 vitest xanh; curl smoke 4 mode SSR (title + halo + aside markers); flow THẬT trên 127.0.0.1 (D1 local): register → link console → GET confirmation (markers mới) → POST verify → 303 /wallet + session cookie; login sai → envelope invalid_credentials; login đúng → 200 + cookie; forgot → reset mật khẩu mới → login lại bằng mật khẩu mới → 200. IAB desktop 1440 (aside 662px, tab active rgb(15,23,42), 3 nút OAuth, không tràn) + mobile 390 (aside ẩn, input 46px, nút 48px, không tràn). Gotcha流程: console-mode link dùng AUTH_BASE_URL (staging) dù request local — behavior có sẵn, token vẫn verify được ở D1 nguồn.

## ADR-155 — 2026-11-01 — accepted — Lịch ứng tuyển rebuild workflow Google Calendar: month full-width mặc định → click ngày mở day view (mini-month trái + time-grid 24h) → click sự kiện mở dialog chi tiết — bỏ agenda panel phải của ADR-080/084 (renumber từ 153 — session song song đã lấy 153/154)

**Bối cảnh:** chủ project yêu cầu (kèm 3 mockup Google Calendar): bỏ panel "Sự kiện trong ngày" luôn-thì-hiện bên phải; lịch chiếm toàn bộ chiều ngang trước; click vào ngày mới hiện trang chi tiết ngày đó, lịch tổng thu gọn ở góc trái; click sự kiện/việc làm hiện chi tiết — workflow giống Google Calendar.

**Quyết định:**
- View state `month | day` trong island `ScheduleCalendar.tsx` — chỉ đổi render client-side, KHÔNG đổi route (`/dashboard/calendar` vẫn 1 trang, SSR props giữ nguyên).
- **Month (mặc định):** full-width, không aside. Click ô ngày → `openDay` = chọn ngày + chuyển view (aria-label đổi "Xem ngày …").
- **Day view:** grid `lg:grid-cols-[248px_minmax(0,1fr)]` — trái **mini-month** (folio-panel; nút "＋ Thêm sự kiện" pill như nút Tạo của Google; chevron tháng dùng chung `monthOffset` với view tháng; hôm nay tròn đặc primary, ngày chọn ring primary, chấm nhỏ = ngày có sự kiện sau lọc; mobile xếp dọc mini-month trên + grid dưới, không card quanh form). Phải: header (nút "Tháng" quay lại + weekday/date + count mono + [Hôm nay] + thêm) + **time-grid 24h** (HOUR_H 56px/giờ, label giờ `-translate-y-1/2` căn giữa vạch, label 00:00 ẩn vì bị cắt mép cuộn, container cao 25h chống mất khối giờ 23): khối sự kiện solid màu loại chiếm 1 giờ (data không có duration — cố định 1h như default Google), **chồng lấn chia cột ngang** (greedy: cụm overlap → mỗi khối lấy cột đầu không đè sự kiện trước), vạch đỏ now-line khi xem hôm nay, auto-cuộn tới sự kiện đầu tiên (mặc định 08:00, trừ thêm 14px để label giờ đầu không bị cắt nửa trên — đo được khi nghiệm thu).
- **Dialog chi tiết sự kiện:** click khối → Dialog (icon kind solid + title + "Sự kiện · loại" + ngày giờ + job gắn kèm + ghi chú + link `/dashboard/board/[id]`); hành động: hoàn thành/bỏ hoàn thành (**PATCH done — lần đầu lộ UI**, API có sẵn từ ADR-080) + xóa 2 bước (Xóa → Xác nhận xóa, DELETE) — không dùng window.confirm. Optimistic + toast + hoàn nguyên khi lỗi.
- Không đổi: API events + schema + kind filter pills header + dialog thêm sự kiện + badge nav SSR.

**Kiểm chứng:** build pass; 469 vitest xanh; runtime thật IAB desktop 1440 + mobile 375 (login demo local): month full-width không tràn; click 26/10 → day view mini-month trái + khối "Phỏng vấn kỹ thuật back-end 09:00" đúng giờ; click khối → dialog đủ trường; PATCH done → nút đổi "Bỏ hoàn thành" + revert OK; đóng dialog + "Tháng" → về month; mobile scrollWidth=clientWidth (không overflow ngang). Gotcha: session IAB này locator-click (actionability timeout) VÀ CUA click (tọa độ lệch hệ quy chiếu pane — event không bao giờ tới document, kiểm tra bằng capture listener) đều thất bại → phải điều khiển qua DOM `.click()` trong evaluate; aria-label ô tháng kề sửa dùng tháng thật từ `cell.key` (bug kế thừa code cũ).

## ADR-156 — 2026-11-01 — accepted — Kéo-di-chuyển sự kiện trong time-grid day view bằng pointer events (touch = long-press để nhấc) — PATCH startsAt có sẵn ADR-080

**Bối cảnh:** chủ project yêu cầu kéo khối sự kiện để đổi giờ ngay trên time-grid, "cảm ứng mobile phải mượt". Kanban đã chứng minh HTML5 DnD không chạy touch (ADR-122) → tự viết pointer-based.

**Quyết định:**
- **Pointer events trên nút sự kiện** (`ScheduleCalendar.tsx`, day view): mouse — thành kéo sau khi di chuyển ≥4px; **touch — giữ yên ~260ms để "nhấc" khối** (rung `navigator.vibrate(12)`), di chuyển ≥10px trước khi hết hạn thì hủy arms để nhường cử chỉ cuộn trang cho trình duyệt (pointercancel dọn trạng thái). Sau khi nhấc, chặn `touchmove` bằng listener non-passive gắn tay vào element (React onTouchMove passive ở root nên preventDefault không tác dụng).
- **Render mượt:** khối đi theo ngón 1:1 bằng `transform: translateY` (không reflow, các khối khác đứng yên), z-30 + scale-[1.02] + ring trắng; nhãn giờ trong khối hiện giờ đã snap (bước 5 phút) live; khi thả snap 5 phút + clamp [00:00–23:00] (khối hiển thị cố định 1h — duration không đổi).
- **Tự cuộn mép:** kéo trong vùng 56px mép trên/dưới container time-grid → cuộn 12px/sự kiện pointermove, bù delta cuộn vào dy (scrollAdj) để khối không giật.
- **Persist:** thả → optimistic `setEventState` + `PATCH /api/events/:id { startsAt }` (updateEventSchema có sẵn startsAt — 0 đổi backend); lỗi revert + toast. Click mở dialog chi tiết bị chặn 250ms sau cú kéo (suppressClickRef); drop không kích hoạt auto-cuộn về sự kiện đầu (skipAutoScrollRef).
- **Không làm (phạm vi):** kéo sang ngày khác qua mini-month, resize duration (data không có duration), DnD ở month view.

**Kiểm chứng:** tsc + vitest xanh; IAB 375px điều khiển synthetic pointer trên DOM thật: mouse kéo +112px → 09:00→11:00 (top 504→616px), giữa chừng translateY(56px) + preview "10:00"; touch giữ 300ms → nhấc (class cursor-grabbing), +28px → snap 11:30; click sau 250ms vẫn mở dialog; kéo ngược −140px → về 09:00; reload SSR từ D1 vẫn 09:00 → PATCH persist.

## ADR-157 — 2026-11-01 — accepted — Bỏ nút "Chuyển" hiển thị trên thẻ kanban (mobile) — touch chuyển cột qua overlay phóng to thẻ → "Chuyển cột" (supersedes phần nút-thẻ của ADR-122)

**Bối cảnh:** chủ project yêu cầu bỏ nút "Chuyển" (md:hidden, ADR-122) hiển thị trên mỗi thẻ ở /dashboard/board vì thừa/nhiều chữ trên thẻ.

**Quyết định:**
- Xóa nút "Chuyển" trên thân thẻ. KHÔNG xóa dialog "Chuyển sang cột" — nó vẫn được mở từ nút "Chuyển cột" trong overlay phóng to thẻ (bấm thân thẻ trên mobile, ADR-133) → touch vẫn còn đúng 1 đường chuyển cột: bấm thẻ → overlay → "Chuyển cột".
- Footer thẻ giờ chỉ hiện "Xem tin gốc" khi có jobUrl — cả khối footer render điều kiện theo jobUrl để thẻ không còn khoảng trống mt-2 khi thiếu link.
- Empty-state cột trống (mobile) đổi lời dẫn: "mở thẻ ở cột khác rồi chọn 'Chuyển cột'" thay vì "bấm 'Chuyển' trên thẻ".
- Desktop không đổi (HTML5 DnD giữ nguyên).

**Kiểm chứng:** build pass; 482 vitest xanh (không test nào tham chiếu nút); curl SSR /dashboard/board không còn aria-label "Chuyển … sang cột khác".

## ADR-158 — 2026-11-01 — accepted — "Sẽ ứng tuyển" điều hướng thẳng sang /dashboard/board kèm ?new=<jobId> — thẻ vừa thêm được ring xanh + chip "Vừa thêm" ~5s

**Bối cảnh:** chủ project muốn bấm "Sẽ ứng tuyển" ở /dashboard thì thấy ngay kết quả trên board, và thẻ mới thêm phải dễ nhận biết.

**Quyết định:**
- `/dashboard` inline script: decide POST `action=shortlist` thành công → `location.href = /dashboard/board?new=<jobId>` (API POST /api/applications chỉ trả jobId — không có application id — nên highlight match theo `jobId`); `dismiss` giữ `location.reload()` như trước.
- `ApplicationBoard.tsx`: card `article` thêm `data-job-id`; mount effect đọc `?new=` → dọn URL (`history.replaceState`) → set `newJobId` 5s; card khớp jobId được `ring-2 ring-[#0071E3]` + halo `shadow-[0_0_0_6px_rgba(0,113,227,0.14),…]` (nền tảng transition `transition-[background-color,box-shadow]` nên tắt dần mềm) + chip "Vừa thêm" cạnh tiêu đề; `scrollIntoView({block:'center', inline:'center'})` tôn trọng prefers-reduced-motion. Card base đổi `transition-colors` → `transition-[background-color,box-shadow]`.
- Giới hạn: chỉ 1 jobId/lần (mỗi cú click điều hướng ngay); highlight là session-state (F5 không giữ lại vì URL đã dọn).

**Kiểm chứng:** tsc + 482 vitest; thật trên IAB 375px: bấm "Sẽ ứng tuyển" (job 30d8ecdc) → POST 200 → board load, card "Senior React Full stack Developer" nằm cột "Quan tâm", ảnh chụp lúc active: ring xanh 2px + halo + chip "Vừa thêm" + cuộn vào giữa viewport; URL dọn sạch ?new. Gotcha IAB (đã dính buổi cùng ngày): computed style trên tab cũ qua HMR có khi lag sau class — tin ảnh chụp, không tin box-shadow đọc được.

## ADR-159 — 2026-11-01 — accepted — Bỏ dialog "Chuyển sang cột" trên mobile — chip cột nhúng thẳng trong peek overlay, chạm là chuyển — supersedes phần "nút Chuyển mở dialog" của ADR-122/157

**Bối cảnh:** chủ project bực dialog "Chuyển sang cột" (bottom-sheet chọn cột xuất hiện sau khi bấm "Chuyển cột" trong overlay thẻ phóng to trên mobile) — muốn bấm là xong luôn, không qua màn trung gian.

**Quyết định:**
- Xóa state `movingApp` + Dialog "Chuyển sang cột" trong `ApplicationBoard.tsx`; xóa nút "Chuyển cột" (và icon ArrowLeftRightIcon) khỏi peek overlay.
- Peek overlay thay bằng **hàng chip cột** (section "Chuyển tới cột", flex-wrap): chip = dot màu cột (columnAccent ADR-091) + label; cột hiện tại filled xanh #0071E3 (`aria-pressed`), cột khác viền trắng nền trắng. Chạm chip → `moveCard(app, column, 0)` optimistic NGAY — overlay giữ nguyên để thấy chip đổi vị trí; lỗi tự hoàn tác theo cơ chế optimistic sẵn có. "Xem tin gốc" thành nút full-width riêng.
- Desktop không đổi (vẫn kéo thả HTML5 DnD); mobile chưa hỗ trợ kéo card (giữ nguyên ADR-157).

**Kiểm chứng:** tsc + 482 vitest; thật trên IAB 375px: chạm thẻ → peek mở, KHÔNG còn nút "Chuyển cột"/dialog; 6 chip đúng nhãn, "Quan tâm" active; chạm "Đã lên lịch" → chip active lật tức thì, overlay không đóng, không dialog; chạm trả về "Quan tâm" OK. Ảnh chụp: chip + 3 nút không tràn.

## ADR-160 — 2026-11-01 — accepted — Thẻ board hiển thị "Đã thêm <thời gian>" tương đối, tự refresh mỗi 30s

**Bối cảnh:** chủ project muốn biết mỗi thẻ trên board được thêm lúc nào — hiển thị theo thời gian thực.

**Quyết định:**
- `BoardApplicationData` + prop SSR từ `listApplications` (đã có sẵn `created_at`) thêm `createdAt`; board.astro truyền qua.
- Card render dòng mono 10px `Đã thêm <nhãn>` dưới tên công ty: "vừa thêm" (<1p) / "X phút trước" / "X giờ trước" / "hôm qua" / "X ngày trước" (<7 ngày) / "dd/MM/yyyy" (≥7 ngày); hover title hiện timestamp UTC gốc. Parse `created_at` D1 ("YYYY-MM-DD HH:mm:ss" UTC) bằng `Date.parse(replace(' ','T')+'Z')`.
- **Realtime:** state `nowMs` khởi tạo `Date.now()`, `setInterval` 30s bump để re-render toàn bộ nhãn — cleanup unmount.

**Kiểm chứng:** tsc + 482 vitest; thật trên IAB: thẻ cũ hiện "Đã thêm 24/10/2026", thẻ vừa shortlist hiện "12 phút trước"; chờ 42s không reload → nhãn tự nhảy "13 phút trước".

## ADR-161 — 2026-11-01 — accepted — Nút xóa thẻ (thùng rác) ngay trên card board — AlertDialog xác nhận, xóa bằng DELETE /api/applications/:id sẵn có

**Bối cảnh:** chủ project muốn xóa thẻ khỏi board ngay tại chỗ, không phải vào overlay/trang Lộ trình.

**Quyết định:**
- Card thêm nút icon thùng rác (Trash2Icon, size-6, muted → đỏ khi hover) ở cuối thẻ, `justify-between` với link "Xem tin gốc"; hàng này giờ hiện luôn cả khi job không có URL (trước đây chỉ render khi có jobUrl).
- Bấm → AlertDialog 2 bước ("Hủy" / "Xóa thẻ" đỏ) — copy nêu rõ hệ quả: thẻ biến mất khỏi bảng nhưng việc làm vẫn ở danh sách đối chiếu (/dashboard) để thêm lại. Xác nhận → `removeCard` (optimistic + DELETE /api/applications/:id của ADR-080) — thẻ biến mất ngay, lỗi tự hoàn nguyên.
- Nút xóa trên overlay peek ("Bỏ khỏi bảng") giữ nguyên (đã có 1 lớp chặn tự nhiên); click nút trên card không kích peek/điều hướng nhờ guard `closest('button')` sẵn của thân thẻ.

**Kiểm chứng:** tsc + 482 vitest; thật trên IAB 375px: nút hiện trên mọi thẻ, bấm → AlertDialog đúng title/mô tả, bấm Hủy → số thẻ không đổi; ảnh chụp không chồng lấn với "Đã thêm"/score/link.

## ADR-162 — 2026-11-01 — accepted — Mobile chạm thẻ đi THẲNG vào trang Lộ trình — xóa overlay peek full-screen; chuyển cột qua nút "⇄" trên thẻ mở dialog chips — supersedes ADR-133 (peek)

**Bối cảnh:** chủ project phàn nàn màn hình phóng to thẻ (peek) là bước trung gian thừa: "xóa cái trang này đi, tại sao không chuyển sang trang chi tiết".

**Quyết định:**
- Card `onClick`: bỏ nhánh `matchMedia(max-width: 767px) → setPeekApp`; mọi viewport chạm/CLICK thân thẻ đều `window.location.assign(/dashboard/board/[id])` như desktop (ADR-096). Giữ guard `closest('a, button…')` + clickSuppressed/touchTapBlocked (DnD).
- **Xóa hẳn** overlay peek (state `peekApp` + Dialog full-screen) — mọi chức năng đã có chỗ khác: chi tiết = trang Lộ trình; xóa = nút thùng rác ADR-161; tin gốc = link trên thẻ; chuyển cột = **nút "⇄" mới trên thẻ** (cạnh thùng rác) mở dialog chips (giữ nguyên ngôn ngữ chip ADR-159: dot màu cột, cột hiện tại filled xanh; chạm chip → moveCard optimistic + đóng dialog).
- "Xem tin gốc" trên thẻ vẫn điều kiện theo `jobUrl`; hàng nút giờ luôn hiện.

**Kiểm chứng:** tsc + 482 vitest; thật trên IAB 375px: chạm tiêu đề thẻ → điều hướng thẳng `/dashboard/board/<id>` (context navigate giết evaluate — tab landing ở trang chi tiết đúng); nút ⇄ → dialog "Chuyển sang cột" 6 chips, "Quan tâm" active; chạm "Đã lên lịch" → thẻ chuyển, dialog đóng; mở lại trả về "Quan tâm" OK. Thẻ test đã trả về vị trí gốc (2 thẻ biến mất khỏi board là chủ project tự xóa bằng nút ADR-161 lúc tự nghiệm thu).

## ADR-163 — 2026-11-01 — accepted — Interview Coach: playbook "Chiến lược phỏng vấn" theo TỪNG VÒNG của quy trình công ty đích — tự sinh khi mở thẻ, số vòng theo JD (không ép khung)

**Bối cảnh:** chủ project muốn bấm thẻ job là có ngay bộ chuẩn bị phỏng vấn hoàn chỉnh theo framework cố vấn phỏng vấn cấp cao: bám sát quy trình mà CÔNG TY ĐÍCH đặt ra trong JD (mỗi công ty/vị trí có số vòng khác nhau — không mặc định khung 4–6 vòng của ADR-094), trả lời được "tôi phải làm gì để thắng TOÀN BỘ quy trình".

**Quyết định:**
- Task LLM mới `coach` (tier bulk, maxTokens 6000, temp 0.3, env override `LLM_MODEL_COACH`) — module `src/lib/llm/generate-interview-coach.ts`: **JD nêu rõ quy trình/vòng → stages chép ĐÚNG số vòng/tên/thứ tự (schema 1–8 vòng); JD không nêu → suy luận 3–5 vòng theo chuẩn loại vị trí, `processOverview` tự gõ nhãn "dự kiến"**. Mỗi vòng: goal / winStrategy (tiêu chí thắng) / prep checklist / 1–3 câu hỏi kèm mẫu trả lời STAR. Kèm blueprint (hiringManagerProfile + 3 USP) và 3 câu hỏi phản phỏng vấn vòng cuối.
- **Tự sinh khi mở thẻ**: ApplyBriefPage (`/dashboard/board/[id]`) auto-POST `/api/applications/[id]/coach` đúng 1 lần mỗi application khi chưa có (ref chặn double-fire) — không cần bấm nút; lỗi hiện khối inline + Thử lại. Mobile thêm tab thứ 3 "Phỏng vấn"; desktop section đầu cột trái (chiến lược trước, hành động sau).
- **Cache 7 ngày theo input-hash** (bảng `interview_coach`, migration 0019, pattern roadmaps): hash = cache version + jobId + JD 3.000 ký tự + score + matched/missing + profile.skills/headline + label các vòng đã có. Cache hit trả 200 `reused:true` + recordUsage cache_hit — không tốn call/ngân sách. Rate limit `llm-coach` 10/15p/user + guardLlmBudget như các task khác.
- **Lần đầu cũng seed lộ trình**: application chưa có steps → các vòng playbook seed thành application_steps (label/focus=goal/prep/timelineHint, seedSteps tự thêm "Kết quả cuối") — một quy trình duy nhất để tick/đặt lịch/ghi Đậu-Rớt. List lại steps SAU call LLM + ẩn nút "Tạo lộ trình" khi coach đang chạy (tránh 2 luồng seed đúp). Task `plan` cũ giữ nguyên cho force-regen — known-limit: regen plan có thể lệch playbook (cache coach vẫn hiển thị đúng).
- **Chống bịa** (`interviewCoachViolations`): cấm URL toàn playbook; cấm ngày tuyệt đối ở timelineHint (STAR được phép nhắc năm/số liệu); `evidenceSkills` mỗi USP phải khớp mờ kỹ năng profile ∪ matched (USP là lời user sẽ nói theo khi phỏng vấn — bịa nguy hiểm hơn bịa trong CV); ≥1 câu trap, tip bắt buộc cho trap (chặn ở schema `.refine`); label vòng không trùng (vì seed steps).
- **Known-limit ADR-005**: STAR cho phép SỐ LIỆU MINH HỌA — đây là artifact luyện tập (UI ghi chú "thay số thật của bạn"), không phải content CV, không bao giờ inject vào tailored CV.
- Migration 0019 kèm rebuild `llm_usage` (SQLite không ALTER CHECK): CHECK task thêm `'coach'`, tạo-copy-drop-rename + tạo lại 3 index.

**Kiểm chứng:** tsc + vitest (thêm 10 test: buildCoachPrompt 5 + interviewCoachViolations/schema 5 + prompt↔schema coverage); smoke local: POST coach → 201 + steps tự seed đúng số vòng JD, gọi lại → `reused:true`, GET /api/applications/:id trả `coach`.


## ADR-164 — 2026-11-01 — accepted — One-click kết nối MCP theo nền tảng: deep link chính thức (Claude install link, Cursor mcp install) + xác minh kết nối bằng token OAuth server-side (attempt là state client, KHÔNG bảng DB mới)

**Bối cảnh:** nút "Kết nối" trên /mcp (ADR-103/104) chỉ mở trang settings của nền tảng + copy endpoint — user vẫn phải tự tìm form, tự dán URL. Audit tài liệu chính thức 3 nền tảng (11/2026) cho thấy mức tự động hóa khác nhau từng bên, không giả định chung một cơ chế.

**Quyết định:**
- **Chỉ dùng cơ chế chính thức được docs nền tảng ghi nhận** (module mới `src/lib/mcp/connect-links.ts`, test chốt từng ký tự URL):
  - **Claude** — install link chính thức (claude.com/docs "directory-vs-custom"): `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=VIECNHANHAI&connectorUrl=<percent-encoded>` → dialog Add custom connector điền sẵn; user xác nhận (bước bắt buộc theo docs), OAuth DCR + PKCE S256 tự chạy. Path cũ `claude.ai/settings/connectors` bỏ.
  - **Cursor** — MCP install deep link chính thức (cursor.com/docs/mcp/install-links): `cursor://anysphere.cursor-deeplink/mcp/install?name=viecnhanhai&config=<base64 {"type":"http","url:…}>` (config là JSON transport KHÔNG bọc mcpServers; encode bằng URLSearchParams). Cần Cursor bản mới (≥3.15.17 theo forum) — fallback copy JSON mcpServers.
  - **ChatGPT** — KHÔNG có deep link pre-fill (grep toàn bộ docs Plugins 11/2026: 0 kết quả; entry chính thức duy nhất `chatgpt.com/plugins`; developer mode đã retire; pre-fill hiện chỉ là feature request openai/openai-apps-sdk-examples#223) → bấm Kết nối mở DIALOG hướng dẫn tại chỗ (endpoint copy sẵn vào clipboard, nút primary "Mở ChatGPT Plugins" trong dialog) thay vì chuyển tab ngay — user giữ ngữ cảnh bước dán; guide flow mới (+ → Add custom MCP server → OAuth 2.0 → Create → bật ở Personal plugins, gọi @ trong Work chat; full MCP cần Business/Enterprise/Edu, web only).
  - **Gemini CLI / Claude Code** — không cơ chế tự động (claude-cli:// chỉ mở session prompt) → copy lệnh/cấu hình + guide (tier `guide`).
- **Trạng thái kết nối: server là nguồn sự thật duy nhất.** "Đã kết nối" = có `mcp_tokens` via='oauth' còn sống khớp client_name (ADR-089/102) — KHÔNG bảng connection-attempts trong D1 vì mcp_tokens + refresh chain chính là bản ghi kết nối bền vững; attempt one-click chỉ là state trình bày. UI không bao giờ tự phong connected khi user chỉ mở trang ngoài/quay lại.
- **Attempt client-side** (`src/lib/mcp/connect-attempts.ts`): localStorage `rf-mcp-connect-attempts` map `{platform: {userId, startedAt}}`, TTL 15 phút, lọc theo user hiện tại (chống bleed tài khoản), không chứa secret. Poll `GET /api/mcp/tokens` (session-scoped, đã có) mỗi 5s khi có attempt pending + tab visible, và ngay khi focus/visibilitychange; multi-tab đồng bộ qua `storage` event. Thành công = token OAuth sống có client_name khớp platform, created_at ≥ attempt.startedAt (grace 2 phút lệch đồng hồ) → toast + xanh; quá TTL → "Chưa thấy kết nối sau 15 phút" + Thử lại; Hủy bỏ attempt được. Fetch lỗi → im lặng thử lại tick sau.
- **Bảo mật giữ nguyên phạm vi:** không đổi gì OAuth stack (DCR/PKCE/refresh/iss RFC 9207 đã đáp ứng yêu cầu cả 3 nền tảng — docs OpenAI còn yêu cầu root well-known mà worker đã trả cả 2 variant ADR-150); deep link chỉ mang endpoint công khai + tên hiển thị; không token/secret trong URL/localStorage/log; không can thiệp phiên đăng nhập bên thứ ba. Consent vẫn mặc định chỉ đọc (ADR-064/099).
- UI thẻ: idle → nút Kết nối; pending → spinner + "việc còn phải làm bên nền tảng" + Hủy + Hướng dẫn tay (chặn bấm lặp); hết hạn → thông báo + Thử lại; connected → dot xanh + Quản lý token (như cũ). Dialog hướng dẫn giữ vai trò fallback, cập nhật theo flow mới từng nền tảng.
- **Cross-env guard** (dính thật 01-11: user connect Claude từ localhost — token OAuth vào DB staging, thẻ localhost chờ đến hết hạn): endpoint khác môi trường trang đang xem (astro dev platformProxy environment 'staging' kéo MCP_PUBLIC_URL staging về localhost) → SSR so hostname localhost của trang vs endpoint, hiện banner cảnh báo + link trang /mcp của MÔI TRƯỜNG ENDPOINT (app origin lấy từ well-known RFC 9728 của worker — public, không tự bịa URL); thẻ đang chờ cũng nhắc lại dòng này.

**Hạn chế còn lại (minh bạch):** ChatGPT phải dán tay 1 lần (giới hạn OpenAI); Claude/Cursor vẫn cần 1 lần xác nhận bên nền tảng (docs ghi rõ không bypass được); PAT đường tay không thể tự xác minh — trạng thái xanh chỉ dựa token OAuth thật.

**Kiểm chứng:** tsc + vitest (thêm 20 test: connect-links 12 — format URL chốt ký tự, base64 round-trip, matchClientId dời từ connect-panel.test; connect-attempts 8 — TTL/user lọc, findNewOAuthToken chỉ nhận token OAuth sống cấp sau attempt); smoke local :4399 — login demo, /mcp SSR 5 thẻ + island props {endpoint, oauthClientNames, userId}, /api/mcp/tokens 200.

## ADR-165 — 2026-11-01 — accepted — Gỡ nút "⇄" chuyển cột khỏi card board (lần 2) — supersedes phần "nút ⇄" của ADR-162

**Bối cảnh:** chủ project yêu cầu gỡ nút "⇄" mở dialog chips ngay sau khi ADR-162 thêm nó. Lưu ý đây là lần THỨ HAI chủ project gỡ một nút chuyển cột khỏi thân thẻ (ADR-157 từng gỡ nút "Chuyển" cũ) — nguyên tắc rút ra: **không đặt nút chuyển cột trên thân thẻ board nữa**, kể cả khi bù cho mất peek/kéo-thả.

**Quyết định:**
- Xóa nút ⇄, state `moveApp` và dialog chips chuyển cột khỏi `ApplicationBoard.tsx` (mất trigger → dead code, gỡ sạch cùng icon `ArrowLeftRightIcon`).
- Chuyển cột desktop: giữ nguyên kéo-thả HTML5 DnD (ADR-080/122); `moveCard` + `PATCH /api/applications/:id` không đổi. Nút thùng rác ADR-161 giữ nguyên.
- **Known-limit mobile:** touch không chạy HTML5 DnD nên tạm KHÔNG có cách chuyển cột trên mobile (thêm/bớt cột, xóa, vào Lộ trình vẫn đủ). Hướng xử lý khi cần: thêm mục "Chuyển cột" vào trang chi tiết `/dashboard/board/[id]` — phải mở rộng `GET /api/applications/:id` trả `columnId` hiện tại + danh sách columns (hiện response chưa có).

**Hệ quả:** hàng nút trên card chỉ còn thùng rác + link "Xem tin gốc" (link vẫn điều kiện theo jobUrl); mobile mất tạm năng lực chuyển cột — chấp nhận theo yêu cầu chủ project, ghi rõ ở trên để session sau không nhầm là đã có sẵn.

## ADR-166 — 2026-11-01 — accepted — Trang Lộ trình ứng tuyển một cột full-width — CV riêng tách hẳn sang trang /cv/[id], nút vào duy nhất ở header — supersedes phần "bố cục 2 cột + cột CV sticky" của ADR-087/096

**Bối cảnh:** chủ project muốn trang `/dashboard/board/[id]` bớt chật: CV chiếm cột phải 440px sticky khiến phần chiến lược phỏng vấn + lộ trình (nay đã nhiều nội dung hơn sau ADR-163) bị ép hẹp; CV đã có sẵn trang xem/in riêng `/cv/[id]` nên cột nhúng là trùng lặp.

**Quyết định:**
- Xóa hẳn cột CV (và tab mobile "Bản CV") khỏi ApplyBriefPage — trang thành MỘT cột full-width: Chiến lược phỏng vấn (ADR-163) + Lộ trình từng bước; mobile còn 2 tab Lộ trình | Phỏng vấn.
- Nút CV duy nhất nằm ở header cạnh score: có CV → "Xem CV riêng" (link `/cv/[id]`); chưa có/lỗi định dạng → "Tạo CV riêng"/"Tạo lại CV riêng" — tạo xong `location.assign('/cv/[id])` mở thẳng bản xem trước (giống flow /jobs/[id]); loading trang thì ẩn nút.
- Bỏ effect `body.cv-printing` (beforeprint/afterprint) trên trang này — không còn `cv-print-area`; in CV thực hiện ở trang `/cv/[id]`.

**Kiểm chứng:** tsc + build pass; smoke: trang detail 200, header render nút theo trạng thái tailoredCv (app có CV → "Xem CV riêng" trỏ /cv/7936b902…); Ctrl+P trên trang Lộ trình giờ gần như trắng khi in (toàn bộ section đều no-print) — in CV phải từ trang CV (chấp nhận, ghi rõ ở đây).

## ADR-167 — 2026-11-01 — accepted — Trang Lộ trình về MỘT pane + segmented control luôn hiện — thang chữ 4 nấc 11/13/15/22 — refine ADR-163/166

**Bối cảnh:** sau khi tách CV (ADR-166), chủ project vẫn thấy trang rối: nội dung nằm trần trên canvas full-width không có khối bao ("thử bỏ nó trong cái block đi"), không rõ nhìn từ đâu, và quá nhiều cỡ chữ (10/10.5/11/12/12.5/13/13.5/14.5/22).

**Quyết định:**
- Toàn bộ nội dung (chiến lược + lộ trình) gói trong MỘT pane `rounded-xl border hairline bg-card shadow 1px` — đúng ngôn ngữ panel macOS board (ADR-090), không card lồng card: CoachPlaybook bỏ khung riêng, phân tách bằng spacing + divide-y.
- **Segmented control luôn hiện trên MỌI viewport** (trước chỉ mobile): tab 1 "Chiến lược phỏng vấn" (mặc định — điểm bắt đầu đọc), tab 2 "Lộ trình · n/N" (kèm tiến độ luôn thấy). Một mục hiển thị tại một thời điểm.
- **Header gọn**: bỏ dòng kicker chữ hoa "LỘ TRÌNH ỨNG TUYỂN" (trùng tab, thêm cỡ chữ); thứ tự đọc mới: tên việc 22px → công ty 13px → chips trạng thái.
- **Thang chữ 4 nấc toàn trang**: 11 (meta/mono) · 13 (body, gộp hết 12/12.5/13.5) · 15 (tên vòng/mục trong pane) · 22 (tên việc). Phân cấp bằng weight + màu.
- Khối nhấn "Tiêu chí thắng" đổi sọc viền trái → nền tint emerald toàn phần + viền hairline (cấm sọc trái theo impeccable BAN 1).
- Tạo `.impeccable.md` (design context: users/personality/aesthetic/principles) để các skill design sau đọc ngay không phải hỏi lại.

**Kiểm chứng:** tsc + build pass; smoke trang detail 200; đếm cỡ chữ trong 2 component chỉ còn 11/13/15/22 (+size icon).

## ADR-168 — 2026-11-01 — accepted — Coach playbook trình bày STEPPER DỌC theo vòng — node tròn + connector đồng bộ ngôn ngữ stepper Lộ trình — supersedes phần "chip chọn vòng" của ADR-163-refine/167

**Bối cảnh:** chủ project vẫn thấy chưa rõ với hàng chip chọn vòng + khối nội dung rời beneath ("thiết kế lại theo hướng stepper đi").

**Quyết định:**
- Bỏ hàng chip + nút "Vòng trước/Vòng sau" đối xứng; playbook thành stepper dọc: node tròn đánh số (active = nền đen chữ trắng; inactive = viền hairline, hover rõ) + connector dọc — đúng pattern stepper Lộ trình, một ngôn ngữ thị giác cho "chuỗi vòng" trong cả 2 tab.
- Tên vòng = button (collapsed: 13px muted; active: 15px bold) + timelineHint mono 11px; nội dung vòng active mở inline dưới tên (connector chạy dọc xuyên suốt); cuối nội dung có 1 nút "Vòng sau: <tên>" dẫn tay, tên dài >26 ký tự rút gọn "tiếp theo".
- processOverview trên đầu, blueprint/reverse giữ hairline rows thu gọn dưới (ADR-167), thang chữ 11/13/15/22 giữ nguyên.

**Kiểm chứng:** tsc + build pass; smoke trang detail 200; một vòng mở tại một thời điểm, bấm node/tên vòng đều chuyển được.

## ADR-169 — 2026-11-01 — accepted — Trạng thái chờ sinh chiến lược = process skeleton của chính stepper (bỏ spinner trơn)

**Bối cảnh:** chủ project chụp màn hình trạng thái loading (spinner + chữ giữa pane, nền trống) và yêu cầu "sửa UIUX thành dạng process skeleton". Chờ LLM 10–30s mà chỉ có spinner làm pane trống trải, không báo trước kết quả dài như thế nào.

**Quyết định:**
- Sinh playbook (chưa có cache, chưa lỗi) → hiện **skeleton đúng hình stepper kết quả**: 4 node tròn shimmer + connector dọc + thanh tên vòng/timeline; vòng 1 vẽ sẵn khối nội dung mở (thanh chữ + khối tint emerald + bullet + thẻ câu hỏi) — báo trước cấu trúc playbook (pattern progressive-loading cho thao tác >1s).
- Tiêu đề + spinner nhỏ inline "Đang phân tích quy trình + viết chiến lược…" + 1 dòng mô tả đặt TRÊN skeleton (trái), không còn khối căn giữa trống trải.
- Skeleton là export `CoachSkeleton` trong CoachPlaybook.tsx (cùng file, giữ hình dạng khớp 1:1 với kết quả thật — đổi stepper thì đổi skeleton theo).

**Kiểm chứng:** tsc + build pass, 80 vitest llm xanh, smoke 200.

## ADR-170 — 2026-11-01 — accepted — Refine ADR-169: skeleton TỰ THÂN là loading indicator — bỏ khối heading/mô tả riêng; spinner + dòng trạng thái tiến trình nằm trong node vòng 1

**Bối cảnh:** chủ project phản ánh khối "Đang phân tích quy trình + viết chiến lược…" + spinner + 2 dòng mô tả đặt góc trên trái skeleton (phần thêm của ADR-169) là thừa — một khối chữ giải thích nữa trên trang vốn đã tối giản chữ, lại che mất hình process đang nhấp nháy bên dưới.

**Quyết định:**
- BỎ hẳn khối heading + spinner + mô tả phía trên; nhánh chờ chỉ còn `<CoachSkeleton />`.
- Loading tích hợp vào chính process (skeleton + loading dạng process theo yêu cầu): node vòng 1 vẽ đúng hình node active thật (nền `foreground`) nhưng chứa spinner quay; ngay vị trí tên vòng là **dòng trạng thái tiến trình tự chạy mỗi 9 giây** — "Đang đọc JD của vị trí này…" → "Đang đối chiếu với hồ sơ của bạn…" → "Đang viết chiến lược từng vòng…" (`role="status"` + `aria-live="polite"`; phase cuối neo lại).
- Phần còn lại giữ shimmer hình stepper kết quả như ADR-169.

**Hệ quả:** skeleton "sống" (spinner trong node + chữ tiến triển) nên không cần chỉ báo nào bên ngoài. Phase theo timer cố định KHÔNG phản ánh tiến độ thật của LLM (không có stream) — chấp nhận: đây là chỉ báo tiến trình cảm nhận, không phải progress thật.

**Kiểm chứng:** tsc + build pass, vitest llm xanh, smoke 200 (SSR hiện phase đầu "Đang đọc JD…").

## ADR-171 — 2026-11-01 — accepted — Refine ADR-167: segmented control tab đang chọn = thumb ĐEN (bg-foreground) thay thumb trắng + shadow nhẹ

**Bối cảnh:** chủ project phản ánh segmented "Chiến lược phỏng vấn | Lộ trình · n/N" khó nhận biết tab nào đang chọn — thumb trắng (`bg-card`) trên track `bg-muted/60` với shadow 8% khác biệt quá nhẹ, tab còn lại cũng chỉ xám nhạt.

**Quyết định:** tab đang chọn dùng `bg-foreground font-semibold text-background` (thumb đen, chữ trắng — bỏ shadow), tab kia `text-foreground/70 hover:text-foreground`. Đồng bộ ngôn ngữ "đang chọn = đen" đã có ở node active stepper (ADR-168) và mobile tab pill (ADR-166) — một quy tắc thị giác duy nhất cho selected state trên trang.

**Kiểm chứng:** tsc + build pass, smoke 200.

## ADR-172 — 2026-11-01 — accepted — Trang Lộ trình ứng tuyển theo pattern c-stepper-19 (Reui): MỘT framed stepper bar ngang các vòng + panel round-centric — supersedes phần segmented 2 tab của ADR-167 và stepper dọc của ADR-168

**Bối cảnh:** chủ project yêu cầu thiết kế lại UI/UX trang /dashboard/board/[id] theo `@reui/c-stepper-19` ("Stepper with icon tiles in a frame") trong hệ token shadcn của app; kèm skills ui-ux-pro-max + hallmark + impeccable (đã có .impeccable.md: macOS System Settings, thang chữ 11/13/15/22, nguyên tắc round-centric walkthrough).

**Quyết định:**
- **Cấu trúc theo c-stepper-19** (giữ đúng DNA: Frame ghost header + tiles + connector + panel + Prev/Next + container query): pane trắng của trang thành 3 tầng — (1) **bar vòng ngang** trên cùng (nền muted/60, hairline bottom): mỗi vòng MỘT tile 34px nối bằng MoveRight mảnh, item `flex-auto` giãn đều; (2) **panel** nội dung CHỈ vòng đang chọn; (3) khu phụ hairline (đối chiếu, tham chiếu coach, thêm vòng, lịch đã đặt).
- **Tile state — màu có việc của app** (không chép màu success-tint của Reui): Đậu = tile emerald-600 check · Rớt = red-600 X · xong = primary check · đang chọn = tile đen số trắng (đồng bộ "đang chọn = đen" ADR-171) · chưa tới = dashed-ring SVG (r=7, pathLength 44, dash 3 1 — đúng nguồn) + số mono. AI đang sinh = ring arc quay (17 27, offset 14.4, motion-safe) trong node 1 của skeleton bar (giữ tinh thần ADR-169/170: skeleton tự thân là loading indicator, dòng tiến trình 9s/bước nằm đầu panel).
- **Round-centric walkthrough** (thay segmented 2 tab ADR-167 + 2 stepper dọc ADR-168): một vòng mở tại một thời điểm, panel ghép chiến lược phỏng vấn (goal + khối tint "Tiêu chí thắng" + prep + câu hỏi STAR — từ stage coach) với tracker của ĐÚNG vòng đó (tick/Đặt lịch/Đậu-Rớt/đổi tên/xóa). Steps là trục thao tác; stage khớp theo index (steps seed từ stages — ADR-163); vòng user tự thêm chỉ hiện tracker, rounds từ stages khi steps rỗng vẫn xem được.
- **Đúng nguồn, đúng hệ token:** label vòng truncate + `@max-xl:sr-only` (ẩn khi pane < 36rem — container query `@container` trên pane, đúng c-stepper-19), số mono tabular "VÒNG x/N" đầu panel (UX progress indicator), Prev/Next outline giữa panel với focus handoff như nguồn, keyboard ←/→ trên tablist (WAI tabs pattern: role tablist/tab/tabpanel + aria-selected + sr-only ", hoàn thành"/", chưa đến"). Thang chữ giữ 11/13/15/22; icon đồng bộ lucide (⏱ thay ClockIcon); khối nhấn vẫn nền tint toàn phần (impeccable BAN 1 — không sọc viền trái); dark mode qua token.
- **Module hoá:** CoachPlaybook.tsx giờ là module khối nội dung (StageDetail một vòng / CoachReferences blueprint + câu hỏi ngược / CoachSkeleton + StageRing); bar + panel + khu phụ ở ApplyBriefPage. Toàn bộ logic fetch/tick/Đậu-Rớt/đặt lịch KHÔNG đổi.

**Hạn chế:** vòng thêm tay không có khối "chiến lược" (không có stage) — panel hiện tracker thuần; mapping stage↔step theo index có thể lệch nếu user đổi thứ tự/xóa bớt vòng (known-limit, hiếm).

**Kiểm chứng:** tsc + vitest 513 pass + build; build CSS sinh đúng container queries (`@container (min-width:36rem)` / `not (min-width:36rem)`); smoke dev :4399 — trang 200 SSR tên việc, island compile chứa tablist/tiles; user duyệt trực tiếp trên :4321 (HMR).

## ADR-173 — 2026-11-01 — accepted — Panel vòng chia HAI CỘT: "Việc cần làm" (prep đánh số từng bước + hành động) tách khỏi "Dự đoán của AI" (tiêu chí thắng + câu hỏi STAR) — refine phần panel của ADR-172 theo yêu cầu chủ project

**Bối cảnh:** chủ project muốn phần nội dung mỗi vòng tách rõ 2 loại thông tin: (1) chỉ dẫn hành động từng bước (bước 1 làm gì, bước 2 làm gì…), (2) dự đoán của LLM về vòng phỏng vấn. Bản ADR-172 trộn cả hai trong một cột → lần đầu làm dạng 2 tab chuyển, chủ project chốt muốn **2 panel cạnh nhau** (nhìn thấy cùng lúc, không bấm chuyển).

**Quyết định:**
- Panel vòng (sau "Vòng này kiểm tra" trải ngang làm ngữ cảnh chung) chia **grid 2 cột** ngăn bằng hairline dọc ở `lg+`, mobile xếp dọc + hairline ngang (không card lồng card — nguyên tắc .impeccable.md #3):
  - **Trái "VIỆC CẦN LÀM"**: PrepSteps — prep ĐÁNH SỐ 1/2/3 bằng vòng tròn mono (đúng ngôn ngữ node stepper) + khối hành động của vòng (Hoàn thành/Hoàn tác, Đặt lịch, Đậu/Rớt vòng cuối) nằm ngay dưới.
  - **Phải "DỰ ĐOÁN CỦA AI"**: StagePredictions — khối tint "Tiêu chí thắng" + câu hỏi theo badge loại + mẫu STAR + dòng note nguồn: "Dự đoán do AI sinh theo JD và hồ sơ — vòng thật có thể khác" (brand honest ADR-005, không để dự đoán đọc như sự thật).
- Label cột 11px uppercase (không eyebrow spam — 2 nhãn phân loại thật của 2 khối cạnh nhau); thang chữ 11/13/15/22 giữ. Vòng tự thêm (không stage) chỉ có cột trái.
- Component: CoachPlaybook.tsx xuất PrepSteps + StagePredictions (thay StageDetail); logic/handlers không đổi.

**Kiểm chứng:** tsc + vitest 513 pass + build; smoke island compile (dev :4399); user duyệt trực tiếp :4321 (HMR).

## ADR-174 — 2026-11-01 — accepted — Siết gọn layout + motion cho stepper vòng — refine ADR-172/173 theo yêu cầu "gọn lại + animation động cho phần stepper"

**Bối cảnh:** chủ project yêu cầu layout gọn hơn và stepper có animation động. Điểm phình: header panel 3 tầng (eyebrow "VÒNG n/N" riêng dòng + tiêu đề + timeline), hàng nav "Vòng trước/Vòng sau" riêng chiếm ~60px CUỐI panel (mobile phải cuộn qua toàn bộ STAR mới tới nút chuyển vòng), score pill riêng một ô trong cluster nút header trang, spacing panel xốp.

**Quyết định (gọn):**
- Header panel GỘP: mono "VÒNG n/N" nằm cùng baseline với tiêu đề 15px (một dòng, wrap tự nhiên); timeline giữ dòng riêng.
- Nút ‹ › chuyển vòng DỜI LÊN cạnh tiêu đề (icon ghost 28px, focus handoff giữ như ADR-172); BỎ hàng nav dưới panel.
- Score pill dời vào hàng chips dưới tên việc (cạnh 0/5 + stamps) — score là thuộc tính của việc; cluster nút phải chỉ còn CV + Apply.
- Siết spacing: goal mt-3→mt-2, khối 2 cột mt-4→mt-3 + py-4→py-3.5.

**Quyết định (motion — `motion/react` v14, MotionConfig reducedMotion="user" + motion-safe cho CSS):**
- Panel nội dung chuyển vòng: AnimatePresence mode="wait" (initial={false} — không animate lần đầu), slide-x 16px + fade theo HƯỚNG chuyển (state roundDir set trong selectRound; tới = slide trái→phải… vào từ phải, lùi vào từ trái), 160ms ease-out.
- Tile đang chọn: pop scale 0.7→1.1→1 (keyframes `round-pop` trong global.css, 240ms, `motion-safe:`).
- Mũi tên connector giữa các tile chuyển màu theo tiến độ (trail): arrow TRƯỚC vòng đang chọn đậm hơn (/50 vs /25, transition-colors 300ms).

**Hệ quả:** chuyển vòng nhanh hơn (nút ngay đầu panel), panel ngắn hơn ~80px mobile; motion chỉ transform/opacity nên không reflow; người bật giảm chuyển động (prefers-reduced-motion) thấy đổi nội dung tức thì không slide.

**Kiểm chứng:** tsc pass, build pass, 80 vitest llm xanh, smoke 200 + chuỗi mới có trong bundle (round-pop, reducedMotion, title "Vòng sau").

## ADR-175 — 2026-11-01 — accepted — Hành động vòng rõ ràng + trạng thái ĐÃ XONG hiển thị xanh — refine phần hành động của ADR-173

**Bối cảnh:** chủ project yêu cầu "design lại button cho rõ hơn, đã xong thì hiện màu xanh". Cũ: "Hoàn thành" chỉ là outline 11px mờ, khi xong thì nút đổi chữ thành "Hoàn tác" (ghost) — trạng thái hoàn thành không nhìn ra được, undo giấu trong cùng nút.

**Quyết định:**
- **Chưa xong**: "Hoàn thành" = CTA solid emerald (`bg-emerald-600`, h-8, 12px semibold) — hành động chính của vòng, màu báo trước kết quả sau khi bấm.
- **ĐÃ XONG**: chip tĩnh xanh "✓ Đã xong" (cùng spec solid emerald, không phải nút) + nút "Hoàn tác" ghost tách riêng — trạng thái nhìn ngay được, undo vẫn 1 cú bấm nhưng không ngụy trang thành hành động chính.
- "Đậu — nhận offer" vòng cuối: outline → **solid emerald** (đồng bộ ngôn ngữ "thắng/hoàn tất = xanh" với chip Đã xong + tile Đậu của bar); "Rớt" giữ outline đỏ.
- Eyebrow "VÒNG x/N · ĐÃ XONG": suffix "đã xong" nhuộm emerald-600/400 theo.
- "Đặt lịch" giữ ghost, nâng h-8/12px cho thẳng hàng.

**Kiểm chứng:** tsc pass, build pass, 80 vitest llm xanh, smoke 200, chuỗi "Đã xong" có trong bundle.

## ADR-176 — 2026-11-01 — accepted — Overview redesign Editorial SaaS: header rule-line + stat strip hairline + khối ink hoàn thiện hồ sơ + opportunity feature item + activity feed — supersedes ADR-116 trên riêng trang /overview

**Bối cảnh:** spec của chủ project: trang /overview quá basic (card cùng kiểu, viền lặp, typography phẳng) — muốn Editorial SaaS: art direction riêng, composition có chủ đích, không dashboard template; chỉ trang này, không lan app.

**Quyết định:**
- **Header editorial**: meta line mono (thứ/ngày + #RF-id) → H1 lớn 34px + 1 câu mô tả thật → CTA (Ví outline + Đối chiếu solid) → **rule line 2px foreground** (dấu ấn biên tập). Bỏ "Xin chào {tên}" dạng chào hỏi.
- **Stat strip**: 4 số liệu chính (giấy tờ ví, lượt đối chiếu — đếm THẬT bằng COUNT, fit cao nhất, CV) trong 1 dải border-y, phân cách hairline dọc — không card, không icon tile; 2 cột mobile / 4 desktop.
- **Profile completeness = khối ink** `rounded-2xl bg-foreground text-background` (điểm nhấn thị giác duy nhất của trang, sticky desktop): % hoàn thiện mono 46-52px (từ 7 nhóm ví WALLET_SECTIONS), progress trắng, trạng thái readiness (emerald/amber trên nền ink), checklist nhóm còn thiếu (desktop rows link /wallet/{slug}, mobile inline links "·"), CTA trắng full-width; state "đủ 7 nhóm" có nhánh riêng.
- **Opportunity intelligence (diện tích lớn nhất, KHÔNG card)**: section head + counter "top n / N đối chiếu"; **feature item** = match cao nhất — rule line 2px trên, "ĐỀ XUẤT HÀNG ĐẦU", title 19-22px, meta (công ty · Remote/location · budget), score mono 34-40px phải, skill bar matched/total (đọc matched_skills_json/missing_skills_json THẬT), "Còn thiếu: skill1, skill2 +N khác" (amber text, không badge-box), CTA "Xem phân tích đầy đủ"; **compact rows 02-05**: rank mono + title + meta + score + micro-bar, hairline divide. Empty match → nhánh CTA đối chiếu.
- **Recent activity (mới, data thật)**: UNION matches + job_applications (chưa dismiss) + application_events — icon tròn tint theo loại (indigo Gauge / emerald Briefcase / amber CalendarClock), action bold + tên việc + thời gian tương đối mono, hairline divide, không card; empty có nhánh.
- Mobile: 1 cột theo thứ tự header → stats → ink (compact, links inline) → feature → rows → activity; không horizontal scroll; điểm số activity ẩn < sm tránh cắt.
- Giữ nguyên: href các hành động (/dashboard, /wallet, /profiles), logic SSR, không React island mới, không dependency mới; mọi state tính ở frontmatter (constraint #13).

**Kiểm chứng:** tsc + build + 513 vitest; SSR đủ section (progressbar 100% hồ sơ / 67% kỹ năng); 5 viewport 1440/1024/768/390/360: scrollWidth == clientWidth (không overflow ngang); ảnh 1440 + 390 đạt composition editorial, không chồng lấn/cắt chữ.

## ADR-177 — 2026-11-01 — accepted — Landing page chuyển sang EDITORIAL HERO CONCEPT (kem #F4F1EC + Playfair serif + 3 tờ CV HTML/CSS) — supersedes composition dashboard của ADR-152

**Bối cảnh:** chủ project gửi mockup Figma "VIECNHANHAI — Editorial Hero Concept" và yêu cầu sửa landing theo đúng đó. Mockup ADR-152 rev 2 (hero dashboard SaaS: mock app + card Match Score + card Chúc mừng) bị thay: hướng editorial — nền kem ấm, typography serif lớn, resume mockups là "nhân vật chính" (không phải dashboard giả), accent tím restrained, không gradient/halo/card grid. Yêu cầu kèm: CV mockup phải dựng bằng HTML/CSS thật (cấm ảnh AI chữ nhòe), không số liệu/testimonial bịa, nhân vật CV hư cấu có ghi chú.

**Quyết định:**
- **Bảng màu landing (fixed-light, bỏ dark mode cho trang này):** nền kem `#F4F1EC`, mực `#1A1815`, hairline mực/10–/12, accent tím `#4318E0` (hover `#3713B4`) là màu duy nhất; panel CTA cuối mực đen; band 4 trụ cột kem đậm `#EFEBE1`.
- **Font:** thêm `@fontsource/playfair-display` (400/600/700/800 + italic, self-host CSP-safe như Be Vietnam Pro, subset tiếng Việt) → token `--font-serif`; serif chỉ dùng cho headline/tên CV/quote/số bước, body vẫn Be Vietnam Pro + JetBrains Mono cho micro-label.
- **Hero:** trái = badge outline tím, H1 serif "CV tốt. Cơ hội lớn." ("lớn." italic tím), CTA tím + link gạch chân "Xem mẫu CV", hàng nguồn việc (thay social-proof "1 triệu ứng viên" của mockup bằng 4 nguồn ĐÚNG THẬT), signature caps 2 dòng; phải = **3 tờ CV chồng lớp dựng thuần HTML/CSS** (tím "Good people — better opportunities" → than "Trần Đức Minh · PM" → trắng "Nguyễn Minh Anh · Marketing"), xoay −6°/3°/4.5°, trang trí editorial (label "01 / CV CỦA BẠN", hairline dọc, crop marks). Sheet dùng **container query cqw** cho mọi font-size → co giãn fluid theo chiều rộng, mobile tự nhỏ không cần JS.
- **Section mới "Bộ sưu tập mẫu"** (`#mau-cv`): 3 thumb mini-CV (classic/midnight/violet-sidebar) minh hoạ thông điệp THẬT "cùng một Ví — ba bản CV đúng việc" (đúng tính năng tailor per-job); nhân vật hư cấu + hairline thay chữ giả.
- **4 trụ cột:** bỏ card grid 4 màu → 4 cột ngăn hairline (divide-x), số thứ tự mono tím.
- **Quy trình:** vòng tròn số serif italic (dashed inner ring) + connector hairline từng đoạn `li:not(:last-child)::before` (bỏ rail chạy hết ol — hết đuôi thừa dưới vòng cuối).
- Giữ nguyên: logic auth (`?auth_error=`, redirect user về /overview), copy sản phẩm thật từ ADR-060/044/152, nút/CTA đều trỏ /login, reveal-on-scroll tự viết + reduced-motion.

**Hệ quả:**
- Landing không còn dark mode (editorial kem cố định — `color-scheme: light`); app bên trong không đổi.
- Việc chụp smoke headless phải dùng `--force-prefers-reduced-motion` nếu không animation reveal làm screenshot nhòe (giá trị ghi nhớ cho các trang dùng data-reveal).
- Vision-reviewer hay hallucinate micro-text (đọc bậy nhãn 9–10px) — chỉ tin nhận định hình học, chữ thì đối chiếu DOM.

**Kiểm chứng:** build pass, smoke 200 (dev port riêng 4399), screenshot desktop 1440 + mobile 390 qua google-chrome headless — accept pass toàn bộ section sau 2 vòng fix (nav mobile bỏ link Đăng nhập <sm, timeline connector, quote đáy tờ trắng, cỡ micro-caps 9.5→10px).

## ADR-178 — 2026-11-01 — accepted — Xóa hẳn tab bar đáy mobile (app-mobile-nav) khỏi Base layout toàn app — điều hướng mobile qua nút menu ☰ header — supersedes phần "nav mobile = tab bar" của ADR-126/129 và cơ chế ẩn từng trang (board, /overview)

**Bối cảnh:** sau khi yêu cầu ẩn tab bar trên board rồi trên /overview, chủ project ra lệnh "xóa toàn bộ trên toàn bộ project element này" (đang thấy lại trên /profiles).

**Quyết định:**
- `Base.astro`: xóa block `<nav class="app-mobile-nav">` (4 mục Tổng quan/Ví/Ứng tuyển/CV + badge); giữ `MOBILE_NAV_ITEMS` ở frontmatter — vẫn nuôi chip tên khu vực trên header mobile (pageLabel) + active matching. Mobile điều hướng qua nút ☰ header (menu đầy đủ).
- `main` padding đáy mobile giảm `pb-[calc(5.5rem+safe-area)]` → `pb-[calc(2rem+safe-area)]` (5.5rem vốn chừa tab bar); desktop lg:pb-10 giữ nguyên.
- Dọn rule chết: /overview bỏ style ẩn nav + marker class (commit trước); board.astro bỏ selector `display:none` cho `.app-footer, .app-mobile-nav` (cả 2 element giờ không còn), giữ rule full-bleed padding.
- KHÔNG đụng: global.css (rule print `.app-mobile-nav` vô hại — và file đang có WIP session song song); AdminLayout giữ nav mobile riêng của console /admin (layout khác, đối tượng khác); tab bar TRONG /settings (ADR-126/127) là nav cấp 2 của settings, không phải element này.

**Kiểm chứng:** tsc + build + 513 vitest; SSR 5 trang (overview/profiles/wallet/dashboard/security) không còn element nav đáy (chuỗi `app-mobile-nav` còn duy nhất trong rule print global.css); IAB 390px /profiles: navExists=false, padding đáy 32px, nút ☰ còn, không overflow.

## ADR-179 — 2026-11-01 — accepted — MỘT font duy nhất toàn project: Be Vietnam Pro (bỏ JetBrains Mono + Playfair Display + system font trên CV tailored) — supersedes quy tắc font của ADR-066/067 và phần serif của ADR-177

**Bối cảnh:** chủ project hỏi "set font toàn bộ project thành Be Vietnam Pro chưa — toàn bộ, không ngoại lệ thứ gì". Kiểm tra thực tế: UI app đã là Be Vietnam Pro (ADR-066) nhưng còn (1) JetBrains Mono cho mã/số ở 44 file, (2) Playfair Display serif trên landing (ADR-177), (3) **2 chỗ lệch chuẩn không chủ đích**: CV tailored A4 (`CvDocument.tsx` + `cv/[id].astro`) dùng system font stack `-apple-system, 'Segoe UI', Roboto...` và khai báo `'Space Mono'` mà KHÔNG load font đó (rơi về monospace hệ thống — bản CV cốt lõi render khác nhau mỗi máy). User chọn phương án "100% Be Vietnam Pro tuyệt đối".

**Quyết định:**
- `--font-mono` và `--font-serif` trong `@theme` **map về `'Be Vietnam Pro'`** — giữ tên token để 44 file dùng class `font-mono`/`font-serif` không phải sửa markup (kể cả file đang bị session khác giữ như ApplicationBoard.tsx). Class `font-mono` từ nay KHÔNG còn nghĩa "monospace".
- Gỡ `@fontsource-variable/jetbrains-mono` + `@fontsource/playfair-display` khỏi dependencies; BVP thêm weight 800 + italic (400/600/700/800) cho headline landing.
- CV tailored (dialog board + trang preview): bỏ system stack + Space Mono → `'Be Vietnam Pro', ui-sans-serif, sans-serif`; tiêu đề section CV (cũ mono) giờ cũng BVP uppercase letter-spacing.
- Landing ADR-177 giữ ngôn ngữ editorial (kem/tím/serif-style layout) nhưng headline/tên/quote đổi sang BVP đậm + italic BVP.
- `tabular-nums` giữ nguyên class — chỉ hiệu lực nếu BVP hỗ trợ OpenType tnum, không đảm bảo cột số thẳng tuyệt đối như mono thật.

**Hệ quả:** mọi chữ trên mọi bề mặt (app UI, landing, CV in A4, PDF xuất browser) một font duy nhất, cross-platform đồng nhất (hết cảnh CV render Arial trên Windows). Đánh đổi: mất tương phản typography mono/sans (ADR-066 thiết kế ban đầu) và chất serif editorial của landing — chủ project chấp nhận bằng lời "không ngoại trừ thứ gì".

**Kiểm chứng:** build pass, grep dist không còn Playfair/Space Mono/JetBrains, screenshot landing sau đổi font.

## ADR-221 — 2026-11-01 — accepted — Overview Editorial SaaS rev 2: hero headline kể chuyện theo dữ liệu thật + gauge SVG bán nguyệt, feature tạp chí với dot-matrix điểm, cột phụ phân cấp bằng khoảng trắng — supersedes composition của ADR-176 (bị chủ project chê "vẫn dashboard KPI")

**Bối cảnh:** rev ADR-176 vẫn bị nhận là dashboard thống kê cơ bản (title + rule + KPI strip + list chữ + card ink chứa %). Chủ project yêu cầu redesign composition thật sự: hero visual, bất đối xứng, nhiều hình thức trình bày dữ liệu, premium.

**Quyết định (thay đổi composition, không phải CSS tweak):**
- **Hero editorial**: headline 34→52px KỂ CHUYỆN THEO TRẠNG THÁT THẬT (3 nhánh: chưa có ví / đủ 7 nhóm / còn N nhóm trống — cụm accent tím), eyebrow mono ngày thu gọn, CTA ngay dưới headline. Bỏ rule-line 2px và stat strip KPI ngang.
- **Gauge SVG bán nguyệt** (cung nền mờ + cung tím dash theo %, số % mono bên trong) nằm TRẦN trên canvas thay card ink — graphic thật làm điểm nhấn; trạng thái (đủ/missing links amber) + micro-stats 2×2 mono (giữ đủ 4 số liệu cũ, hạ cấp) ôm quanh gauge.
- **Feature opportunity kiểu tạp chí**: kicker "CƠ HỘI HÀNG ĐẦU" + hairline co giãn, tiêu đề 22-27px, điểm 44-56px mono (emerald khi ≥70) + **dot-matrix 10 chấm** (1 chấm = 10 điểm — infographic thay bar), skill bar + "Còn thiếu …" amber, CTA text-link có arrow translate. Chiếm 8/12 cột.
- **"Tiếp theo" = cột 4/12** với DUY NHẤT border trái, mỗi mục phân cấp bằng khoảng trắng (không divider từng dòng), rank mono mờ + tick bar 3px + điểm phải.
- **Activity** mảnh cuối trang: label cột trái + feed gap-3 không divider.
- Divider chỉ còn 3 chỗ có chủ đích (sau hero, trước spread, trước activity). Empty/no-profile/no-match giữ đủ nhánh. Mobile: gauge 150px cạnh trạng thái, micro-stats ẩn < lg, missing links inline.

**Kiểm chứng:** tsc + build + 513 vitest; 5 viewport 1440/1024/768/390/360 không overflow ngang; ảnh 1440 + 390: hero editorial đạt, feature là tâm thị giác, cột phụ không cạnh tranh, không lỗi chồng/cắt.

## ADR-180 — 2026-11-03 — accepted — Batch fix UX audit end-user 11-03: chuyển cột board trên trang chi tiết (mobile), CTA "Sẽ ứng tuyển" ở job detail, /jobs kho việc làm (supersedes phần listing của ADR-044), chuẩn hoá hiển thị dữ liệu job + gộp tin trùng ở queue, nav "CV đã tạo"

**Bối cảnh:** audit UX đóng vai người dùng cuối toàn flow (browser thật, mobile 390px + desktop 1280px) — không có P0, nhưng 4 P1 + nhiều P2 làm giảm khả năng hoàn thành việc: (1) mobile KHÔNG thể chuyển thẻ board giữa các cột (HTML5 DnD chết trên touch, nút ⇄ đã gỡ ADR-165, trang chi tiết chưa có thay thế), (2) /jobs/[id] không có CTA ứng tuyển — đọc JD xong phải quay lại queue, (3) dữ liệu job gây nhiễu: cùng vị trí Lemon.io ingest từ Remotive + RemoteOK thành 2 hàng queue/2 thẻ board 2 điểm khác nhau, budget 0 hiển thị "0 US$", skill chip nguyên văn lowercase lẫn hoa, (4) menu "CV đã lưu" trỏ /profiles legacy trong khi CV tailored nằm ở /wallet?tab=cv.

**Quyết định:**
- **Board mobile**: GET /api/applications/:id trả thêm `application.columnId` + `columns`; ApplyBriefPage có hàng chips "Cột" (role=group, aria-pressed) PATCH moveApplication optimistic + rollback. Desktop giữ nguyên kéo-thả.
- **Job detail CTA**: /jobs/[id] thêm nút "Sẽ ứng tuyển — đưa lên bảng theo dõi" (POST /api/applications action=shortlist → /dashboard/board?new=, cùng contract queue); đã có application → nút outline "Đang theo dõi — mở lộ trình ứng tuyển" link /dashboard/board/[id]. Nút Tạo CV hạ xuống outline khi chưa ứng tuyển (một primary CTA duy nhất).
- **/jobs listing trở lại** (supersedes quyết định "redirect /dashboard" của ADR-044 — user vẫn phải đăng nhập + onboarded): SSR thuần 100 tin mới nhất chưa hết hạn, link sang /jobs/[id] (khối match tự ẩn khi chưa đối chiếu). Lối vào: link "Kho việc làm" cạnh đếm queue (span riêng — JS search ghi đè textContent của #todo-count cũ).
- **Chuẩn hoá hiển thị**: formatBudget coi min/max ≤ 0 là KHÔNG có (hết "0 US$"); formatSkillLabel viết hoa chữ đầu mỗi từ thuần lowercase ("react native"→"React Native", giữ nguyên iOS/AWS/node.js→Node.js) — áp ở queue + job detail + overview, dữ liệu matches JSON giữ nguyên; chips skill gửi nhãn đã chuẩn hoá vào ví.
- **Gộp tin trùng ở queue (display-level)**: nhóm theo company+title chuẩn hoá (bỏ -/·, lowercase, collapse space), giữ bản điểm cao, ghi chú "N tin trùng tên từ nhiều nguồn — đã gộp". KHÔNG làm ingest-level fingerprint dedup: heuristic company+title có rủi ro gộp nhầm tin THẬT khác nhau (cặp Askable cùng tên nhưng budget 1.000 vs 10.000 US$ là 2 tin khác nhau) — nếu muốn dedup ở nguồn, mở ADR riêng chốt heuristic với owner.
- **Nav**: "CV đã lưu" → "CV đã tạo" trỏ /wallet/cv (MobileNav + NavUser; /profiles giữ nguyên cho link cũ).
- **P2 kèm theo**: addedAgoLabel trả chuỗi hoàn chỉnh ("Vừa thêm" / "Đã thêm N phút trước" — hết "Đã thêm vừa thêm"); ScheduleCalendar panel title h1→h2 (trang đã có h1 sr-only); overview "Xem phân tích đầy đủ" + hàng "Tiếp theo" deep-link /jobs/[id] thay vì /dashboard; preview CV A4 có zoom −/+ (CSS zoom, 60–180%, print reset 100%); bỏ nhãn font stale "NOTO SANS VIETNAMESE" (font thật là Be Vietnam Pro theo ADR-179).
- **Không làm** (ghi nhận chủ đích): aria-label cho hidden input của Radix Checkbox (artifact nội bộ Radix, control có nhãn ngay trên); nút ⇄ trên thẻ board KHÔNG đặt lại (ADR-165, chủ project đã gỡ 2 lần).

**Hệ quả:** mobile hoàn thành được vòng đời ứng tuyển end-to-end không cần desktop; người dùng quyết định ứng tuyển ngay nơi đọc JD. Gộp tin trùng chỉ ở lớp hiển thị queue — board/matches giữ nguyên mọi bản ghi (user tự xoá thẻ trùng thủ công). GET /api/applications/:id thêm trường — client cũ không break (chỉ thêm field).

**Kiểm chứng:** tsc + build + 513 vitest pass; walkthrough browser mobile 390px + desktop (xem commit này kèm smoke log trong hội thoại).

## ADR-181 — 2026-11-07 — accepted — Tách kho việc làm 2 tab Freelance | Full-time: thêm cột employment_type + category vào jobs (migration 0020), matching KHÔNG lọc theo loại

**Bối cảnh:** app định vị "đối chiếu CV với việc làm freelance" nhưng 62 job trong DB ~95% là tin full-time remote (remoteok/remotive — nguồn freelance thật freelancer/vlance chưa chạy được: freelancer cần OAuth secrets, vlance bị WAF). Bảng `jobs` không có cột nào phân biệt loại hình hay ngành — tín hiệu duy nhất là `source`. Data thực tế đa ngành (~28% IT/dev, còn lại sales/support/PM/design/finance/ops) trong khi occupation tree Career Intel chỉ có Software Engineer. Remotive trả sẵn `job_type` + `category` nhưng adapter cũ drop cả hai.

**Quyết định:**
- **Migration 0020 (additive):** `jobs.employment_type` (`freelance` | `full_time` | `contract` | `part_time`) + `jobs.category` (11 bucket: software, ai_data, design, marketing, sales, support, finance, writing, ops_admin, product_pm, other) + 2 composite index (employment/category, expired_at, fetched_at DESC). **Index chỉ là dự phòng** — query tab dùng `WHERE employment_type IN (...)` trên cột đầu nên mất lợi thế `fetched_at DESC` của composite; giữ lại cho filter category đơn lẻ/query admin. **Không rollback** — SQLite cũ không có DROP COLUMN, cột additive: bỏ khỏi code là đủ.
- **Backfill idempotent** (`WHERE ... IS NULL`): employment_type bằng **MỘT câu UPDATE** CASE ưu tiên freelance > contract > full_time cho remoteok/remotive (LIKE cụ thể: `%freelance%`, `%contractor%`, `%contract role|position|basis|work%` — **không dùng `%contract%` trơn** vì "Contract Manager"/"Contracts Specialist" là full-time). SQL LIKE không có ranh giới từ nên có thể lệch nhẹ so với regex TS (`\b`) trong `src/ingest/category.ts` (vd "Subcontractor" khớp LIKE nhưng không khớp regex) — chấp nhận. Category: remotive map từ slug còn sót trong URL (`/remote-jobs/<slug>/`), remoteok map từ tags trong skills_json; **chốt slug/tag thực tế bằng SELECT DISTINCT trên DB trước khi viết**. Sau cùng `UPDATE ... SET category='other'` cho sót. Verify prod sau này: `SELECT COUNT(*) FROM jobs WHERE category IS NULL AND source IN ('remoteok','remotive')` kỳ vọng 0 (local 11-07: 62/62 đã điền).
- **Thứ tự ưu tiên category** (khi 1 job khớp nhiều tín hiệu — bucket hẹp/đặc thù trước bucket rộng): **ai_data > software > design > marketing > sales > support > finance > writing > ops_admin > product_pm**. Lý do ai_data trước software: tag "dev" rất phổ biến sẽ nuốt job AI/Data nếu software đứng trước; job software thuần hiếm khi mang tag AI.
- **Adapters:** remotive map thẳng `job_type` + `category` (nguồn duy nhất có sẵn 2 tín hiệu; thiếu tín hiệu → undefined, không ghi đè); remoteok đoán employment từ title (regex dùng chung `classifyEmploymentType`) + category từ tags+title (`guessCategoryFromText` — match `\b` nguyên vẹn, tránh "build" khớp "ui"); freelancer/vlance = `freelance` (sàn gig) + đoán category từ title/jobs[]; manual thêm 2 cột tùy chọn, **không điền employment_type → mặc định `full_time`**, category không đoán.
- **Upsert COALESCE:** `ON CONFLICT DO UPDATE SET employment_type = COALESCE(excluded.employment_type, jobs.employment_type), category = COALESCE(excluded.category, jobs.category)` — sync lại khi adapter không đoán được KHÔNG ghi đè giá trị đã backfill bằng NULL/'other'.
- **UI /jobs:** 2 tab SSR "Freelance" | "Full-time" (mặc định **fulltime** — tab có data, tránh tab rỗng). Tab fulltime nhận cả `employment_type IS NULL` (tin cũ trước migration/manual); tab freelance = `IN ('freelance','contract')` — **gộp contract vào tab Freelance vì hình thức ngắn hạn, gần nhu cầu freelance**. Params thống nhất `tab=fulltime|freelance` + `category=<bucket>`; giá trị lạ → bỏ qua filter, không 500. Chips ngành đếm bằng **1 query GROUP BY** (không 11 query), chỉ hiện bucket ≥1 tin trong tab, chuyển chip giữ nguyên tab, chip NULL → ẩn. Tab Freelance rỗng có empty state + link sang Full-time.
- **Matching KHÔNG đổi:** prefilter + LLM match vẫn quét cả 2 loại (chỉ thêm chip employment trên queue/overview/job detail). Không tốn thêm LLM calls, không đổi schema matches.
- **Copy trung tính:** landing/meta/profiles/MCP tools bỏ gán cứng "việc làm freelance" → "việc làm freelance lẫn full-time"; prompt match "IT/freelance"→"IT", roadmap "người tìm việc freelance"→"người tìm việc". KHÔNG đụng intent `freelance_active` của Career Intel (là ý định user, không phải loại tin).
- **MCP list_jobs** thêm filter tùy chọn `employmentType` (enum, sai giá trị bỏ qua); **/admin/jobs** thêm 2 dropdown employment_type + category.

**Hệ quả:** kho việc làm có 2 nhánh rõ ràng khớp cả positioning lẫn data thật; tin Remotive "freelance" không còn rơi nhầm tab. Giới hạn: tab chỉ phân theo employment_type — tin category NULL (manual cũ) chỉ hiện ở tab Full-time (hợp lý vì manual là tin chính chủ); nguồn mới sau này phải map employment_type/category hoặc chấp nhận rơi tab Full-time + 'other'. Giá `fulltime` param và mặc định tab dễ flip nếu sau này nguồn freelance chạy đều.

**Kiểm chứng:** 533 vitest pass (thêm category.test 14 case + COALESCE + adapter/manual), build pass; migrate local + verify SQL (COUNT NULL = 0 với remoteok/remotive); sync lại 2 lần liên tiếp không mất backfill (COALESCE); curl smoke 6 nhánh /jobs không 500.

## ADR-182 — 2026-11-07 — accepted — Đổi tên brand RESUFORGE → VIECNHANHAI + chốt domain go-to-market viecnhanhai.com (kế hoạch cutover ở docs/runbook-domain-migration.md, CHƯA thực thi)

**Bối cảnh:** brand RESUFORGE (116 chỗ / 50 file trong `src/`, 8 file docs, email, MCP connector name) không đọc được nghĩa tiếng Việt và không khớp định hướng go-to-market thị trường Việt Nam sắp tới. Domain hiện tại của production là `*.workers.dev`, staging là `app.khoa.engineer` — domain cá nhân, không phù hợp GTM. Repo chưa có bề mặt SEO nào (robots/sitemap/canonical/OG).

**Quyết định:**
- **Wordmark VIECNHANHAI** (viết hoa, không dấu — owner chốt 11-07 giữa 3 phương án VIECNHANHAI / ViecNhanhAI / "Việc Nhanh AI"). Tagline landing "CV tốt. Cơ hội lớn." giữ nguyên. Logo "katana bolt" (SVG path) giữ nguyên — chỉ đổi `<title>` accessibility trong `public/logo.svg` / `logo-mark.svg`.
- **Replace cơ học** toàn bộ `RESUFORGE` → `VIECNHANHAI` và slug `resuforge` → `viecnhanhai` (UI, email subject+template, GitHub User-Agent, MCP `CONNECTOR_NAME` + slug config cursor/JSON + `serverInfo.name` = `viecnhanhai-mcp`, test fixtures, `.dev.vars.example`, docs). Không tạo hằng số BRAND_NAME — codebase dùng literal, giữ khớp convention.
- **Tên nội bộ KHÔNG đổi:** `CV-Match` (repo/package/docs) và tài nguyên hạ tầng `cvmatch-*` (D1, R2, worker names) — chỉ là codename dự án, đổi sẽ vỡ infra.
- **Domain GTM: `viecnhanhai.com`** (owner chốt giữa .com/.vn/.ai): production = apex + www redirect (301), MCP = `mcp.viecnhanhai.com`; staging giữ `app.khoa.engineer` / `mcp.khoa.engineer`; **không đụng** `llm.khoa.engineer` (gateway riêng, base URL trong secrets). Kế hoạch cutover chi tiết từng bước + bảng kiểm file:line nằm ở **`docs/runbook-domain-migration.md`** — CHƯA thực thi; mọi thao tác production phải owner ra lệnh (Hard constraint #14).
- **Chấp nhận đằng sau cutover:** passkey cũ gãy (rpID gắn hostname tại thời điểm đăng ký), mọi user phải đăng nhập lại (cookie host-only), MCP connector user cài lại endpoint mới.
- **Bổ sung 11-07 (cùng ngày, chỉnh 2 lượt theo phản hồi owner):** wordmark hiển thị dạng **"Việc Nhanh" + "AI" tách hai phần** — phần base tiếng Việt có dấu giữ màu nền chữ hiện có; đuôi "AI" **to hơn (1.25em), extrabold**, màu accent: landing `#4318E0`, app/admin `text-primary` (indigo #4f46e5, dark #c3c0ff), aside đen trang login `#c3c0ff` — áp dụng 11 chỗ wordmark (header+footer landing, sidebar + topbar mobile Base, AuthScreen, login aside, MobileNav drawer, AdminLayout sidebar/topbar/footer, AdminMobileNav); breadcrumb, copy văn xuôi, © line, CV sheet, email, `<title>`/meta giữ nguyên dạng plain **VIECNHANHAI** (tên ASCII khớp domain viecnhanhai.com; hiển thị brand = tiếng Việt, định danh = ASCII). Sửa kèm monogram "RF" (sót chữ cái đầu RESUFORGE) trong MobileNav drawer → "VN". Wordmark được gói vào component tái sử dụng `src/components/BrandChip.astro` (chip pill: wordmark + stamp tùy chọn + logo tùy chọn) — topbar Base/AdminLayout và header trang công khai /privacy đều dùng component này; đổi brand về sau sửa 1 chỗ.

**Hệ quả:** docs/UI hiển thị brand nhất quán mới; còn tồn tại sự lệch tên product (VIECNHANHAI) vs codename repo (CV-Match) — có chủ ý. `AUTH_EMAIL_FROM` trên secrets Cloudflare vẫn giữ display name cũ tới lúc cutover (chỉ sửa được qua `wrangler secret put`, không nằm trong repo). Runbook domain là nguồn sự thật duy nhất cho cutover — cập nhật nó khi thực thi thay vì ghi đè quyết định này.

**Kiểm chứng:** 533 vitest pass (63 file — 4 file test cập nhật expectation: `email.test.ts`, `passkey.test.ts` (sample host → `staging.viecnhanhai.com`), `connect-links.test.ts`, `server.test.ts`); `npm run build` pass; grep `resuforge` case-insensitive = 0 trong `src/`, `public/`, `workers/`, `.dev.vars.example` và `dist/`; curl smoke dev: `/` title "VIECNHANHAI — CV tốt. Cơ hội lớn." + 8 chỗ brand, `/login` 5 chỗ brand mới / 0 chỗ cũ, `/jobs` 302 về tab như thiết kế ADR-181.

## ADR-183 — 2026-11-07 — accepted — Desktop (lg+) không bao giờ render trang /security: redirect sang deep-link /settings?popup=security mở sẵn popup Cài đặt ở mục Bảo mật (supersedes phần "mọi viewport" của ADR-130 đối với trang /security)

**Bối cảnh:** desktop thiết kế Bảo mật = popup Cài đặt 2 cột (ADR-071/115 — owner chốt "tab security ở desktop dạng popup"), nhưng trang `/security` (ADR-130) vẫn render full-page trên desktop khi gõ URL trực tiếp hoặc theo link cũ → 2 trải nghiệm trùng lặp cho cùng một tính năng. Server-side không biết viewport nên chặn phải ở client.

**Quyết định:**
- **`/security` client-redirect ở lg+** (1024px — mốc layout chuẩn repo): inline script `is:inline` đầu trang, `matchMedia('(min-width: 1024px)')` → redirect kèm `?popup=security`; đăng ký cả listener `change` để resize vắt qua mốc cũng tự redirect. `location.replace` để nút Back không dừng ở trang trung gian. Mobile (<lg) giữ nguyên trang như ADR-130. **Đích redirect = chính trang user vừa đến** (bản chỉnh 2 cùng ngày sau phản hồi "popup đè lên trang settings"): cùng-origin `document.referrer` → set param `popup=security` vào referrer URL giữ nguyên pathname/search/hash; không referrer (gõ URL lạnh) hoặc referrer hỏng → fallback `/overview?popup=security`. Đóng popup rơi về đúng ngữ cảnh cũ, KHÔNG bao giờ dính trang /settings full-page dưới popup. Guard thêm `ref.pathname !== location.pathname` (tránh tự redirect vòng vào chính /security).
- **Deep-link tổng quát `?popup=<section>`:** `SettingsDialog` thêm prop `initialSection?: SectionId` (export luôn type `SectionId`); `SidebarUserMenu` đọc param **đồng bộ lúc mount** (client island — init trong `useState` initializer, guard `mobile` → mobile không bao giờ tự mở modal theo ADR-127), popup mở sẵn ở mục đó, rồi `history.replaceState` xoá param (refresh không tự mở lại; không đụng param khác như `?tab=` của /settings).
- **Không sửa `UserNav.tsx` / `NavUser.tsx`**: rà lại phát hiện 2 component này là dead code (không được import ở bất kỳ đâu) — link `/security` của chúng không chạy trên thực tế.
- **`(bản chỉnh 2)` đích `/settings?popup=security` ban đầu bị loại** — popup đè lên trang /settings full-page trông như "page đè lên" (phản hồi owner); deep-link `?popup=<section>` vẫn dùng được trên MỌI URL khi cần.

**Hệ quả:** desktop không bao giờ thấy trang /security; mobile không đổi. Flash ≤1 frame (sidebar/header) trên desktop trước khi redirect — chấp nhận được vì inline script parser-blocking chạy trước khi slot content render. Sau này thêm mục mới vào popup chỉ cần thêm id vào guard của `readPopupSection()`.

**Kiểm chứng:** 533 vitest pass (63 file), `npm run build` pass; curl có session cookie → SSR `/security` chứa script redirect + nội dung trang (mobile vẫn dùng), `/settings?popup=security` 200 khi đã đăng nhập; redirect thực tế xác nhận bằng tay trên browser desktop (gõ /security → nhảy thẳng popup Bảo mật).

## ADR-184 — 2026-11-07 — accepted — Landing hero WORKFLOW-FIRST: hành trình 5 chặng (tin tuyển dụng → thư mời) làm nhân vật chính, tờ CV trắng thu nhỏ thành chặng phụ — supersedes phần "resume mockups là nhân vật chính" của ADR-177 và điểm tagline landing của ADR-182 (giữ palette editorial + BVP + cqw + không ảnh AI)

**Bối cảnh:** hero landing sau ADR-177 là CV-first toàn bộ (badge "Nền tảng tạo CV thông minh", H1 "CV tốt. Cơ hội lớn.", CTA "Bắt đầu tạo CV miễn phí", visual 3 tờ CV chiếm 7/12 cột), trong khi luồng giá trị thật của sản phẩm là cả hành trình tìm việc: Tìm việc (ADR-180/181 kho việc freelance + full-time) → Đối chiếu 0–100 → Gửi CV (ADR-028) → Phỏng vấn (Interview Coach ADR-163) → Thư mời (board ứng tuyển ADR-080/133). Chủ project yêu cầu (2026-11-07): hero phải kể workflow từ tìm kiếm việc làm đến phỏng vấn, tạo CV chỉ là bước phụ; review ý tưởng xong user chốt hướng "5 artifact dọc so le" + đồng bộ toàn trang + giữ tờ CV trắng làm chặng 03 + H1 "Từ tin tuyển dụng / đến thư mời."

**Quyết định:**
- **Hero copy:** badge "Nền tảng tìm việc thông minh"; H1 `Từ tin tuyển dụng<br />đến thư <em>mời.</em>` ("mời." italic tím #4318E0); subtext nhắc "freelance lẫn full-time" (ADR-181); CTA "Bắt đầu tìm việc miễn phí"; link phụ "Xem hành trình" → #quy-trinh; corner label "01 / HÀNH TRÌNH CỦA BẠN"; hàng nguồn đổi label "Đồng bộ việc làm freelance lẫn full-time từ 4 nguồn".
- **H1 cỡ chữ hạ còn 38/44/42/49px** (mobile/sm/lg/xl, cũ 44/56/58/64): "Từ tin tuyển dụng" dài 8.5em — đo bằng playwright, cỡ cũ wrap 3 dòng ở MỌI breakpoint.
- **Hero visual:** bỏ tờ tím + tờ than (xóa `cvDark` + CSS `.pu-*`/`.dk-*`/`.sheet-purple`/`.sheet-dark`), dựng `.jr-flow` = rail số dọc 01–05 (vòng số dashed-ring trùng ngôn ngữ `.ed-step`) nối hairline, 5 artifact so le dựng thuần HTML/CSS cqw như cũ: 01 job card giấy (fit 87/100 tím + chips "React ✓/TypeScript ✓"), 02 panel tím nhạt gap AWS → lộ trình (stamp "CHECKLIST TỰ SINH"), 03 **tờ CV trắng cũ thu nhỏ** (markup `cvWhite` + `.ws-*` giữ nguyên, ~42% trong `.jr-cv-side` flex:1) + caption tím "CV ĐÚNG JD · Xuất PDF trong 5 giây · chuẩn ATS", 04 thẻ mực phỏng vấn (tag #a5a0f7, quote dự đoán câu hỏi), 05 tem viền đậm + ring đứt nét "THƯ MỜI ✓ ĐÃ NHẬN". Footnote mở rộng "* Dữ liệu việc, nhân vật & nội dung minh hoạ là hư cấu." Gotcha: `.jr-cv-side` là flex item auto-width → con % bị indefinite (tờ CV co còn ~40% dự kiến) — phải `flex: 1; min-width: 0`.
- **Reorder section:** #quy-trinh lên vị trí 02 (border-y), mở rộng `steps` 3→5: thêm 04 "Vào vòng phỏng vấn" (tag LUYỆN CÙNG AI, info Interview Coach "KHÔNG BỊA ĐÁP ÁN") + 05 "Nhận thư mời" (tag BOARD ỨNG TUYỂN, info board "KHÔNG BỎ SÓT VÒNG NÀO"); bước 02 đổi tên "Tìm việc phù hợp" + body nhắc freelance/full-time; H2 "Năm chặng từ tin tuyển dụng đến thư mời." #mau-cv hạ xuống 03 (bỏ border — hairline giao cho hàng xóm kẻ), 4 trụ cột thành 04, CTA cuối 05 giữ số. Nav header swap "Cách hoạt động" trước "Mẫu CV".
- **Meta/tagline:** header tagline "Tìm việc tốt hơn cho một tương lai lớn hơn"; `<title>` "VIECNHANHAI — Từ tin tuyển dụng đến thư mời"; meta description thêm "luyện phỏng vấn cùng AI"; CTA cuối H2 "Cơ hội lớn bắt đầu từ bước tiếp theo."
- **Fix bug kèm theo:** block 4 trụ cột có `class:list(` thiếu `{` (render class vỡ từ trước — mắt thường đọc source rất dễ lọt) → sửa `class:list={[...]}`.

**Hệ quả:** landing không còn tagline "CV tốt. Cơ hội lớn." ở title/H1 (điểm tagline của ADR-182 superseded; brand VIECNHANHAI + wordmark "Việc Nhanh AI" giữ nguyên); ngôn ngữ editorial ADR-177 (kem #F4F1EC + mực + tím duy nhất + hairline + crop marks), một font BVP ADR-179, mockup HTML/CSS thật không ảnh AI, reveal script + auth logic giữ nguyên. H1 hero nhỏ hơn trước (~49px max) để giữ 2 dòng. Screenshot headless vẫn cần `--force-prefers-reduced-motion`.

**Kiểm chứng:** `npm run build` pass; 533 vitest pass (63 file); curl `/` grep đủ chuỗi mới (H1/CTA/eyebrow 02-04/Vào vòng phỏng vấn/Nhận thư mời) + 0 chuỗi cũ sót; playwright probe 3 viewport (390/1024/1440): H1 đúng 2 dòng, 5 artifact đủ, không tràn ngang, class pillars render `flex flex-col`/`lg:pl-6` đúng; analyze_image screenshot desktop PASS, mobile còn mỗi điểm gutter phải đã fix bằng `padding-right: 3cqw` cho `.jr-flow`.

## ADR-185 — 2026-11-07 — accepted — Toàn bộ menu cài đặt desktop = popup-only: /settings và /mcp cũng redirect ở lg+, mục "Kết nối AI" trong popup render đủ UI MCP (supersedes phần "desktop giữ nav trái + panel" của ADR-127; mở rộng ADR-183)

**Bối cảnh:** ADR-183 mới chỉ redirect /security; /settings và /mcp vẫn render full-page trên desktop khi gõ URL trực tiếp. Owner chốt (2026-11-07): "dạng page chỉ phù hợp cho mobile view" — desktop mọi mục trong menu user (Cài đặt, Kết nối MCP) phải là popup.

**Quyết định:**
- **Component chung `src/components/settings/DesktopPopupRedirect.astro`** (prop `section`): gói inline script ADR-183 (lg+ → redirect referrer-aware kèm `?popup=<section>`, fallback `/overview?popup=…`, listener resize, `location.replace`). `/security` chuyển dùng component; `/settings?tab=*` → `?popup=<tab>`; `/mcp` → `?popup=integrations`. Trang page vẫn SSR đầy đủ cho mobile (<lg).
- **Mục "Kết nối AI" trong popup nâng cấp từ RowLink → ĐỦ UI MCP** (điều kiện để desktop bỏ được trang /mcp — popup cũ chỉ là link, redirect sẽ bị loop): API mới `GET /api/mcp/overview` (session auth, trả `{enabled, endpoint, envNote, envNoteUrl, oauthClientNames, userId}`; flag `mcpEnabled` off → `{enabled:false}`; cross-env guard ADR-164 copy từ trang /mcp) + dialog fetch on-demand (cùng pattern `loadSecurity`) + segmented tabs 3 ô (Kết nối nhanh / Custom endpoint / Access tokens) render `ConnectPanel` / `CustomEndpoint` / `TokenManager` qua **React.lazy + Suspense** — 3 island này KHÔNG vào bundle khởi đầu của dialog (dialog `client:load` trên mọi trang); TokenManager tự fetch `/api/mcp/tokens` nên không cần props.
- **`SidebarUserMenu`:** `popupSection` thành state có setter + `openSettings(section|null)`; item "Kết nối MCP" desktop mở popup ở mục integrations (mobile giữ link `/mcp` — ADR-127); "Cài đặt" reset về null; `SettingsDialog` nhận `key={popupSection ?? 'root'}` để remount khi mở từ điểm vào khác nhau (initialSection có hiệu lực; điều hướng trong popup không bị remount). *(Chỉnh cuối ngày theo owner: bỏ hẳn nhóm nav "Tích hợp" khỏi sidebar `Base.astro` + drawer `MobileNav.tsx` — MCP chỉ còn vào từ menu user; tab bar mobile không đổi vì vốn derive không gồm /mcp; `PRIVATE_HREFS` giữ /mcp vì trang vẫn còn cho mobile.)*
- **Chấp nhận:** flash ≤1 frame trước redirect (client-side viewport detection); user land `/settings?popup=…` mà đóng popup sẽ thấy trang settings phía dưới (URL đã strip param, chỉ xảy ra khi referrer chính là /settings); mobile dialog full-screen (ADR-117) giờ cũng có UI MCP đầy đủ bên trong.
- **(bổ sung cùng ngày, bug thật owner báo "click Kết nối MCP thì popup biến mất"):** lazy chunk fail khiến popup mở ~1s rồi SỤP TOÀN BỘ island (không error boundary → React tháo cả root). Hai lớp lỗi: 504 "Outdated Optimize Dep" của Vite dev khi thêm dynamic import mới lúc server đang chạy (tự lành sau re-optimize/full-reload), và 404 chunk sau deploy mới — lớp sau là rủi ro production thật. **Fix: `ChunkErrorBoundary`** (class component, `getDerivedStateFromError`) bọc Suspense; **"Thử lại" = reload tài liệu kèm `?popup=integrations`** (tái dùng deep-link) thay vì tạo lại lazy — vì browser module-map ghi vĩnh viễn module fetch fail theo URL: playwright verify retry trong cùng tài liệu sinh **0 network request** (import bị short-circuit), chỉ reload mới import lại được. Gotcha playwright: block URL rồi unroute không đủ để test — module đã load ở page trước sẽ lấy từ cache; phải block TRƯỚC lần load đầu (fresh context) và count requestfailed để chứng minh short-circuit.

**Hệ quả:** desktop không còn bất kỳ trang cài đặt dạng page nào (settings/security/mcp đều popup); mobile giữ nguyên toàn bộ trang. Sau này thêm mục popup mới = thêm id vào `SectionId` + `readPopupSection()` guard + 1 dòng `<DesktopPopupRedirect>` trên trang tương ứng.

**Kiểm chứng:** `npm run build` pass; 533 vitest pass (63 file); curl có session: `/api/mcp/overview` trả `endpoint` mcp-staging + `envNote` cross-env đúng ADR-164; SSR `/security`, `/settings`, `/mcp` đều chứa script redirect; `UserNav.tsx`/`NavUser.tsx` xác nhận dead code (không import — ADR-183). Lưu ý numbering: ADR-184 do session song song dùng cho landing workflow-first cùng ngày — entry này mở số 185 sau khi re-check tail file.

## ADR-186 — 2026-11-07 — accepted — Đăng ký & quên mật khẩu xác minh bằng mã OTP 6 số nhập trong form, thay cho link email (supersedes phần cơ chế của ADR-016 — giữ bắt buộc xác minh trước khi đăng nhập, hash-only, single-use; mở rộng khóa email ADR-058 cho verify-otp/reset)

**Bối cảnh:** Luồng cũ (ADR-016): đăng ký → email chứa link → `GET /api/auth/email/verify?token=…` hiện trang confirm → bấm nút → POST tiêu thụ token → tạo session (đăng nhập luôn). Owner muốn bỏ bước rời app: bấm đăng ký → nhận mã OTP 6 số → nhập ngay trong form → hoàn tất đăng ký (vẫn tự đăng nhập như cũ). Quên mật khẩu (forgot/reset) chốt đổi cùng cơ chế mã OTP cho đồng bộ trải nghiệm email.

**Quyết định:**
- **Tái dùng bảng `auth_tokens`, KHÔNG migration**: purpose giữ `verify_email`/`reset_password` (CHECK constraint cũ); `token_hash = sha256("<userId>:<code>")` — user id trong hash để 2 user trùng mã không đụng PRIMARY KEY; D1 vẫn chỉ lưu hash, mã thô chỉ nằm trong email (ADR-016 giữ nguyên tinh thần). Mã 6 số từ `crypto.getRandomValues` (`newOtpCode` trong tokens.ts), TTL **10 phút**, 1 mã còn hiệu lực/user/purpose — gửi lại thì mã cũ chết ngay.
- **API** (`handleEmailAction`): action mới `verify-otp` (`{email, code, password, redirect}` → 200 + session + redirect như login, có sanitizeRedirect; 400 `invalid_code` GENERIC cho sai/hết hạn/replay/email lạ — không lộ lý do). `register` gửi mã (nhánh unverified-exist trở thành đường "Gửi lại mã"); `forgot` gửi mã purpose `reset_password`; `reset` đổi payload `{token, password}` → `{email, code, password}` (đổi mật khẩu + thu hồi mọi session như cũ).
- **verify-otp chốt mật khẩu theo người nhập đúng mã**: bước OTP gửi kèm password, `password_hash` cập nhật CÙNG batch tiêu thụ mã — kẻ đăng ký trước bằng email người khác (chưa xác minh) không giữ được mật khẩu của mình: chống chiếm trước tài khoản mà user thật không đọc được email.
- **Chống dò mã (mở rộng ADR-058):** bucket IP `verify-otp`/`reset` (10/8 lần/15 phút, `auth_rate_limits` như cũ) + bucket email `otp-fail:<email>` / `reset-fail:<email>` khóa 5 lần sai bất kể IP; gửi mã mới KHÔNG mở khóa sớm; reset xong gỡ cả `login-fail:<email>` (người quên mật khẩu thường vừa tự khóa, không bắt đợi thêm 15 phút).
- **Tombstone + link cũ:** `GET /api/auth/email/verify` giữ lại trả **410** + trang ADR-154 "Liên kết đã ngừng sử dụng" (link cũ trong hộp thư không rơi 404); POST gỡ hẳn. Link reset cũ `/login?mode=reset&token=…`: AuthScreen detect `token` param → vào bước forgot + banner "liên kết cũ không còn hiệu lực".
- **UI:** component mới `src/components/auth/OtpCodeInput.tsx` — 6 ô vẽ + **MỘT `<input>` thật trong suốt phủ lên cả hàng** (gõ/auto-advance/dán tự tách/autofill `one-time-code`/bàn phím ảo Android đều chạy tự nhiên vì browser chỉ thấy 1 ô; caret ghim cuối khớp lớp vẽ; vệt nháy animate-pulse ở ô đang chờ). Bước OTP đăng ký: đủ 6 số TỰ submit (sửa 1 số sau lỗi cũng tự gửi lại; nút disabled khi thiếu số). Reset form: bản đầu gộp mã + mật khẩu trong một màn — đổi thành 3 màn riêng ngay chiều cùng ngày (xem bullet bổ sung phía dưới). "Gửi lại mã" cooldown 60s client (server vẫn chặn 4 lần/15 phút). Sau lỗi ô giữ focus (`readOnly` thay `disabled` — disabled làm mất focus) và banner lỗi tự tắt khi bắt đầu sửa.
- **AUTH_BASE_URL hết được đọc**: email OTP không chứa link → `emailDelivery` chỉ cần `RESEND_API_KEY + AUTH_EMAIL_FROM`. Config trong `wrangler.jsonc`/`.dev.vars.example`/`src/testing/d1.ts` GIỮ NGUYÊN (biến dead — tránh đụng config/diff đang dùng chung session khác, xóa sau nếu cần). Resend vẫn bắt buộc đủ 2 biến đó trên môi trường deploy.
- **(bổ sung cùng ngày theo owner — "ko đc hiện thẳng 1 lượt"): quên mật khẩu tách 3 MÀN riêng** — (1) nhập email, (2) **màn chỉ có ô OTP** (không email/không mật khẩu), (3) chỉ khi mã hợp lệ mới sang **màn chỉ có ô mật khẩu mới**. Nền tảng: action mới `check-otp` (`{email, code}` → kiểm tra mã `reset_password` hợp lệ nhưng **KHÔNG tiêu thụ** — bước `reset` tiêu thụ như cũ; sai mã đếm chung bucket `reset-fail` với reset nên không dò mã qua 2 cửa, limit IP riêng 10/15 phút). UI: state `otpFlow` ('register'|'forgot') quyết định màn OTP gọi `verify-otp` (đăng ký, vào app) hay `check-otp` (sang màn mật khẩu); `reset` trả `invalid_code` (mã hết hạn giữa 2 màn) → tự quay lại màn OTP kèm gợi ý gửi lại mã; màn mật khẩu có back "Nhập lại mã". Đăng ký vốn đã đúng dạng này (màn OTP riêng → vào website) — không đổi.

**Hệ quả:** đăng ký không rời trang, mã + UI hoàn tất trong 1 luồng; email template có biến thể mã (khối số lớn thay nút link). Gotcha lặp từ ADR-185: Vite dev 504 "Outdated Optimize Dep" khi thêm module mới (OtpCodeInput) lúc dev server đang chạy — restart dev là hết, KHÔNG phải bug code. Gotcha viết lại file lớn bằng Write: path SVG Google logo bị gõ lệch ký tự — phải diff check lại từng attribute dài sau khi rewrite whole-file.

**Kiểm chứng:** 544 vitest pass (email-flow viết lại 28 case: hash/TTL/replay/enumeration/ADR-058/ADR-153/anti-squatter); `tsc --noEmit` + `npm run build` pass; curl E2E 16 bước trên D1 local (register→OTP sai/đúng→login, forgot→reset→login mật khẩu mới, tombstone 410, stale link SSR, unknown action 404); Playwright headless 24/24 PASS (mobile 390px + desktop 1440px: auto-advance, dán "Mã: xxx xxx" tự tách, tự submit, readOnly giữ focus, cooldown 60s, link cũ).

## ADR-187 — 2026-11-07 — accepted — Landing "Hành trình của bạn" thành Interactive Journey Timeline: logo Việc Nhanh AI là hub trung tâm — thu gọn còn 01 → logo → 05, bấm logo mở 02·03·04 (mở rộng ADR-184, giữ nguyên visual editorial + nội dung 5 chặng)

**Bối cảnh:** ADR-184 dựng journey 5 chặng hiển thị tĩnh, cao (~960px) khiến hero khá dài. Owner duyệt concept (2026-11-07): logo Việc Nhanh AI phải là "tâm điều phối hành trình" — section thu gọn về 01 (Tin tuyển dụng) → logo → 05 (Thư mời), bấm logo mới unfold 02·03·04 kèm stagger; bấm lần nữa fold ngược lại 04→03→02.

**Quyết định:**
- **Thuần CSS state-machine, không React/Framer cho landing** (giữ trang tĩnh nhanh): state duy nhất là `data-jr-state="closed|open"` trên `<ol class="jr-flow">`; JS chỉ ~15 dòng flip attribute + ripple WAAPI (`element.animate` — tránh gotcha keyframes bị Astro scope). Click liên tục an toàn vì state là attribute flip, không có transition-interrupt logic.
- **Cấu trúc fold:** 02 nằm trong `.jr-fold-top`, 03+04 trong `.jr-fold-bottom` (mỗi fold = `grid-template-rows: 0fr→1fr` + `.jr-fold-clip` overflow:hidden min-height:0). Khi đóng, fold bù `margin: -4.6cqw` đúng gap `jr-flow` — mở ra thì nhịp gap 5 chặng giữ nguyên như thiết kế ADR-184, logo không nhảy vị trí. `.jr-fold-clip` `visibility:hidden` delay 660ms khi đóng để item fade-out xong mới rời a11y tree.
- **Stagger:** item `opacity 0→1 + translateY(18px)→0` 190ms ease-out-quart; mở delay 02/03/04 = 100/260/420ms, đóng đảo ngược 04/03/02 = 0/100/200ms; fold height delay 200ms khi đóng (item chạy trước, khung thu sau) và 0ms khi mở.
- **Hub = `<button>` thật** trong `<li class="jr-hub">`: `aria-expanded` + `aria-controls` 2 fold, `title="Khám phá hành trình"`. Toàn stage vẫn `aria-hidden` (minh hoạ hư cấu — ADR-184 giữ). Hover: `scale(1.04)` + glow tím rất nhẹ (ring `rgb(67 24 224/.07)`); mở: viền tím + timeline line `jr-flow::before` chuyển tím `/0.3`. Ripple 1 vòng WAAPI 620ms mỗi lần bấm. Micro-label mono 10px "Khám phá hành trình" ↔ "Thu gọn hành trình": hiện theo hover/focus desktop, luôn mờ 0.6 trên touch (`@media (hover: none)`).
- **prefers-reduced-motion:** mọi transition của hub/fold/item tắt (`none !important`), click vẫn toggle tức thời không animate. **No-JS:** `<noscript><style>` trong head mở đủ 5 chặng + ẩn nút — fold chỉ là enhancement, nội dung không bị mất.
- **Logo đúng brand mới:** dùng `LogoMark` (katana bolt, ADR-182) — không dựng lại SVG riêng.
- **(chỉnh cùng ngày theo owner)** Hub bỏ dạng nút tròn nằm trên line → **brand card giấy nổi giữa 01 và 05** (căn giữa ngang, không đè rail timeline): thu gọn = `LogoMark` + wordmark "Việc Nhanh **AI**" (đúng style header) + CTA mono "Khám phá hành trình ↧" ngăn hairline; hover `translateY(-1px)` + glow tím; ripple đổi thành pulse từ trong ra (inset 0, scale 0.955→1) vì button giờ `overflow:hidden`.
- **(chỉnh lần 2 theo owner — hành vi cuối)** **Mở rộng thì ẩn HẲN cả card** (không còn nút "Thu gọn" — muốn thu gọn chỉ cần reload, state vốn không persist): brand fade + trượt lên (~240ms), rồi `.jr-hub` co `grid-template-rows 1fr→0fr` (delay 280ms chờ chặng 02–04 vào chỗ, duration 380ms) + `margin-bottom: -4.6cqw` bù đúng 1 gap — layout mở = 01→02→03→04→05 đều nhau như chưa có hub. Button bọc trong `.jr-hub-clip` (overflow hidden + min-height 0 — **`<button>` làm grid item trực tiếp KHÔNG shrink dưới min-content**, phải bọc div như `.jr-fold-clip`). **Gotcha css:** `.jr-hub` là `li.jr-item` nên kế thừa `align-items: flex-start` — PHẢI đè `align-items: stretch` không thì clip không stretch theo track 0fr mà tràn xuống đè chặng sau (bug user thấy "vẫn hiện"; đo `elementFromPoint` tại tâm button phải trúng chặng khác mới là ẩn thật — `getBoundingClientRect` của element bị clip vẫn trả size cũ, không dùng để kết luận).

**Hệ quả:** hero landing gọn ~60% lúc mới vào, hành trình "được kích hoạt" từ chính logo — đúng thông điệp điều phối; landing vẫn 0 hydration framework. Giới hạn: trạng thái mở KHÔNG nhớ khi reload (landing marketing, chủ ý); keyboard tab không tới hub vì nằm trong vùng aria-hidden trang trí (bù bằng micro-label + title cho người dùng chuột/touch).

**Kiểm chứng:** curl `/` 200 chứa `data-jr-state`/`jr-hub-btn`; CDP headless (Chrome 156, reduced-motion): collapsed đúng 01→logo→05, click → open + `aria-expanded=true` + step2/4 opacity 1, screenshot desktop/mobile expanded đúng thứ tự 01→02→logo→03→04→05; mobile 390px `scrollWidth == clientWidth` (không tràn ngang); 3 click nhanh parity đúng (closed→open), 10 click liên tiếp không kẹt state, đóng xong `gridTemplateRows = 0px` + item opacity 0.


## ADR-191 — 2026-11-07 — accepted — Sửa text hỏng feed RemoteOK tại adapter (literal \n + mojibake UTF-8→Latin-1 + HTML entity) + endpoint dọn data cũ

**Bối cảnh:** owner báo "dữ liệu crawl đang lẫn ký tự escape". Chẩn đoán bằng dữ liệu D1 thật (staging 2026-11-07, 109 row remoteok + feed trực tiếp remoteok.com/api): chỉ RemoteOK hỏng — Remotive sạch, Freelancer/vLance không có dữ liệu: (A) description chứa cặp `\n` LITERAL (feed nhúng đoạn đã bị JSON.stringify-kép; sau `res.json()` vẫn còn backslash+n thật — 19/109 row); (B) mojibake UTF-8 bị đọc Latin-1 từ phía backend RemoteOK ("Telefondienst fÃ¼r", "What Youâll Do" — 90/109 row description, 6 title, 2 company, 2 location); (C) title/company/location chứa HTML entity (`&amp;`) vì chỉ description đi qua `htmlToMarkdownLite` (ADR-052). Đường HIỂN THỊ (renderMarkdownLite escape-first) sạch — bug nằm nguyên trong dữ liệu lưu.

**Quyết định:**
- **`src/lib/text-repair.ts` (pure, Workers-safe):** `repairMojibake` — chỉ khi MỌI ký tự ≤0xFF mới encode Latin-1 → `TextDecoder('utf-8',{fatal:true})`, fail trả nguyên (chuỗi tiếng Việt thật như "Ngã Tư" chứa ký tự >0xFF hoặc không giải mã được → không sửa oan); `unescapeLiteralNewlines` — `\r\n|\n|\r` literal → newline thật; `decodeHtmlEntitiesLite` — entity thường + numeric, MỘT lượt (không decode đệ quy `&amp;lt;` thành `<`). Pipeline: `repairRemoteOkText` (description: mojibake → newline; entity cứ để htmlToMarkdownLite lo như cũ, không decode kép) và `repairRemoteOkMeta` (title/company/location: mojibake → entity).
- **Adapter `remoteok.ts` sửa tại nguồn:** description qua `repairRemoteOkText`, title/company/location qua `repairRemoteOkMeta`. KHÔNG sửa ở normalize.ts dùng chung — JD manual hợp lệ chứa backslash thật sẽ bị phá.
- **normalize.ts:** thêm guard title <2 ký tự sau trim = dòng rác (feed có row title "z").
- **`POST /api/admin/jobs/repair`** (adminApiGuard + assertSameOrigin, ADR-046/037): dọn row ĐÃ LƯU — đọc mọi job source=remoteok, áp đúng pipeline đó, chỉ UPDATE dòng thay đổi (idempotent: chạy lần 2 repaired=0), chunk 50/batch. Không làm bằng SQL migration thuần vì vòng qua-lại mojibake (byte C1-điều khiển + multi-byte) không diễn đạt được bằng REPLACE() xâu chuỗi.
- Sync kế tiếp tự sạch phần lớn row nhờ UPSERT theo slug; endpoint dọn nốt row đã rời feed. Staging chạy sau deploy; production chỉ khi owner ra lệnh (ràng buộc #14 AGENTS.md).

**Hệ quả:** JD hiển thị đúng ký tự (– ü ’ 。) + xuống dòng thật; các adapter khác không đổi. Gotcha fixture: sau "â"/"ã" trong chuỗi hỏng là ký tự C1 VÔ HÌNH (\u0080\u0099…) — thiếu nó byte kế tiếp làm fatal decode fail và hàm đúng phép từ chối sửa.

**Kiểm chứng:** 41 vitest pass (30 text-repair mới + 7 remoteok + 4 normalize cũ giữ xanh) — fixture NGUYÊN VĂN từ D1/feed thật 07-11; idempotency được assert (pipeline là fixed point).

## ADR-188 — 2026-11-07 — accepted — Onboarding sau đăng ký tinh gọn 4 field: thấy việc phù hợp ngay (~60%) rồi mới khuyến khích bổ sung (sửa một phần ADR-044)

**Bối cảnh:** launch thương mại tối 07-11 — funnel phải là: tạo account → onboarding NHANH (3-4 field) → vào app THẤY JOB MATCH NGAY (~60%) → được mời bổ sung dữ liệu để match chính xác hơn. OnboardingBoard cũ (Hồ sơ cơ bản + kỹ năng + giáo dục 3 khối) nặng; walletReadiness của ADR-044 (fullName + ≥3 kỹ năng + ≥1 kinh nghiệm/học vấn/dự án) chặn mất nút "Chạy đối chiếu" — user mới không thấy việc.

**Quyết định:**
- **OnboardingBoard 1 màn 4 field** (giữ route /wallet + gate middleware có sẵn, ADR-041): Họ tên (prefill), Vai trò muốn làm (headline, bắt buộc), Kỹ năng chính (chip, tối thiểu 1 — gợi ý 3+), Số năm kinh nghiệm (0-45, tuỳ chọn), Loại hình việc quan tâm (chips Freelance/Full-time/Cả hai). BỎ block giáo dục khỏi onboarding (sửa sau ở /wallet). Nút chính "Tìm việc phù hợp ngay" → `/dashboard?welcome=1` (auto-match giữ nguyên cơ chế ADR-044); "Bỏ qua" giữ flow skip cũ.
- **Schema:** walletBasicSchema thêm `yearsExperience` (0-45) + `jobInterest` ('freelance'|'full_time'|'any'); projection `walletBundleToProfile` nhúng "· X năm kinh nghiệm" / "Mong muốn việc freelance|full-time" vào `summary` để LLM đọc (profile schema không có trường riêng).
- **basic_info ghi MERGE trường** (saveWalletItem + updateWalletItem): editor PATCH danh sách trường cố định / MCP add_wallet_item gửi một nhánh trường không làm mất yearsExperience/jobInterest đã lưu.
- **walletReadiness nới (sửa ADR-044):** ready = fullName + ≥1 kỹ năng (đúng dữ liệu onboarding thu được); background (kinh nghiệm/học vấn/dự án) + mốc 3 kỹ năng hạ thành GỢI Ý — dashboard thêm banner "Hồ sơ còn sơ lược — bổ sung để gợi ý chính xác hơn" (dismissible, localStorage cvm_encourage_hidden).
- **Prefilter theo loại hình:** selectCandidateJobs nhận `employmentType`; /api/match + MCP run_match đọc basic_info.jobInterest lọc pool theo jobs.employment_type (ADR-181) — 'any'/chưa chọn = không lọc; điều kiện SQL dựng theo chuỗi để giữ index idx_jobs_employment.
- **Calibrate điểm cho hồ sơ sơ lược (SYSTEM_PROMPT rule 1 mở rộng):** hồ sơ chưa có kinh nghiệm chi tiết → chấm theo mức khớp VAI TRÒ + tỷ lệ kỹ năng khớp; cùng vai trò + khớp ≥40% kỹ năng → 55-70; không phạt điểm chỉ vì thiếu mục kinh nghiệm. matchedSkills vẫn bị fabrication gate chặn ⊆ profile.skills (ADR-005) — chỉ score/reasons nới.
- **Auto-run:** ?welcome=1 click nút match (hiện diện luôn vì readiness đã nới); lần đầu miễn phí credit theo ADR-189.

**Hệ quả:** user mới ~30 giây thấy match. Known-limit: các từ tiếng Việt nhúng vào summary ("năm", "kinh", "nghiệp"…) tăng denominator điểm overlap prefilter (JD chủ yếu tiếng Anh) → prefilter hơi nén, chấp nhận vì pool nhỏ (≤200) + LLM mới là ranker hiển thị. Mảnh summary ("Mong muốn việc freelance") cũng là input của tailor CV — là dữ liệu user TỰ KHAI nên không vi phạm ADR-005, nhưng có thể lọt vào CV dạng văn xuôi; nếu xấu thì lọc ở input tailor sau launch. Years/jobInterest chỉ sống trong wallet basic_info + summary text — chưa có trường riêng trong cvProfileSchema (làm nếu Career Intel bật ADR-148 cần cấu trúc). Lỗi cũ "POST/PATCH basic_info ghi đè mất trường seed từ CV upload" đóng bằng merge CÓ CHỦ ĐÍCH ở saveWalletItem/updateWalletItem — chỉ bảo toàn yearsExperience/jobInterest/summary khi payload không nhắc tới (merge toàn object sẽ khiến user không xóa được phone/email vì editor gửi `|| undefined` bị JSON bỏ key).

**Kiểm chứng:** vitest wallet schema + readiness (case mới: 1 kỹ năng + tên → ready); build + smoke /dashboard?welcome=1; E2E onboarding → match xem kết quả điểm 55-70 cho job cùng vai trò.

## ADR-189 — 2026-11-07 — accepted — 20 credit AI tìm việc mỗi tài khoản, lượt đầu miễn phí (web + MCP chung pool)

**Bối cảnh:** owner chốt "limit mỗi account 20 credits (20 lần sử dụng AI để tìm thêm job)" — kiểm soát chi phí LLM theo TÀI KHOẢN bên cạnh rate-limit 3/15p + budget tháng (ADR quota cũ). Lần chạy đầu (auto-run sau onboarding, ADR-188) phải miễn phí để user mới thấy job ngay.

**Quyết định:**
- **Migration 0021:** `users.match_credits INTEGER NOT NULL DEFAULT 20` (backfill tự nhiên mọi user hiện có).
- **`src/lib/credits.ts`:** `hasSuccessfulMatchRun` — tồn tại llm_usage (user, task='match', status='ok', cache_hit=0) → KHÔNG phải lượt đầu → free; account-level nên user đổi profile không được free thêm. `consumeMatchCredit` — `UPDATE users SET match_credits = match_credits - 1 WHERE id = ? AND match_credits > 0` (atomic, không âm kể cả chạy song song).
- **Enforce ở CẢ /api/match lẫn MCP run_match** (một user một pool — cùng bucket llm-match như cũ): hết credit + không phải lượt đầu → 429 `credits_exhausted` (web, envelope ADR-037) / McpToolError (MCP). **Trừ SAU khi chạy xong**, chỉ khi có gọi LLM (toMatch > 0) VÀ chấm được ≥1 việc (matches > 0) — chạy toàn cache TTL-reuse hoặc hỏng hết provider → không trừ.
- **UI:** SessionUser thêm matchCredits (SELECT session JOIN users) → chip "Còn X/20 lượt AI" cạnh nút match + disable nút khi hết; response API thêm `creditsLeft` → toast sau chạy. Rate limit 3/15m + guardLlmBudget GIỮ NGUYÊN (credit là tầng tài khoản, không thay thế).

**Hệ quả:** một user mới tiêu tối đa 20 credit sau lần đầu (mỗi credit = 1 run tới 10 job); tài khoản cũ tiêu dần 20 lượt kể từ deploy. Chưa có lượt nạp thêm/topup — admin có thể UPDATE SQL khi cần đối xử riêng. Lỗ hổng nhỏ chấp nhận: 2 request song song lúc còn 1 credit → một run không bị trừ (rate limit 3/15m hãm sẵn).

**Kiểm chứng:** migration apply local + staging (0021 ✅); vitest session (matchCredits: 20) + readiness; smoke 429 khi set match_credits=0.
## ADR-190 — 2026-11-07 — accepted — Marketing pixels GA4 + Meta Pixel + OpenAI Ads: consent-gated, env-driven + mở CSP (mở rộng ADR-048/098)

**Bối cảnh:** owner chạy quảng cáo khi launch tối 07-11, cần GA4 + Meta Pixel + OpenAI Ads Measurement Pixel. Rào cản pháp lý: /privacy v1.0 cam kết KHÔNG dùng cookie quảng cáo/theo dõi; Luật 91/2025 (Điều 28 khoản 8) + NĐ 356/2025 đòi đồng ý TRƯỚC khi chạy script tracking không thiết yếu — kit vn-law-check của repo xếp tracking-chưa-consent là finding ĐỎ (mục consent còn nợ từ audit 07/11).

**Quyết định:**
- **Load-after-consent (mẫu đơn giản nhất đúng luật):** KHÔNG script vendor nào tồn tại trước khi bấm "Đồng ý" — không cần consent-mode phức tạp. Lựa chọn lưu localStorage `cvm_consent` (granted/denied); granted → các lần sau tự nạp không hỏi lại; denied → không bao giờ nạp. Nút "Đặt lại lựa chọn cookie" ở /privacy §7 (rút đồng ý dạng điện tử, Điều 10 khoản 2).
- **`src/components/MarketingPixels.astro`:** tự đọc getEnv + getFeatureFlags; no-op toàn phần khi flag tắt / cả 3 ID rỗng / trang loại trừ (`/admin`, `/mcp/connect` — query chứa client_id/token). ID qua regex trước khi xuống inline script (G-XXXX, số Meta, token OpenAI) — env sai định dạng không chạm DOM. GA4 strip query bằng `page_path` + `page_location`/`page_referrer` (đã bỏ query+hash) trong config.
- **Banner nằm trong `<template>` trong `<head>`, script mount xuống cuối body** — gotcha parse5: `<div>` trực tiếp trong head làm browser đóng head sớm, toàn bộ CSS rơi xuống body. Banner render hidden rồi mới hiện → người đã chọn không thấy nhấp nháy; bar đáy flush mobile (constraint 12).
- **Env vars là wrangler VARS, không phải secrets** (ID vốn hiển thị trong page source): `GA4_MEASUREMENT_ID` / `META_PIXEL_ID` / `OPENAI_ADS_PIXEL_ID` / `MARKETING_PIXELS_ENABLED` trong đủ 3 block vars của wrangler.jsonc (flag code-default false — pattern ADR-053; đặt 'true' khi deploy). KHÔNG set qua dashboard: config không có keep_vars, lệnh deploy kế tiếp xoá.
- **Inject 4 head** (site không có layout chung duy nhất): Base.astro, Auth.astro, landing index.astro, privacy.astro — trước `</head>`. Toàn site SSR nên env đọc runtime, không bake lúc build.
- **/privacy lên 1.1:** §2/§5 thêm nhóm "đo lường & quảng cáo bên thứ ba (chỉ sau đồng ý)"; §7 viết lại cookie (phiên = cần thiết; nhóm pixel chỉ khi đồng ý + cách rút lại); nhóm pixel là NHÓM DUY NHẤT đích danh vendor (Google Analytics, Meta, OpenAI Ads) — người dùng cần biết ai đặt cookie khi bấm Đồng ý; processor khác vẫn mô tả theo loại như quy tắc 07/11.
- **CSP (chuỗi trong middleware, giữ khung ADR-048/098):** script-src += googletagmanager.com | connect.facebook.net | bzrcdn.openai.com; img-src += googletagmanager.com | *.google-analytics.com | *.google.com | www.facebook.com | bzr.openai.com; connect-src += googletagmanager.com | *.google-analytics.com | *.google.com | www.facebook.com | connect.facebook.net | bzr.openai.com | bzrcdn.openai.com | pagead2.googlesyndication.com (Google Ads features); THÊM directive `frame-src 'self' https://www.googletagmanager.com https://www.facebook.com`.
- **OpenAI snippet theo doc chính thức** (developers.openai.com/ads/measurement-pixel): queue `oaiq` + `https://bzrcdn.openai.com/sdk/oaiq.min.js` + `oaiq('init',{pixelId})`. Đo conversion cần gọi `oaiq('measure',…)` tại từng điểm chuyển đổi — làm sau khi có điểm chuyển đổi thật.

**Hệ quả:** bật = điền 3 ID vào wrangler.jsonc + deploy (banner tự hiện); tắt khẩn cấp = `MARKETING_PIXELS_ENABLED=false` + deploy. Tracking chỉ với người đồng ý → coverage attribution thấp hơn pixel chặn-đặt, đổi lấy hợp luật + đúng /privacy đã publish. Ghi chú vận hành: tắt Automatic Advanced Matching trong Meta Events Manager + OpenAI Ads Manager (nếu bật sẽ hash email/SĐT user đăng nhập — chính sách phải ghi thêm). Meta pixel vẫn nhận URL đầy đủ có query (mặc định vendor) — chấp nhận, ghi known-limit.

**Kiểm chứng:** compile 5 file .astro (astro-compiler + esbuild in-memory) sạch; script consent test trên DOM giả lập 6 kịch bản PASS; wrangler.jsonc parse JSON OK 3 block đủ 4 key; vitest flags 2/2; smoke runtime (curl trang + banner) sau deploy staging.


## ADR-192 — 2026-11-07 — accepted — Chặn hẳn lớp lỗi 504 "Outdated Optimize Dep" của island lazy: pre-bundle `optimizeDeps.include` + cấm dev server song song dùng package manager khác (mở rộng ADR-185)

**Bối cảnh:** owner báo "MCP bị mất" — popup Cài đặt → Kết nối AI hiện "Không tải được khu vực này" (ChunkErrorBoundary ADR-185), tái hiện cả sau full-reload (playwright, fresh context). Hồi tố 5 lớp: (1) session song song chạy `pnpm install` 19:11 xóa sạch `node_modules/.vite/deps` (cache pre-bundle) + viết lại node_modules theo layout `.pnpm`; (2) pnpm thiếu file `miniflare/dist/src/shared/dev-registry.worker.js` → panic ENOENT trong hook `astro:server:setup` lúc 19:11:58, Vite rơi trạng thái nửa vời; (3) các dep bare-import CHỈ xuất hiện trong island lazy (`react-icons/si` trong `ProviderLogo.tsx`, cùng `lucide-react`/`sonner`/`@simplewebauthn/browser` trong 3 island MCP) không có trong cache mới → Vite phát hiện trễ khi lazy resolve → re-optimize đổi `browserHash` → mọi URL dep cũ 504 → `import()` ConnectPanel chết → module-map browser cache fail vĩnh viễn (ADR-185); (4) dep mới không bao giờ vào được metadata (optimize abort giữa chừng) → vòng lặp vô hạn; (5) 2 dev server zombie (4326/4327 — server chết nhưng tree npm/sh/node còn sống) cùng share `node_modules/.vite/deps` và ghi đè lẫn nhau → cache bị "thở" theo server nào ghi cuối. Đáng chú ý: island EAGER không bao giờ hỏng thấy được (Vite tự full-reload sau re-optimize) — chỉ dynamic import là chết không tự lành.

**Quyết định:**
- **`astro.config.mjs` thêm `vite.optimizeDeps.include`** liệt kê ĐỦ mọi dep bare-import client-side: `lucide-react`, `sonner`, `react-icons/si`, `react-icons/ti`, `@simplewebauthn/browser`, `motion/react`, `zod`, `radix-ui`, `class-variance-authority`, `cn` → Vite pre-bundle cùng một lượt ngay lúc khởi động, không còn re-optimize giữa phiên đổi hash. Rule duy trì: **thêm bare import client-side mới (lazy HAY eager) = thêm vào `include` cùng commit**. *(Bổ sung cùng ngày, bug thật owner báo "board không hiện": bản đầu list chỉ 7 dep vì grep chỉ bắt nháy đơn — sót `radix-ui`/`class-variance-authority`/`cn` của component shadcn dùng nháy kép. Include một PHẦN còn tệ hơn không include: lượt optimize lúc khởi động commit ngay phần đã liệt kê, dep sót bị discover trễ ở lượt sau → `chunk-*.js` chứa React bị nạp qua 2 URL (`chunk-X.js` và `chunk-X.js?v=…`) → 2 bản React → `ApplicationBoard` crash `Cannot read properties of null (reading 'useState')`, không 504, không full-reload tự lành. Dấu hiệu chẩn đoán: cùng một trang có module deps nạp không kèm `?v=` hoặc cùng tên chunk 2 URL.)*
- **Phục hồi node_modules bằng `npm install`** (layout npm là chuẩn của repo — `package-lock.json` đã commit; `pnpm-lock.yaml` là sản phẩm phụ của session chạy pnpm). Không chạy pnpm trong repo này nữa.
- **Vệ sinh:** dọn 2 zombie dev-server (kill process group), reset `node_modules/.vite/deps`, restart dev server 4321.

**Hệ quả:** lớp bug "Outdated Optimize Dep" của popup Kết nối AI không thể tái phát do phát hiện trễ (chỉ còn rủi ro deploy-mới-404 như ADR-185 đã xử bằng boundary + reload). Khi dev server tự nhiên 504 deps: nghi ngờ ĐẦU TIÊN = có tiến trình astro dev thứ hai đang chạy (check `ss -tlnp` + `ps -eo pid,cmd | grep astro`) hoặc node_modules vừa bị package manager khác cài đè — không phải sửa code.

**Kiểm chứng:** playwright fresh load `/dashboard?popup=integrations`: 3 tab (Kết nối nhanh / Custom endpoint / Access tokens) render đầy đủ — ConnectPanel 5 client + endpoint + envNote cross-env, TokenManager 7 token; **0 lỗi console / 0 http ≥400**. Sau bổ sung 3 dep: sweep playwright 7 trang (`/dashboard/board`, `/dashboard`, `/dashboard/calendar`, `/overview`, `/jobs`, `/wallet`, popup integrations) — 0 pageerror, 0 http ≥400, 0 module deps nạp thiếu `?v=`, mọi entry dep chung 1 hash. `npm run build` pass. Lưu ý numbering: tail ADR-191 đồng bộ working tree / HEAD / origin/main trước khi mở 192.

## ADR-193 — 2026-11-07 — accepted — Google Tag Manager làm tầng phân phối tag quảng cáo (mở rộng ADR-190; quyết định vận hành: AD-010/AD-011)

**Bối cảnh:** owner tự tạo GTM container `GTM-WFD4LSPK` và gửi snippet. Hardcode từng vendor (ADR-190) buộc mỗi lần thêm/bớt nền tảng quảng cáo phải sửa code + deploy.

**Quyết định:**
- `MarketingPixels.astro` thêm vendor `gtm` (env `GTM_CONTAINER_ID`, regex `^GTM-[A-Z0-9]{4,12}$`), nạp bằng loader chuẩn của GTM (`dataLayer.push({'gtm.start', event:'gtm.js'})` + `gtm.js?id=`) — vẫn CHỈ sau khi bấm "Đồng ý" (load-after-consent của ADR-190 giữ nguyên); bỏ bản `<noscript><iframe>` (không JS = không consent). 3 biến ID trực tiếp giữ làm fallback, để trống khi dùng GTM để không đếm đôi.
- Chỉ production có `GTM_CONTAINER_ID` (staging/local trống — số liệu quảng cáo không lẫn traffic test).
- Conversion onboarding (`/dashboard?welcome=1`) đẩy thêm `dataLayer.push({event:'sign_up', method:'onboarding'})` → trigger Custom Event trong GTM.
- CSP thêm host Google Ads conversion (`www.googleadservices.com`, `googleads.g.doubleclick.net` cho script/img/connect + `td.doubleclick.net` cho frame). Chủ ý KHÔNG thêm `'unsafe-eval'` → GTM Custom JavaScript Variables không chạy (dùng built-in variables/templates).
- /privacy nêu thêm "quảng cáo Google" + "nạp qua Google Tag Manager".

**Hệ quả:** owner tự thêm/sửa tag trên GTM UI (publish container là có hiệu lực, không deploy). Ràng buộc: vendor mới có host ngoài CSP sẽ bị chặn → bổ sung CSP + deploy; tag GA4 trong GTM phải tự đặt `page_location` không query (cơ chế strip ở gtag trực tiếp không áp dụng cho tag trong GTM).

## ADR-194 — 2026-11-07 — accepted — Pixel cốt lõi (GA4/Meta/OpenAI) nạp trực tiếp từ code; GTM chỉ chứa tag bổ sung (supersedes phần "để trống ID trực tiếp" của ADR-193)

**Bối cảnh:** khi cấu hình thật theo ADR-193: (1) tag trong GTM nạp bất đồng bộ sau gtm.js — sự kiện chuyển đổi trên trang welcome có thể bắn trước khi tag Meta/OpenAI trong GTM kịp dựng `fbq`/`oaiq` → mất chuyển đổi; (2) strip query cho GA4 trong GTM cần Custom JavaScript Variable mà CSP không có `'unsafe-eval'`; (3) UI GTM không kiểm chứng tự động.

**Quyết định:**
- GA4 `G-DFK5GZMTDP` (property owner tạo), Meta Pixel, OpenAI Pixel cấu hình qua biến wrangler production; `MarketingPixels.astro` dựng `gtag`/`fbq`/`oaiq` đồng bộ ngay khi consent (giữ strip query GA4 của ADR-190). GTM `GTM-WFD4LSPK` vẫn nạp (consent-gated) cho tag bổ sung; CẤM thêm tag GA4/Meta/OpenAI vào GTM (đếm đôi).
- OpenAI theo doc chính thức (developers.openai.com/ads/measurement-pixel): pixel KHÔNG tự gửi `page_viewed` → gọi `oaiq('measure','page_viewed',{type:'contents',contents:[{id:pathname,name:title,content_type:'page'}]})` sau init; hoàn tất onboarding → `oaiq('measure','registration_completed',{type:'customer_action'})`. Không gửi user data (hash email) — /privacy chưa khai báo.

**Hệ quả:** chuyển đổi bắn tin cậy trên cả 3 nền tảng; owner chỉ dùng GTM cho tag mới (CSP đã mở Google Ads conversion). Vận hành: AD-013.

## ADR-195 — 2026-11-07 — accepted — GA4 `page_location` giữ tham số chiến dịch `utm_*` (allowlist) khi bỏ query string (mở rộng ADR-190)

**Bối cảnh:** ADR-190 bỏ toàn bộ query khỏi `page_location`/`page_referrer` để không lộ redirect/token. Chạy quảng cáo G1 (AD-017) với link đích gắn UTM → GA4 đọc nguồn chiến dịch từ query của `page_location`, bỏ hết thì GA4 không phân biệt được lượt từ Meta/ChatGPT ads.

**Quyết định:** `loadGa4` trong `MarketingPixels.astro` dựng `page_location = origin + pathname + ?<chỉ utm_source|utm_medium|utm_campaign|utm_content|utm_term|utm_id>`; mọi tham số khác vẫn bị bỏ; `page_referrer` giữ nguyên cách bỏ query. Meta/OpenAI tự đọc URL (fbclid/oppref) nên không đổi.

**Hệ quả:** báo cáo nguồn/chiến dịch GA4 đúng cho link quảng cáo; quy ước UTM ghi ở AD-017.

## ADR-196 — 2026-11-07 — accepted — Không chạy pixel/GTM trên trang có tham số nhạy cảm (`redirect`, `token`) — mở rộng ADR-190/195

**Bối cảnh:** kiểm chứng production: container GTM của owner có sẵn Google tag GA4 cùng ID với loader trong code → runtime gộp làm một và dùng cấu hình GTM, bỏ qua `page_location` đã bỏ query (ADR-190/195); Meta Pixel luôn gửi URL đầy đủ. Trang `/login?redirect=<path+query nội bộ, có thể kèm tham số OAuth>` và link reset cũ `?token=` vì vậy lộ query sang bên thứ ba.

**Quyết định:** `MarketingPixels.astro` coi trang có `redirect` hoặc `token` trong query là vùng loại trừ (như `/admin`, `/mcp/connect`): không render banner, không nạp GTM/GA4/Meta/OpenAI. Danh sách tham số là hằng `SENSITIVE_PARAMS` trong frontmatter (SSR, không phụ thuộc vendor).

**Hệ quả:** mất đo trang đăng nhập khi user bị đá về từ trang riêng tư (không thuộc funnel quảng cáo: ad → `/` → `/login?mode=register` → onboarding → `/dashboard?welcome=1` vẫn đo đủ). Không tin vào ghi đè URL phía client nữa khi có tag do console bên thứ ba quản lý.

## ADR-197 — 2026-11-08 — accepted — Hệ thống vé "việc" (follow-up credit): trừ 1 việc khi lần đầu tạo CV tối ưu, vé 30 ngày trọn bộ 5 hạng mục (pricing.md P1 §2)

**Bối cảnh:** pricing.md P1 (draft, c2174cf) chốt đơn vị bán là follow-up credit "trọn gói theo 1 việc", KHÔNG bán theo lượt match (ADR-189 giữ 20 lượt free). Trước đây tailor có quota 5 lượt/tháng (`LLM_TAILOR_MONTHLY_LIMIT`) còn roadmap/plan/coach gần như free — không đúng gói "1 vé = trọn hành trình theo 1 việc" và không có đường nâng cấp trả tiền.

**Quyết định:**
- Migration 0022: `users.followup_credits INTEGER NOT NULL DEFAULT 3` (free tier 3 việc, backfill sẵn cho user cũ) + bảng `followup_tickets` UNIQUE(user_id, job_id), `expires_at` mặc định +30 ngày, cột đếm `gen_tailor/gen_roadmap/gen_plan/gen_coach/gen_rescore`.
- `src/lib/credits.ts` thêm: `ensureTicket` (xé 1 credit + sinh vé trong 1 D1 batch 3 lệnh: dọn vé hết hạn → INSERT có guard credit>0 & chưa có vé → UPDATE trừ có guard vé tồn tại — không xé đúp kể cả request song song), `getActiveTicket`, `ticketAllowsGen` + `bumpTicketGen` (mỗi hạng mục tối đa 3 lần sinh mới = 1 gốc + 2 tạo lại, P1 §2).
- Gate: `/api/tailor` xé vé (thay quota tháng — gỡ gọi `checkTailorMonthlyQuota`, hàm giữ lại làm API surface); `/api/roadmap/:matchId`, `/api/applications/:id/plan`, `/api/applications/:id/coach` yêu cầu vé còn hạn; MỚI `POST /api/jobs/:id/rescore` chấm lại 1 việc (tái dụng `matchProfileToJobs` + `upsertMatches`, không trừ match credit).
- Cache reuse (24h tailor / 7d roadmap+coach theo input_hash) trả TRƯỚC gate — không tốn vé; counter chỉ tăng SAU lần sinh mới thành công (LLM fail không tính); vé hết hạn bị thay bằng vé mới (xé credit mới, counter reset).
- Việc bị gỡ-đăng lại giữ nguyên `jobs.id` (ingest upsert theo source+external_id) nên UNIQUE(user_id, job_id) tự đúng chính sách "việc y hệt trong 30 ngày không xé vé mới".

**Hệ quả:** `getOwnedMatch` thêm field `jobId` (roadmap route cần để tra vé). Session user thêm `followupCredits` (hiển thị dashboard "x/20 lượt AI · N việc"). Mã lỗi mới: `followup_credits_exhausted` (429), `followup_ticket_required` (429), `ticket_gens_exhausted` (429) — message tiếng Việt chỉ dẫn /pricing. `LLM_TAILOR_MONTHLY_LIMIT` không còn tác dụng trên route tailor (env giữ, ghi chú deprecated ở env.d.ts khi dọn). Vé được xé TRƯỚC khi gọi LLM lần đầu — LLM fail thì user thử lại trong 30 ngày, không mất thêm credit.

## ADR-198 — 2026-11-08 — accepted — Thanh toán SePay webhook + QR VietQR cho gói việc: đơn 24h mã memo VNH, đối soát 3 điều kiện, mark paid + cộng việc 1 transaction, bán ĐÓNG chờ duyệt giá

**Bối cảnh:** owner chốt thanh toán qua combo VietQR (vẽ QR, free) + SePay webhook đối soát biến động số dư (session pricing 08-11, msg 46–48); phân tích 3 sản phẩm SePay (Webhook cổ điển / Bank Hub / Cổng thanh toán) → Bank Hub sai model (SaaS đa người bán, phải đăng ký production + MST), Cổng thanh toán cần đăng ký/duyệt — Webhook cổ điển chạy được ngay vì STK BIDV cá nhân 8886612856 đã kết nối API trong SePay, Test Mode là workspace tách biệt hoàn toàn (webhook/token cấu hình riêng không lẫn live).

**Quyết định:**
- Migration 0023: bảng `orders` (code UNIQUE = mã memo, status CHECK pending/paid/mismatch/cancelled/expired, sepay_txn_id UNIQUE, TTL 24h) + `sepay_events` (PK txn_id = dedup webhook retry 7 lần Fibonacci, giữ payload thô cho đối soát tay) + mở CHECK `admin_audit_logs.action` thêm `order_confirm` (rebuild bảng — SQLite không sửa được CHECK).
- Đơn vị bán: gói việc (ADR-197). Pack config `src/lib/billing/packs.ts`, giá từ vars `SEPAY_PACK_10_VND/SEPAY_PACK_25_VND` (placeholder 99k/199k), nút mua ẩn sau `BILLING_ENABLED=false` — **bán hàng ĐÓNG chờ owner duyệt giá** (pricing.md P1 draft); mở bán = duyệt giá + pricing.md phiên bản mới + đổi var + cấu hình webhook live, không sửa code.
- Mã memo: `VNH` + 5 ký tự bảng không mơ hồ (bỏ 0/O/1/I/L) — khớp pattern mã thanh toán SePay cấu hình ở dashboard (tiền tố VNH, 5–8 ký tự, số+chữ, không phân biệt hoa/thường). Tạo đơn tái dùng đơn pending cùng gói (không đẻ đơn rác), tối đa 3 pending/user.
- `POST /api/webhooks/sepay` public token-auth như ADR-048: header `Authorization: Apikey <SEPAY_WEBHOOK_APIKEY>` so timing-safe, KHÔNG assertSameOrigin. Flow: auth → dedup txn → lọc tiền ra/sai STK → tìm đơn THEO MÃ (code) → 3 điều kiện của owner: pending + đúng số tiền + txn chưa xử lý → `markPaid` (D1 batch: UPDATE orders guard status='pending' → UPDATE users cộng followup_credits guard EXISTS txn vừa ghi). Sai tiền → `mismatch` (admin duyệt tay); không khớp mã → event unmatched cho admin. Luôn 200 `{"success":true}` sau khi ghi event.
- Chống cộng đôi 3 lớp: sepay_events PK (webhook retry) + check status TRƯỚC batch (lỗi stmt2-chạy-vô-điều-kiện đã bị test bắt: batch luôn thi hành cả 2 lệnh nên markPaid tuyệt đối không gọi khi đơn đã paid) + EXISTS theo txn trong batch (race khác-txn). Admin `manualConfirm` tuần tự early-return theo status — double-click không cộng đôi, audit `order_confirm` ghi actor.
- Trang `/checkout/[code]` (private, không ép onboarding): QR `vietqr.app/img?bank&acc&amount&des=<code>&template=compact` (CSP img-src mở đúng host `https://vietqr.app`), copy mã/tiền/STK (fallback khi QR không quét được), island poll `/api/orders/:code` 4s tự chuyển "Đã thanh toán". Mobile flush không Card shell (HC#12).
- Sepay Test Mode = workspace riêng: staging cấu hình webhook TRONG Test Mode (nhận đúng giao dịch giả lập), production sau này cấu hình webhook live — không cần cờ phân biệt test/live trong payload.

**Hệ quả:** `GET /api/orders/:code` chỉ trả đơn của chính user (ownership). Đơn hết 24h lazy chuyển `expired` — tiền về muộn vẫn do admin duyệt tay (event/unmatched nhìn thấy). vietqr.app là dịch vụ ảnh ngoài — luôn hiển thị song song STK/số tiền/mã + nút copy nên QR hỏng không chặn thanh toán. SePay gói Free 50 gd/tháng — đủ P1, vượt thì nâng gói. Rủi ro kẹt giữa 2 lệnh của manualConfirm (paid mà chưa cộng việc) rất hiếm — audit ghi actor để xử thủ công. Giá placeholder trong wrangler vars là cấu hình KHÔNG phải quyết định giá (pricing.md vẫn là nguồn sự thật của giá).

## ADR-199 — 2026-11-08 — accepted — Sổ giao dịch ngân hàng sepay_transactions: lưu TOÀN BỘ giao dịch SePay gửi về (tiền vào lẫn tiền ra), thay bảng sepay_events thô

**Bối cảnh:** owner yêu cầu "lưu lại toàn bộ transaction về" — bảng sepay_events (ADR-198) chỉ giữ payload JSON thô, khó tra/xuất/đối soát; và phạm vi lưu chốt là CẢ tiền vào lẫn tiền ra (webhook SePay đặt sự kiện "Cả hai", KHÔNG bật lọc "chỉ gửi khi có mã thanh toán" — bật lọc đó thì giao dịch không chứa mã VNH không bao giờ tới server).

**Quyết định:**
- Migration 0024: DROP sepay_events (chưa từng áp dụng ngoài local, dữ liệu đã dọn) → CREATE `sepay_transactions` với cột cấu trúc đầy đủ (txn_id PK, gateway, account_number, sub_account, transfer_type, amount_vnd, code, content, description, reference_code, transaction_date, accumulated_vnd, matched_order_id, payload_json) + index theo received/type/code. transfer_type KHÔNG CHECK cứng — phòng SePay thêm loại mới không làm webhook 500.
- Webhook `/api/webhooks/sepay`: ghi sổ MỌI payload hợp lệ (tiền ra, sai tài khoản vẫn lưu — chỉ không xử lý), PK txn_id giữ nguyên vai trò dedup retry. Xử lý đối soát vẫn chỉ chạy cho tiền vào đúng `SEPAY_BANK_ACCOUNT`.
- `/admin/payments`: section "Sổ giao dịch ngân hàng" thay "Webhook chưa khớp" — bộ lọc `?txn=unmatched|all|in|out`, tiền vào xanh +/tiền ra đỏ −, JOIN mã đơn đã khớp.
- `listTransactionsForAdmin` + `recordSepayTransaction`/`markTxnMatched` thay hàm sepay_events cũ.

**Hệ quả:** Payload gốc vẫn giữ nguyên trong payload_json (audit/đối chiếu khi SePay đổi schema). Rủi ro còn hở: SePay chỉ retry 7 lần — nếu server chết dài, giao dịch trong khoảng đó mất (không kéo lại được); khi mở bán thật cân nhắc cron kéo dự phòng qua SePay API GET /api/v1/transactions (API token riêng) — ghi nhận ở đây làm follow-up, chưa làm.

## ADR-200 — 2026-11-09 — accepted — Hạ mật khẩu tối thiểu 12 → 8 ký tự (mọi luồng đặt mật khẩu)

**Bối cảnh:** owner thấy min-length 12 gây friction cho người dùng chính là dân tìm việc nhập trên mobile (bàn phím Telex/VNI), trong khi app đang chạy ads trả tiền — mỗi signup bỏ dở giữa form là tiền quảng cáo mất. Mức 12 nằm trên chuẩn ngành: NIST SP 800-63B khuyến nghị tối thiểu 8; Google/Facebook/GitHub dùng 8; 12+ thường chỉ thấy ở sản phẩm tài chính/vault.

**Quyết định:**
- `PASSWORD_MIN_LENGTH` 12 → 8 (`src/lib/auth/email-flow.ts`) — dùng chung register + verify-otp + reset; `PASSWORD_MAX_LENGTH` giữ 128.
- `POST /api/auth/password` (đổi mật khẩu, ADR-034) hạ ràng buộc tương ứng: 8–128 ký tự.
- UI đồng bộ ngưỡng: `AuthScreen.tsx` (minLength, placeholder, hint), `ChangePasswordForm.tsx` (minLength, placeholder, khe độ mạnh đầu "8+ ký tự" — 3 khe còn lại giữ nguyên).
- Thêm test boundary: 8 ký tự được chấp nhận, 7 bị chặn (`email-flow.test.ts`).

**Hệ quả:** Brute-force không phụ thuộc min-length: đã chặn bởi rate limit theo action (ADR-058) + khóa email 5 lần sai/15 phút + PBKDF2-SHA256 100k vòng; passkey vẫn là đường đăng nhập khuyến khích. Tài khoản đã tạo KHÔNG bị ảnh hưởng — login chưa bao giờ kiểm min-length (chỉ kiểm max 128), độ dài chỉ kiểm lúc đặt/reset/đổi. Không migration, không re-hash. Test cũ dùng mật khẩu dài > 12 nên không đổi. US (đổi mật khẩu tại /profile) cập nhật "8–128 ký tự" cùng commit.
## ADR-201 — 2026-11-09 — accepted — Consent đăng ký inline checkbox thay dòng link tĩnh (đóng finding ĐỎ consent đăng ký của audit vn-law-check)

**Bối cảnh:** owner duyệt mẫu Kimi (dòng "I agree to Terms of Service and Privacy Policy" với checkbox tròn nằm ngay dưới nút form) và yêu cầu đưa dòng consent tương tự vào form đăng ký thay cho dòng link tĩnh "Cách chúng tôi xử lý dữ liệu của bạn" bấm vào là rời form — không dùng dialog bật lên bắt bấm OK. Audit vn-law-check 07-11 xếp mục consent lúc đăng ký là finding ĐỎ còn nợ.

**Quyết định:**
- Form Đăng ký (`AuthScreen.tsx` mode `register`): checkbox tròn brand indigo + "Tôi đồng ý với Chính sách bảo vệ dữ liệu cá nhân của Việc Nhanh AI", đặt ngay dưới nút submit; link `/privacy` mở tab mới (`target="_blank" rel="noopener"`) để không mất state form đang gõ.
- Opt-in chủ động: KHÔNG tick sẵn (khác mẫu Kimi chụp sẵn trạng thái tick) — Điều 5 NĐ 13/2023 + Luật 91/2025 đòi đồng ý chủ động, có lựa chọn; pre-ticked không tạo đồng ý hợp lệ.
- Chưa tick → nút "Đăng ký tài khoản" disabled (chặn ở client).
- Các mode khác (login/otp/forgot/reset): KHÔNG hiển thị dòng chính sách nào — owner gỡ nốt dòng link tĩnh "Cách chúng tôi xử lý dữ liệu của bạn" ngay trong cùng buổi; consent chỉ cần lúc tạo tài khoản (thu thập dữ liệu mới), user cũ đã cover bởi /privacy công bố + banner cookie ADR-190.

**Hệ quả:** Server CHƯA lưu bằng chứng đồng ý (thời điểm/IP) — hiện chỉ chặn UI; nếu cần audit trail từng user thì follow-up bảng `consents` + gửi cờ `consent` trong `POST /api/auth/email/register`. Chưa có trang Điều khoản dịch vụ riêng — khi có sẽ thêm link thứ hai vào dòng consent. User đăng ký trước 09-11 không phải tick lại.

## ADR-202 — 2026-11-09 — accepted — Feedback ô OTP theo kết quả: mã đúng sóng glow xanh chạy qua 6 ô RỒI mới chuyển tiếp; mã sai cả dãy đỏ + rung

**Bối cảnh:** owner yêu cầu phần nhập OTP phải cho biết kết quả ngay trên viền các ô: nhập đúng thì có animation viền rồi mới chuyển bước tiếp theo, sai thì viền đỏ. Trước đó mã đúng không có tín hiệu gì — verify-otp xong là redirect thẳng (register) hoặc nhảy màn reset (forgot); mã sai chỉ đổi màu viền các ô không focus + message lỗi.

**Quyết định:**
- `OtpCodeInput` thêm props `success` + `errorNonce`; độ ưu tiên tone đổi thành success > invalid > active: sai là CẢ 6 ô đỏ (kể cả ô đang focus), đúng là CẢ 6 ô viền xanh emerald.
- Keyframes `otp-success-glow` (glow box-shadow emerald + nhấc nhẹ ô, delay tăng dần `index*55ms` = sóng chạy qua 6 ô) và `otp-shake` (rung ngang cả dãy) trong `global.css`, dùng qua `motion-safe:animate-[...]` — tôn trọng prefers-reduced-motion (bỏ animation, màu viền vẫn báo trạng thái).
- Rung retrigger bằng React `key={errorNonce}` trên lưới vẽ (remount lưới thuần hiển thị; `<input>` thật nằm ngoài nên không mất focus).
- `AuthScreen`: state `otpOk`/`otpErrorNonce`; mã đúng → `otpOk=true`, chờ `OTP_SUCCESS_DELAY_MS` (900ms ≈ 5×55 + 360ms keyframes) rồi mới `window.location.assign` (register) hoặc `setMode('reset')` (forgot); mỗi lần sai tăng nonce. Nhánh reset fail `invalid_code` quay về màn OTP cũng tăng nonce.

**Hệ quả:** Chuyển tiếp chậm hơn ~0,9s khi mã đúng — chủ đích cho người dùng thấy mã được xác nhận (cảm giác "mở khóa"). `busy` giữ true trong lúc chờ nên không double-submit, nút gửi lại mã khóa. Keyframes glow đè box-shadow (ring) trong 360ms chạy — cùng tông emerald nên không giật màu. Không đổi API/flow server — thuần UI island.

## ADR-203 — 2026-11-09 — accepted — Banner consent 2 tầng kiểu shadcn card + đồng ý theo nhóm Thống kê/Quảng cáo (supersede phần UI banner của ADR-190; load-after-consent + CSP giữ nguyên)

**Bối cảnh:** owner duyệt mẫu cookie consent kiểu shadcn (card nổi: icon cookie + "Allow all" / "Manage cookies", chụp 09-11) thay bar đáy 2 nút Đồng ý/Không hiện có; muốn người dùng có thể XEM từng nhóm quyền rồi bật nhóm mình chấp nhận hoặc chấp nhận tất cả. Đồng thời audit vn-law-check mục C xếp dữ liệu theo dõi hành vi vào nhóm nhạy cảm (điểm k khoản 1 Điều 4 NĐ 356/2025) — tách nhóm cho phép đồng ý "cụ thể" đúng Điều 9 (thống kê thuần ≠ quảng cáo theo hành vi khoản 8 Điều 28 Luật 91/2025). Nghiên cứu Nouwens (CHI 2020): granular ngay tầng 1 giảm consent 8–20 điểm → granular đặt SAU nút "Tùy chỉnh", tầng 1 giữ tối giản.

**Quyết định:**
- **Banner 2 tầng trong `MarketingPixels.astro`** (vẫn template-in-head + script mount xuống body, giữ gotcha parse5 của ADR-190): tầng 1 = icon cookie lucide + tiêu đề thân thiện "Chúng tôi dùng cookie để cải thiện trải nghiệm của bạn!" + 2 nút ngang "Đồng ý tất cả" (primary) / "Tùy chỉnh cookie" (outline) + link "Từ chối tất cả" NGAY tầng 1 (parity — không giấu từ chối sau Tùy chỉnh). Tầng 2 = popover quyền: hàng "Cookie phiên đăng nhập — LUÔN BẬT" + 2 toggle nhóm (mặc định TẮT, không pre-ticked) + "Chấp nhận tất cả" / "Lưu lựa chọn" / "Từ chối tất cả". Mobile flush inset-x-0 border-t (constraint 12), sm+ card nổi phải w-[400px] rounded-xl shadow.
- **Consent theo nhóm:** localStorage `cvm_consent` đổi sang JSON `{analytics, marketing}`. Nhóm Thống kê = GA4; nhóm Quảng cáo = Meta + OpenAI + GTM (container GTM chỉ chứa tag quảng cáo bổ sung theo ADR-193/194 — thêm tag thống kê vào GTM sau này thì gán lại nhóm). Legacy ADR-190 'granted'/'denied' đọc tương đương bật/tắt cả 2 nhóm (không migration bắt buộc); lần lưu kế tiếp ghi đè JSON mới.
- **Nạp chọn lọc theo nhóm đã đồng ý** — GA4 chỉ nạp khi analytics bật; Meta/OpenAI/GTM chỉ nạp khi marketing bật. Load-after-consent, vùng loại trừ /admin + /mcp/connect + query nhạy cảm (ADR-196) giữ nguyên.
- `/privacy` §7 + bảng mục 2/5 mô tả lại 2 nhóm + nút mới; nút "Đặt lại lựa chọn cookie" sửa điều kiện hiển thị để nhận cả JSON mới (trước chỉ nhận 'granted'/'denied' — sẽ tắt màn với user đã chọn theo nhóm).

**Hệ quả:** Người dùng chỉ bật GA4 mà không bật quảng cáo → mất coverage attribution Meta/OpenAI tương ứng (dự kiến: đa số chọn "Đồng ý tất cả"; Nouwens: tầng 1 đơn giản giữ tỉ lệ consent). Coverage số đo của owner GIẢM so với banner cũ ở nhóm người trước đây bấm "Đồng ý" but giờ chỉ bật Thống kê — đánh đổi cho hợp luật cụ thể hơn + đúng chuẩn checklist vn-law-check. GTM theo nhóm Quảng cáo: ai chỉ bật Thống kê sẽ không có dataLayer event sign_up từ GTM tag. Không đổi CSP, không đổi env/flag, không đổi vùng loại trừ.

**Kiểm chứng:** `npm run build` + `npx vitest` pass; smoke runtime banner 2 tầng (mount → Tùy chỉnh → gạt 1 nhóm → Lưu; reload → pixel đúng nhóm nạp, banner không hiện lại); nút đặt lại /privacy hiện với cả JSON lẫn legacy.

## ADR-204 — 2026-11-10 — accepted — Tách miền chữ ký phiên quản trị `cvm_admin` khỏi mọi token khác ký bằng AUTH_SECRET (vá CRITICAL audit run-2 F01; supersede phần định dạng cookie của ADR-046)

**Bối cảnh:** ADR-046 thiết kế cookie `cvm_admin` = payload base64url `{exp}` + HMAC-SHA256(AUTH_SECRET) "cùng pattern token OAuth state trong `state.ts`". Audit bảo mật run-1 (07-11) và run-2 (10-11, `~/audits/cv-match/run-2`, finding F01) chứng minh đây là lỗ hổng CRITICAL: `GET /api/auth/login` mint OAuth state `{exp, redirect}` ký cùng HMAC(AUTH_SECRET) cho BẤT KỲ ai (state nằm ngay trong `Location` redirect, rate limit 20/15 phút/IP), còn `verifyAdminSession` chỉ kiểm chữ ký + `exp` → state token dùng được làm cookie quản trị trong 10 phút, mint lại vô hạn. Không cần đăng nhập vẫn mở toàn bộ `/admin` + `/api/admin/*`: duyệt đơn = phát hành gói trả phí miễn phí, đọc sổ giao dịch ngân hàng, ghi đè corpus việc làm, khóa user — và mọi hành động ghi audit dưới tên admin thật. Áp dụng CẢ production dù chưa set `ADMIN_USERNAME`/`ADMIN_PASSWORD_HASH`: cổng `/admin` chỉ kiểm HMAC theo AUTH_SECRET, nên "bỏ trống `ADMIN_PASSWORD_HASH` = console tắt" chỉ đúng với form đăng nhập.

**Quyết định:**
- Chữ ký phiên quản trị ký trên `ADMIN_SESSION_DOMAIN + payload`, với `ADMIN_SESSION_DOMAIN = 'cvm-admin-session.v1:'`; payload thêm claim `typ: 'admin'` và `verifyAdminSession` bắt buộc `typ === 'admin'`. Body OAuth state là base64url (không bao giờ chứa `:`) nên không chữ ký state nào khớp được chuỗi có tiền tố; link tải tài liệu (ADR-056) vốn ký chuỗi `docId:userId:exp` khác định dạng. Chiều ngược lại (phiên quản trị dùng làm OAuth state) bị chặn theo.
- Sửa tại điểm quyết định cuối cùng duy nhất: middleware `/admin*`, `hasAdminAccess` của mọi trang console, `adminApiGuard` của mọi `/api/admin/*` và redirect ở `/admin/login` đều gọi `verifyAdminSession` → chỉ đổi `src/lib/auth/admin-session.ts`; `state.ts` giữ nguyên.
- Quy ước từ nay: token mới nào ký bằng AUTH_SECRET PHẢI có tiền tố miền riêng (hoặc định dạng message phân biệt được) — cấm tái dùng "cùng pattern" giữa các loại token.

**Hệ quả:** Mọi cookie `cvm_admin` định dạng cũ (kể cả cookie giả mạo đang lưu hành) mất hiệu lực ngay khi deploy — admin thật đăng nhập lại (TTL vốn 8 giờ). Đổi `v1` → `v2` là cách thu hồi toàn bộ phiên quản trị về sau mà không phải xoay AUTH_SECRET (xoay secret sẽ đá cả phiên user lẫn link tài liệu). Comment "bỏ trống `ADMIN_PASSWORD_HASH` = console tắt" trong `src/lib/admin/index.ts` từ nay mới đúng: không còn đường mint cookie hợp lệ nào ngoài `/admin/login`. Các finding khác của audit run-2 (pre-hijack OAuth, step-up passkey, revocation token MCP…) chưa xử lý trong ADR này.

**Supersedes:** phần "Cookie phiên quản trị `cvm_admin`: payload base64url `{exp}` + HMAC-SHA256 bằng AUTH_SECRET (cùng pattern token OAuth state)" của ADR-046. Phần còn lại của ADR-046 (credentials, form login, rate limit, middleware) giữ nguyên.

**Kiểm chứng:** 4 regression test mới trong `src/lib/auth/admin-session.test.ts` — chạy trên code cũ thì 3 test FAIL (state token được chấp nhận làm phiên quản trị = tái hiện lỗ hổng), trên code mới PASS; `npx vitest` toàn bộ 616/616 pass; worktree sạch (`npm ci` từ lockfile đã commit) `npm run build` pass, `tsc` không thêm lỗi mới (lỗi `roadmap/[matchId].ts:96` có sẵn từ trước, finding F12). E2E trên bundle đã build (`wrangler dev --env staging --local`): state token mint từ `/api/auth/login` → `/admin` 302 về `/admin/login`, `POST /api/admin/orders/:id/confirm` 401; đăng nhập quản trị thật → 303 `/admin`, cookie mang `{"typ":"admin"}`, `/admin` + `/admin/payments` 200.

## ADR-205 — 2026-11-10 — accepted — Công bố kênh liên hệ pháp lý support@viecnhanhai.com trên /privacy + footer mọi trang công khai (đóng finding ĐỎ #1 audit vn-law-check 10/11)

**Bối cảnh:** Audit pháp lý vn-law-check (10/11/2026, mức 3) phát hiện: toàn site không có kênh liên hệ thật — `contactNote` ở `src/pages/privacy.astro` đang là TODO "email đang cập nhật", footer 3 trang công khai (index/pricing/privacy) chỉ có logo + ©. Mọi quyền của chủ thể dữ liệu theo Điều 4 khoản 1 Luật BVDLCN 91/2025 (xem/sửa/xóa/rút đồng ý/khiếu nại) và nghĩa vụ công bố thông tin nền tảng theo Điều 11 Luật TMĐT 122/2025 đều treo vào một email chưa tồn tại. Chủ site là cá nhân chưa đăng ký kinh doanh (ghi nhận tại chính /privacy mục 1) nên chưa có MST/ĐKKD để công bố.

**Quyết định:**
- Chọn địa chỉ **support@viecnhanhai.com** — nhận qua Cloudflare Email Routing (DNS đã quản tại Cloudflare) forward về mailbox cá nhân của chủ dự án; không tạo mailbox riêng, không dịch vụ mail bên ngoài. Việc bật route là thao tác owner ở CF dashboard, code chỉ hiển thị địa chỉ.
- Mức công bố **"tên dự án + email"**: mailto `support@viecnhanhai.com` trong cụm link footer của cả 3 trang công khai + `contactNote` /privacy (bản 1.2 · 10/11/2026) nêu email làm kênh duy nhất tiếp nhận yêu cầu chủ thể. Không công bố tên cá nhân/SĐT/địa chỉ nhà — lộ PII của chủ site; bổ sung đầy đủ theo Điều 11 khi đăng ký hộ kinh doanh/doanh nghiệp.
- Sửa 1 chỗ duy nhất khi đổi địa chỉ: biến `contactNote` (footer 3 trang giữ link tĩnh mailto).

**Hệ quả:** Finding ĐỎ #1 của audit đóng phần "có kênh liên hệ". Thư gửi tới support@ rời Cloudflare về mailbox cá nhân — chủ site tự chịu trách nhiệm phản hồi trong thời hạn Điều 5 NĐ 356/2025 đã cam kết trong chính sách (2/10/15/20 ngày theo loại yêu cầu). Các finding ĐỎ còn lại (#2 xóa tài khoản, #3 điều khoản sử dụng) xử lý ở ADR-206/207.

**Kiểm chứng:** `curl -s localhost /privacy | grep support@` thấy email trong mục 1; footer index/pricing/privacy render mailto; `npm run build` pass.

## ADR-206 — 2026-11-10 — accepted — Xoá tài khoản tự phục vụ DELETE /api/account: hard-delete R2 + D1, giữ orders/audit làm chứng từ (đóng finding ĐỎ #2 audit vn-law-check 10/11)

**Bối cảnh:** /privacy cam kết "dữ liệu lưu cho tới khi bạn yêu cầu xoá" (khoản 4 Điều 5 NĐ 356/2025: xoá trong 20 ngày) nhưng KHÔNG có kênh kỹ thuật nào — grep toàn `src/`, `workers/`, `migrations/` không thấy endpoint/flow xoá tài khoản; `users`, `sessions`, `wallet_items`, `llm_usage`… không có đường xoá. Audit vn-law-check xếp ĐỎ vì mâu thuẫn giữa chính sách công bố và khả năng thực tế.

**Quyết định:**
- Hard-delete tự phục vụ qua `DELETE /api/account` (session + `assertSameOrigin` theo ADR-037), nút "Xoá tài khoản" trong AccountPanel — Cài đặt → Tài khoản (cả /settings mobile lẫn SettingsDialog desktop).
- Thứ tự: dọn R2 TRƯỚC theo 2 prefix `cvs/<userId>/` + `users/<userId>/` (helper mới `deleteAllUserFiles` trong `src/lib/r2.ts`, list phân trang + batch delete) — nếu R2 lỗi thì trả 503 và account còn nguyên để retry; sau đó 1 D1 `batch()` (transaction): xoá tay 2 bảng không FK (`followup_tickets` 0022, `passkey_challenges` 0008) rồi `DELETE FROM users` — toàn bộ bảng còn lại cascade theo FK ON DELETE CASCADE (sessions, profiles + matches/roadmaps/tailored, wallet_items, documents, passkey_credentials, mcp_tokens, oauth_*, job_applications + steps/events, assessment stack, llm_usage, interview_coach…).
- GIỮ có chủ đích: `orders` (chứng từ kế toán/đối soát SePay — chỉ UUID + số tiền + trạng thái, không PII), `sepay_transactions` (không có user_id), `admin_audit_logs` (cố ý không FK từ 0018/0023 — audit sống sót khi user bị xoá). Chọn theo hướng quyền chủ thể tối đa mà vẫn giữ sổ kế toán hợp lệ.
- `DeleteAccountSection` là island riêng (`client:load`) vì AccountPanel SSR tĩnh (ADR-129) không hydrate ở /settings; AlertDialog pattern LogoutConfirmDialog, giữ dialog mở đến khi fetch xong, lỗi hiển thị inline.
- Cookie `cvm_session` xoá `path=/` như logout; phiên chết ngay theo cascade nên gọi lại 401 (idempotent).

**Hệ quả:** Finding ĐỎ #2 đóng. /privacy mục 6 + 8 cập nhật: nút xoá hiệu lực ngay thay vì chỉ "gửi email". Consent cookie vẫn nằm localStorage client (`cvm_consent`, ADR-203) — không đụng được từ server, chấp nhận (không phải dữ liệu cá nhân định danh). UserDefaults các jobs ingest không liên quan user.

**Kiểm chứng:** E2E trên `astro dev` (D1 + R2 local env staging): tạo user test + session thủ công (đúng ADR-036: D1 lưu SHA-256 của session id) + 2 object R2 `cvs/<uid>/e2e-cv-01.pdf`, `users/<uid>/e2e-doc-02.pdf` → `DELETE /api/account` 200 `{"ok":true}` → R2 get 2 object NotFound, D1 users + sessions rỗng, user khác không bị đụng, gọi DELETE lần 2 → 401. Lưu ý môi trường: astro dev chạy `environment: 'staging'` (astro.config.mjs) nên binding STORAGE = bucket `cvmatch-staging`, KHÔNG phải `cvmatch-local` của root config — E2E R2 phải put theo bucket staging.

## ADR-207 — 2026-11-10 — accepted — Trang Điều khoản sử dụng /terms + liên kết ở footer/đăng ký/sitemap (đóng finding ĐỎ #3 audit vn-law-check 10/11)

**Bối cảnh:** Site bán gói credit (ADR-197/198) nhưng không có văn bản nào quy định quyền/nghĩa vụ dịch vụ — không tìm thấy trang terms/tos nào trong `src/pages/`; checkbox đăng ký (ADR-201) chỉ đồng ý Chính sách bảo vệ dữ liệu. Audit xếp ĐỎ theo Điều 11 Luật TMĐT 122/2025 (công bố quy chế hoạt động) và Điều 23 Luật Bảo vệ người tiêu dùng 19/2023 (điều kiện giao dịch chung bằng tiếng Việt).

**Quyết định:**
- Trang `/terms` (bản 1.0 · 10/11/2026) clone pattern `/privacy` (standalone, BrandChip header, `max-w-3xl`, cùng hệ section/typography) với 10 mục bám thiết kế thật: dịch vụ; tài khoản (đủ 15 tuổi); gói việc & thanh toán (giá trọn gói VND, QR, hết hạn 24h, không tự gia hạn, tái dùng kết quả); hoàn tiền (lỗi kỹ thuật → hoàn phần chưa dùng trong 7 ngày làm việc — Điều 31 khoản 2 Luật 19/2023 cho thời hạn xác nhận khiếu nại 3 ngày); nội dung AI chỉ tham khảo (khớp ADR-005); nghĩa vụ user; giới hạn trách nhiệm (trần = tiền gói 30 ngày, không loại trừ trách nhiệm bắt buộc); khiếu nại qua support@; xoá tài khoản (dẫn ADR-206); thay đổi điều khoản (thông báo trước 07 ngày).
- Checkbox đăng ký (ADR-201) nâng cấp: đồng ý CẢ "Điều khoản sử dụng" và "Chính sách bảo vệ dữ liệu cá nhân" (2 link riêng) — đúng Điều 11 Luật TMĐT: điều khoản dịch vụ là văn bản được đồng ý lúc tạo tài khoản.
- Footer 4 trang công khai (index/pricing/privacy/terms) đều có link Điều khoản + mailto support@; sitemap.xml + robots.txt thêm /terms; SEO head riêng (canonical/og viecnhanhai.com/terms).
- Vẫn dán nhãn NHÁP chờ luật sư duyệt như /privacy.

**Hệ quả:** Cả 3 finding ĐỎ của audit vn-law-check 10/11 đã đóng trong code. Tick checkbox đăng ký giờ ràng buộc 2 văn bản — đã đăng ký trước 10/11 không phải đồng ý lại (điều khoản áp dụng "nguyên trạng" cho dịch vụ đang chạy, thông báo thay đổi theo mục 10). Ghi chú staging: edit checkbox (thêm link Điều khoản vào text ADR-201) nằm chồng lên block ADR-201 chưa commit của session song song trong `AuthScreen.tsx` — không tách hunk được, để working tree và commit cùng nội dung đó ngay sau khi ADR-201 vào main; footer/sitemap đã đủ dẫn tới /terms từ commit này.

**Kiểm chứng:** `curl /terms` 200, H1 + phiên bản + email render; link /terms có trên /, /pricing, /privacy (SSR login không có vì checkbox chỉ render mode register — island client-side); sitemap/robots chứa /terms; `npm run build` pass. `npx vitest`: 616/618 — 2 fail ở `src/lib/auth/email-flow.test.ts` (OTP token_hash) do session song song đang sửa `src/lib/auth/identity.ts` (finding F02 audit run-2), không liên quan thay đổi này (batch không đụng module auth nào).

## ADR-208 — 2026-11-10 — accepted — OAuth link vào tài khoản email chưa verify: giữ link nhưng vô hiệu hóa mật khẩu đăng ký trước (vá HIGH audit run-2 F02)

**Bối cảnh:** `/register` tạo tài khoản + `user_emails` (verified_at NULL) cho email bất kỳ mà không cần chứng minh sở hữu. `resolveOAuthUser` khi link OAuth chỉ so khớp email, không xem `verified_at`, và không đụng `password_hash` → kẻ gian đăng ký trước bằng email nạn nhân, chờ nạn nhân đăng nhập Google/GitHub lần đầu thì session rơi vào tài khoản của kẻ gian (mọi dữ liệu nạn nhân nhập → kẻ gian đọc được bằng mật khẩu của mình). Audit run-2 F02 (HIGH).

**Quyết định:** Provider OAuth đã xác minh email nên **link vẫn đúng** (người đăng nhập OAuth là chủ thật). Nhưng nếu `user_emails.verified_at` của email lúc link còn NULL thì mật khẩu hiện tại không thể tin (đặt khi chưa chứng minh sở hữu) → batch link thêm `UPDATE users SET password_hash = NULL`. Email đã verify (chủ thật từng qua OTP) → giữ nguyên mật khẩu. Chủ thật muốn dùng mật khẩu đặt lại qua "quên mật khẩu". Khớp đường lối chống chiếm trước đã có của nhánh OTP (ADR-186: mật khẩu chốt theo người nhập đúng mã).

**Hệ quả:** Kẻ đăng ký trước bằng email người khác mất vĩnh viễn đường vào bằng mật khẩu ngay khi nạn nhân đăng nhập OAuth lần đầu — pre-hijack chết. Tài khoản email-mật khẩu hợp lệ chưa verify bị chủ thật link OAuth sẽ buộc reset mật khẩu một lần (hiếm, chấp nhận được).

**Kiểm chứng:** 2 test mới trong `identity.test.ts` (link unverified → password NULL; link verified → giữ password). `npx vitest` auth 119/119.

## ADR-209 — 2026-11-10 — accepted — Mọi sự kiện đổi credential thu hồi cả MCP PAT + OAuth refresh chain (vá MEDIUM audit run-2 F04)

**Bối cảnh:** Đổi mật khẩu, reset qua OTP, admin revoke-sessions trước đây chỉ xóa `sessions`. PAT thủ công không bao giờ hết hạn (`expires_at NULL`), refresh chain tự gia hạn 30 ngày mỗi lần dùng và không kiểm `users.status` → credential MCP đã lộ sống sót qua đúng biện pháp khắc phục chuẩn (audit run-2 F04). Lock user vẫn cắt truy cập qua JOIN status (ADR-153) nhưng là công cụ mù, reversible.

**Quyết định:** Ba sự kiện trên đều thêm vào cùng `db.batch` hai statement `UPDATE mcp_tokens / oauth_refresh_tokens SET revoked_at = datetime('now') WHERE user_id = ? AND revoked_at IS NULL` (helper `revokeProgrammaticTokensStmts` trong `src/lib/auth/session.ts`; nhánh reset OTP giữ khóa EXISTS tiêu thụ token như các statement cùng batch). User kết nối AI client phải cấp lại token — đúng ngữ nghĩa "đổi mật khẩu vì nghi lộ".

**Hệ quả:** User THẬT đổi mật khẩu định kỳ sẽ phải kết nối lại MCP client (chấp nhận: an toàn hơn việc token sống qua reset). Lock/unlock không đổi (unlock phục hồi token cũ — hành vi giữ nguyên).

**Kiểm chứng:** Test reset trong `email-flow.test.ts` seed PAT + refresh rồi assert cả hai `revoked_at` set sau reset.

## ADR-210 — 2026-11-10 — accepted — Hash mã OTP có khóa bằng AUTH_SECRET (tiền tố miền `otp.v1:`) — vá LOW audit run-2 F26

**Bối cảnh:** OTP 6 số lưu `sha256(userId:code)` không khóa — ai đọc được D1 (backup/snapshot) brute-force 10^6 mã offline ngay, OTP còn sống trong 10 phút cho phép đặt lại mật khẩu (audit run-2 F26).

**Quyết định:** `otpHash` chuyển sang HMAC-SHA256 với `AUTH_SECRET`, message `otp.v1:${userId}:${code}` theo quy ước tách miền của ADR-204. Thiếu `AUTH_SECRET`: fail-closed (không cấp, không xác minh mã nào). Hàm `hmacHex` đưa về `src/lib/auth/codec.ts` làm primitive chung.

**Hệ quả:** Mã OTP đang chờ (< 10 phút, tối đa 1 mã/user/purpose) mất hiệu lực ngay khi deploy — người dùng đang giữa luồng verify/reset phải yêu cầu mã mới. Không đổi schema (`auth_tokens.token_hash` vẫn hex 64).

**Kiểm chứng:** Test register/resend assert `token_hash === hmacHex(AUTH_SECRET, 'otp.v1:…')` VÀ khác công thức sha256 cũ (regression F26).

## ADR-211 — 2026-11-10 — accepted — Đổi tập passkey phải step-up bằng passkey hiện có (vá HIGH audit run-2 F03)

**Bối cảnh:** Gate step-up khi mint token MCP (ADR-097) điều kiện trên `userHasPasskey` — state do chính session sửa được: kẻ cầm session bị cắp XÓA hết passkey (route DELETE chỉ cần session) rồi mint PAT thủ công (không hết hạn) / OAuth chain thoải mái; hoặc ngược lại ĐĂNG KÝ passkey của kẻ đó (ceremony create không cần factor nào của chủ thật) rồi用它 step-up. Cả hai hướng đều biến step-up thành rào rỗng (audit run-2 F03, HIGH; MCP đã bật production).

**Quyết định:** Mọi thay đổi tập passkey phải qua ceremony của factor hiện có:
- **DELETE `/api/auth/passkey/[id]`**: luôn yêu cầu assertion step-up hợp lệ (xóa thì chắc chắn còn ≥1 passkey để xác thực). Thiếu/rác → 403 `passkey_required`.
- **POST `/api/auth/passkey/register/verify`**: user ĐÃ có ≥1 passkey → body phải kèm `stepup` assertion hợp lệ; lần đăng ký ĐẦU TIÊN miễn (không chặn onboarding).
- Gate mint (tokens/authorize) giữ nguyên `userHasPasskey` — giờ vững vì tập passkey chỉ đổi được qua step-up.

**Hệ quả:** UX — thêm passkey thứ hai trở đi và xóa passkey đều phải chạm authenticator thêm một lần (ceremony get). Kẻ chỉ có session KHÔNG còn đường nào biến đổi tập passkey. Client `PasskeyManager` chạy ceremony step-up (reuse options endpoint `/api/mcp/tokens/passkey-options`, challenge purpose `stepup`) trước khi gọi DELETE/register-verify.

**Kiểm chứng:** Test mới trong `stepup.test.ts`: DELETE thiếu/rác/sai-khóa assertion → 403 và passkey còn nguyên. `tsc` + vitest pass.

## ADR-218 — 2026-11-10 — accepted — TokenManager tự render nút "Tạo token" khi không có nút SSR (desktop popup Cài đặt mất toàn bộ lối tạo PAT)

**Bối cảnh:** owner kết nối MCP từ editor cần PAT thủ công, mở Cài đặt (desktop) → Kết nối AI → Access tokens nhưng KHÔNG có nút "Tạo token" nào. Nút duy nhất nằm ở header panel SSR của trang `/mcp` (ADR-109, id `mcp-create-token`), nhưng ADR-184 cho desktop redirect `/mcp` về popup Cài đặt — nút trở nên không thể tới được; island TokenManager trong popup chỉ gắn listener vào phần tử không tồn tại. Mobile vẫn dùng trang `/mcp` bình thường. Cũng làm rõ: chữ "x/y token" trên toolbar là bộ đếm hiển thị của filter, không phải hạn mức — quota thật (MAX_ACTIVE_TOKENS=10, ADR-089) chỉ tính token chưa thu hồi + chưa hết hạn nên 9 token OAuth hết hạn không chặn tạo mới.

**Quyết định:** TokenManager khi mount dò `document.getElementById('mcp-create-token')` — không có (ngữ cảnh popup) thì render nút fallback "Tạo token" (size sm, icon cộng) ở đầu cụm phải toolbar, mở đúng modal tạo ADR-107 (kèm step-up passkey ADR-097 như thường). Trang `/mcp` mobile giữ nguyên nút SSR ở header panel — không render đôi.

**Hệ quả:** Desktop có lại lối tạo token trong chính popup; không đổi API, không đổi `/mcp`. Giới hạn một nút mở modal — listener DOM-lookup cũ giữ nguyên để nút SSR tiếp tục hoạt động.

**Kiểm chứng:** `npm run build` pass; vitest 619/620 — test fail duy nhất (`stepup.test.ts` F03/ADR-211 của session khác đang làm dở, file dirty) không liên quan thay đổi này (đảo chứng: thay đổi chỉ chạm TokenManager.tsx — UI island không dính route passkey).

## ADR-212 — 2026-11-10 — accepted — Cứng hóa toàn bộ luồng tiền SePay sau audit run-2 (F05/F06/F17/F18/F19/F20/F21/F22)

**Bối cảnh:** 8 finding medium/low của audit run-2 (`~/audits/cv-match/run-2`) trên webhook SePay, đối soát đơn, vé "việc" và credit match.

**Quyết định:**
- **F05 — expiry nhất quán:** webhook gọi `expireStaleOrders` trước khi khớp memo (hết tiền về muộn không tự pay đơn >24h tùy việc user có mở trang); `manualConfirm` + nút duyệt admin nhận thêm status `'expired'` — tiền thật về muộn cho đơn hết hạn giờ có đường cộng việc (đúng lời hứa trên UI checkout).
- **F06 — webhook defense-in-depth:** schema SePay cap độ dài mọi chuỗi + `int().nonnegative()` cho tiền/id; `payload_json` cắt 4.000 ký tự; từ chối sớm body khai báo >64KB (413).
- **F21 — fail-closed tài khoản nhận:** thiếu `SEPAY_BANK_ACCOUNT` → không đối soát gì (đối xứng check Apikey), bỏ nhánh "thiếu var = chấp mọi tài khoản".
- **F22 — mismatch không khóa đơn:** giao dịch sai số tiền chỉ ghi sổ + liên kết `matched_order_id`, đơn GIỮ `pending` — giao dịch đúng tiền sau đó vẫn auto-pay. Xóa `markMismatch` (row `mismatch` cũ vẫn duyệt tay được). Supersede mệnh đề "sai tiền → chuyển mismatch" của ADR-198 (mệnh đề 3 điều kiện đối soát còn lại giữ nguyên).
- **F18 — manualConfirm atomic:** 2 statement (set paid + cộng việc) gộp 1 `db.batch`, cộng việc guard EXISTS trên cùng transaction — hết kẽ "paid mà mất việc vĩnh viễn".
- **F17 — cap vé trong SQL:** `bumpTicketGen` thêm `AND gen_x < 3` — counter không thể vượt cap dù N request song song.
- **F19 — credit match tiêu-trước:** `consumeMatchCreditOrFirstRun` 1 statement atomic (điều kiện lượt-đầu-miễn-phí gộp trong WHERE; số trừ = có-credit VÀ đã-từng-chạy) thay check-then-consume sau — chặn TOCTOU web×MCP (2 request cùng đọc "còn 1 credit" rồi cùng chạy). `refundMatchCredit` hoàn khi run không chấm được việc mới nào. Cả 2 kênh `/api/match` và MCP `run_match` dùng chung; `creditsLeft` đọc mới sau run.
- **F20 — giá strict:** `readAmountVnd` chỉ nhận chuỗi thuần chữ số trong biên 10.000–100.000.000, còn lại fallback default — "99.000" không còn thành 99đ.

**Hệ quả:** Row `mismatch` mới không còn sinh ra (status enum giữ cho dữ liệu cũ). Webhook SePay gửi payload trường dài >cap sẽ nhận 400 — không thấy trong dữ liệu thật (chuỗi ngân hàng ngắn). Lượt chạy match đầu tiên tiêu-before nhưng KHÔNG trừ credit; nếu LLM hỏng hết sau khi đã trừ → hoàn 1.

**Kiểm chứng:** `orders.test.ts` viết lại nhánh mismatch (F22: sai tiền giữ pending → đúng tiền pay 1 lần; F05: duyệt expired) + `credits.test.ts` (F17 bump-capped; F19 first-run không trừ / lần hai trừ / hết → từ chối / refund) + `packs.test.ts` (F20). Toàn bộ 628/628 pass, `tsc` sạch.

## ADR-213 — 2026-11-10 — accepted — Đóng 4 finding LLM/ingest của audit run-2 (F11/F27/F28/F29)

**Bối cảnh:** Audit run-2: regex ingest siêu tuyến tính trên JD không cap (F11, nâng từ needs_validation lên confirmed); 2 route extract không ghi usage nhánh fail (F27); chatJson extract thiếu task/userId nên `LLM_MODEL_EXTRACT` bị bỏ qua (F28); 3/9 route LLM thiếu guard ngân sách tháng (F29).

**Quyết định:**
- **F11:** `normalize.ts` cap description 50.000 ký tự TRƯỚC `htmlToMarkdownLite` (truncat 8k sau transform không cứu CPU); trong `markdown-lite.ts` đổi mọi lớp ký tự `[^>]` → `[^<>]` (tag không chứa `<` — chặn backtracking) và thêm `\b` sau tên nhóm tag `<(strong|b)\b`, `<(em|i)\b`, `<code\b`, `<li\b`, `<h([1-6])\b` — `<body>`/`<img>` không khớp nhầm `<b…`/`<i…>`.
- **F27:** catch của `/api/cv` và `/api/wallet/import` ghi `recordUsage(toUsageAttempts('extract', err.attempts))` khi `LlmError` — attempt schema_error/fabrication đốt token thật, trước đây invisible với budget + dashboard.
- **F28:** chatJson của `extractProfile` truyền `task: 'extract', userId` — model đúng theo var + usage quy user.
- **F29:** 3 route thiếu guard (`/api/cv`, `/api/wallet/import`, plan) thêm `guardLlmBudget` y hệt coach — ngân sách tháng giờ chặn đủ 9/9 đường LLM.

**Hệ quả:** JD bệnh học (dày tag hỏng, entity) giờ xử lý tuyến tính; không đổi output với JD thật (16 test cũ pass nguyên). `tsc` sạch.

**Kiểm chứng:** 4 test pathological-input mới (dãy `<` 20k, unclosed strong×2000, anchor-href lặp, `<body>`/`<img>` không bọc nhầm) + toàn bộ 620+ test pass.

## ADR-214 — 2026-11-10 — accepted — Cứng hóa MCP/wallet theo consent đã hứa (F07/F24/F25/F33/F34 — audit run-2)

**Quyết định:**
- **F07:** `get_wallet` (scope `profile:read` — LUÔN được cấp) strip `email/phone/dateOfBirth/location` khỏi basicInfo trước khi trả — khớp lại lời hứa "không gồm thông tin liên lạc" trên trang consent (get_profile đã redact từ trước). Giữ fullName/headline/summary/links nghề nghiệp. Mô tả tool ghi rõ.
- **F24:** `add_wallet_item` basic_info THẬT SỰ chỉ thêm: trường đã có giá trị không bị ghi đè (response liệt kê `skippedExisting`) — token wallet:write lộ không còn đổi được contact của user. Supersede mệnh đề "gộp trường được gửi" của ADR-099 pt.3 theo hướng hẹp hơn, đúng pt.5 "chỉ THÊM".
- **F25:** text consent match:run sửa thành "Mỗi lần chạy thành công trừ 1 lượt AI tìm việc (20 lượt/tài khoản, lượt đầu miễn phí) — giới hạn 3 lần/15 phút" (đúng quota.ts + ADR-189; trước ghi sai "5 lần" và giấu tiêu credit).
- **F33:** redirect sau onboarding sanitize bằng đúng `sanitizeRedirect` của auth ở server (`wallet/index.astro`) + cả 2 bản client (OnboardingBoard, WalletSectionEditor) thêm chặn backslash/control chars — tắt open redirect `/\evil.com`.
- **F34:** `walletSkillSchema.name` cap 200 ký tự — name chảy nguyên văn vào `skill_assessments` (kể cả PK); trước đây không giới hạn.

**Hệ quả:** Agent AI kết nối thấy cấu trúc ví nhưng không thấy/biết contact; muốn đổi contact phải vào app. Test cũ assert hành vi ghi đè được đảo chiều theo semantics mới.

**Kiểm chứng:** wallet-tools.test.ts cập nhật + test F24 mới (skip field đã có, DB khớp); get_wallet assert response sạch contact. 100/100 MCP+wallet tests, tsc sạch.

## ADR-215 — 2026-11-10 — accepted — Công bố + retention dữ liệu thanh toán, xóa tên khỏi title pixel, dọn tài khoản never-verified (F08/F09/F10/F16 — audit run-2)

**Bối cảnh:** Luồng thanh toán SePay/VietQR (ADR-198/199) ship sau /privacy v1.1 mà không cập nhật chính sách; pixel đo lường đọc `document.title` chứa họ tên user; `/register` công khai đẻ tài khoản unverified vĩnh viễn không ai dọn.

**Quyết định:**
- **F08+F10 — /privacy v1.3:** thêm dòng dữ liệu "bản ghi biến động số dư tài khoản nhận" (mục 2); thêm 2 nhóm bên thứ ba "Dịch vụ sinh mã QR chuyển khoản ngân hàng" (VietQR nhận STK/số tiền/mã đơn ngay từ trình duyệt người mua) và "Dịch vụ giám sát biến động số dư ngân hàng" (đối soát); mục 6 ghi retention: giao dịch khớp đơn giữ cho kế toán, KHÔNG khớp đơn nào xóa/khử nhận dạng sau 90 ngày.
- **F10 — retention code:** cron ingest chạy thêm `purgeSepayLedger` (xóa `sepay_transactions` WHERE `matched_order_id IS NULL AND received_at <= now-90d`) — sổ hiện lưu cả giao dịch không liên quan app (PII người chuyển chưa từng dùng dịch vụ).
- **F09:** title trang `/cv/[id]` bỏ họ tên — "CV tối ưu theo vị trí — <tên việc> — Việc Nhanh AI"; pixel GA4/Meta/OpenAI đọc `document.title` mặc định, scope đồng ý chỉ là "trang đã xem".
- **F16:** cron chạy thêm `purgeUnverifiedUsers` — tài khoản `onboarded=0`, email chưa verify, quá 7 ngày → DELETE (FK cascade dọn user_emails/auth_identities). Chặn D1 tích rác từ register công khai (4/15p/IP, xoay IP không giới hạn).

**Hệ quả:** Đăng ký dở dang >7 ngày mất mã OTP cũ (phải đăng ký lại — hợp lý). Sổ giao dịch chỉ còn dữ liệu có mục đích đối soát/kế toán. Không pixel nào còn nhận họ tên.

**Kiểm chứng:** test purgeSepayLedger (xóa đúng unmatched >90d, giữ matched + mới) + purgeUnverifiedUsers (giữ verified/mới, cascade sạch) — 4/4; tsc sạch.

## ADR-216 — 2026-11-10 — accepted — Cứng hóa mutation admin: repair có giới hạn + marker + audit, audit money đủ vết (F14/F15 — audit run-2)

**Quyết định:**
- **F15 — repair remoteok (migration 0025):** SELECT có `LIMIT 500` theo cursor (`?cursor=<id cuối>`, response trả `nextCursor`); cột `jobs.text_repaired_at` làm marker — repair chỉ xét row chưa đánh dấu, row sạch cũng được đánh dấu → idempotent THẬT (trước đây comment tự nhận idempotent nhưng decode 1 lớp/lần khiến chạy lại bóc tiếp entity row double-escaped; partial-failure + rerun = corruption âm thầm); ghi audit `job_repair` (ok + error) — từng là mutation admin duy nhất không audit.
- **F14 — audit money:** confirm 404 (dò/đơn sai) giờ ghi audit `result:'error'` trước khi trả; `writeAdminAudit` bọc `.catch` đúng thiết kế best-effort (trước đây lỗi INSERT audit sau khi credits ĐÃ cộng làm 500 hóa route thành công).

**Hệ quả:** Admin chạy repair theo từng 500 row, lặp tới khi `nextCursor` null. Enum audit + CHECK mở rộng 'job_repair' (rebuild pattern 0023).

**Kiểm chứng:** tsc sạch; admin tests 17/17 (schema test nạp đủ chain migrations gồm 0025).

## ADR-217 — 2026-11-10 — accepted — Provenance deploy + thu hẹp mặt tiền production + dọn lockfile rác (F13/F23/F30/F31 — audit run-2)

**Quyết định:**
- **F13:** `wrangler.jsonc` thêm `build.command: "npm run build"` — MỌI lần upload (kể cả `wrangler deploy` thủ công) tự rebuild từ tree hiện tại, hết ship `dist/` stale. Lưu ý: bound này chặn dist-cũ chứ không ép lockfile — đường deploy chuẩn vẫn là CI (`npm ci` từ lockfile đã commit, deploy.yml); deploy thủ công nên làm từ cây sạch.
- **F23:** production `workers_dev: false` — hostname workers.dev song song (cùng D1 prod) là mặt tiền không giám sát (pixel/GA4 chỉ đo domain chính) và làm phân mảnh passkey rpID/OAuth issuer theo Host header. Rollback đường cũ nếu cần: bật lại flag (1 dòng, config-only).
- **F31:** xóa `bun.lock` khỏi git (commit d719b9a cũ hơn cả passkey/motion — một lệnh `bun install` là tạo ra bộ phân giải thứ tư + tự ghi đè).
- **F30 (một phần):** xóa `pnpm-lock.yaml` untracked (tàn dư sự cố 07-11). PHẦN CÒN LẠI: dọn `node_modules/.pnpm` + `.modules.yaml` trên máy dev — hoãn vì session khác đang chạy `wrangler dev` (đụng node_modules khi dev đang chạy từng gây sự cố ADR-192; chạy khi không còn session nào: `rm -rf node_modules && npm install`).

**F32 (không thực hiện, chờ session khác):** dependency `@animate-ui/react` nằm trong `package.json` **chưa commit** của session song song — không thể gỡ mà không phá việc đang làm dở của họ; giữ nguyên hiện trạng, có ADR này làm vết.

**Kiểm chứng:** `wrangler deploy --dry-run` chạy build hook thành công; staging deploy sau đó thực tế từ worktree sạch commit cuối.

## ADR-219 — 2026-11-11 — accepted — Xóa vĩnh viễn token MCP đã chết: từng hàng (menu "…") + dọn loạt mọi token hết hạn

**Bối cảnh:** owner có 9 token OAuth 60 phút hết hạn nằm lấp danh sách Access tokens (token OAuth mỗi lần kết nối lại lại đẻ row mới) và yêu cầu xóa chúng. Trước đó chỉ có thu hồi soft (row giữ làm lịch sử, ADR-064), hàng hết hạn không có action nào (ADR-109: "expired: chỉ chi tiết") — không có lối dọn.

**Quyết định:**
- Lib `deleteMcpToken(db, user, id)`: hard delete, guard SQL chỉ nhận row `revoked_at IS NOT NULL OR expires_at <= now` — token còn sống phải thu hồi trước. Refresh token của token OAuth tự mất theo FK ON DELETE CASCADE (ADR-089).
- Lib `deleteExpiredMcpTokens(db, user)`: dọn mọi token hết hạn của user — KHÔNG đụng row đã thu hồi còn trong hạn (muốn xóa vĩnh viễn loại đó phải chọn tay từng hàng, giữ vết lịch sử chủ động).
- API: `DELETE /api/mcp/tokens/:id?purge=1` → hard delete (token còn sống → 409 `token_still_active`); không query = thu hồi soft như cũ (back-compat UI hiện tại). `POST /api/mcp/tokens/cleanup-expired` → dọn loạt, rate limit `mcp-token-cleanup` 10 lần/15 phút.
- UI TokenManager: hàng đã chết (hết hạn/thu hồi) nay có menu "…" với "Xóa vĩnh viễn…" (AlertDialog xác nhận, đỏ) — thay cho trạng thái không-menu của ADR-109; nút outline "Xóa hết hạn (n)" ở toolbar khi có ≥1 token hết hạn, AlertDialog hiển thị đúng số lượng.

**Hệ quả:** Lịch sử thu hồi bị xóa mất khi user chủ động purge — chấp nhận vì token đã chết không còn giá trị đối soát; quota (MAX_ACTIVE_TOKENS, ADR-089) không đổi vì chưa từng tính token hết hạn. Bulk chỉ xóa hết hạn, không xóa đã-thu-hồi-còn-trong-hạn.

**Kiểm chứng:** vitest 9/9 tokens.test.ts (token sống chặn 409-guard; đã thu hồi xóa được; hết hạn xóa + refresh cascade; bulk đúng phạm vi user + trạng thái). `npm run build` pass.

## ADR-220 — 2026-11-11 — accepted — Vá 3 kết quả audit run-3: double-credit manualConfirm, credit-mất-trên-đường-lỗi, xoá tài khoản cần xác nhận (supersede phần "chỉ session" của ADR-206)

**Bối cảnh:** Audit run-3 (verification re-run, `~/audits/cv-match/run-3`) adversarial-review chính batch fix: bắt được 2 regression do ADR-212 gây ra + 1 hardening gap ở route xoá tài khoản của ADR-206.

**Quyết định:**
- **REG1 (HIGH — double-credit):** `manualConfirm` stmt cộng việc correlate theo `meta_json` chứa `confirmNonce` (UUID) duy nhất MỖI lần confirm, thay vì `status='paid' AND paid_at IS NOT NULL` (điều kiện đúng với MỌI lần paid đã commit → request thua cuộc trong race 2 confirm vẫn cộng credit lần hai; đã chứng minh bằng sqlite 3+25+25).
- **REG2 (MEDIUM — credit cháy):** cả `/api/match` lẫn MCP `run_match` chuyển consume-match-credit xuống SAU bước validate rẻ (ownership profile) và bọc toàn bộ pha chạy bằng try/catch-finally hoàn credit khi throw/exit sớm — hết đường "trừ credit xong 400/500 không hoàn".
- **REG3 (LOW — race đọc usedCredit):** `consumeMatchCreditOrFirstRun` tính `used_credit` NGUYÊN TỰ trong chính statement UPDATE qua `RETURNING` (cũ đọc lại bằng SELECT riêng, request khác ghi llm_usage vào giữa 2 lệnh có thể khiến lượt-đầu không-trừ nhận refund +1 bừa).
- **Xoá tài khoản (ADR-206 amendment):** `DELETE /api/account` bắt buộc yếu tố xác nhận (rate limit 5/15p): có passkey → step-up WebAuthn; tài khoản mật khẩu → nhập lại mật khẩu; OAuth-only → session + same-origin là tất cả factor user có. Client `DeleteAccountSection` thu thập theo chỉ định của server (403 `confirmation_required` + method). Lý do: xoá tài khoản là hành động hủy diệt credential vĩnh viễn — mạnh hơn xoá 1 passkey (vẫn cần step-up theo ADR-211).

**Kiểm chứng:** test mới — account 3 case (mật khẩu sai/đúng, passkey rác assertion, OAuth-only), manualConfirm loser-batch no-op; toàn bộ 643/643 pass, tsc sạch.

## ADR-222 — 2026-11-11 — accepted — Match hết bỏ-job oan vì JD cắt 3000 ký tự mất mục Skills + guard khớp chữ một chiều (postgres ≠ PostgreSQL)

**Bối cảnh:** Job Yuno `05c842c4` (Technical Account Manager) bị `/api/match` bỏ qua với log "Tất cả LLM provider đều thất bại". Sự thật: provider đầu (gateway bulk) TRẢ LỜI ĐÚNG — JD yêu cầu PostgreSQL thật — nhưng bị guard ADR-005 chặn oan rồi rotate sang 2 provider key chết (gemini 400, groq 401 — đã hỏng từ 31-10) → hết provider → job rớt. Hai lớp lỗi chồng nhau, chứng minh bằng D1: description dài 4965 ký tự, "PostgreSQL" nằm ở offset 4287 — SAU mốc cắt prompt 3000 (`MAX_JOB_DESCRIPTION_CHARS`), trong khi tag skills RemoteOK chỉ có "postgres".

**Quyết định:**
- **Tăng `MAX_JOB_DESCRIPTION_CHARS` 3000 → 6000** (`src/lib/llm/match-jobs.ts`): JD RemoteOK ~5000 ký tự có tới 2/3 đầu là marketing công ty — mốc 3000 cắt mất luôn mục "Skills You Need" (yêu cầu kỹ năng thật). Prompt và validate dùng chung hằng số nên nâng một chỗ là hai tầng cùng thấy. Token input tăng ~1,5k/JD dài — chấp nhận ở tier bulk.
- **`skillSeenInText` khớp theo TỪ hai chiều ≥3 ký tự** (`src/lib/llm/fabrication.ts`): giữ exact-substring như trước, bổ sung tách văn bản thành word (`[^a-z0-9+#]+`) và công nhận "postgres" (JD) ≈ "PostgreSQL" (model chuẩn hóa tên) một trong hai chiều chứa — cùng chuẩn `skillKnown` đã dùng cho matchedSkills vs profile từ trước ("React" ≈ "ReactJS"); áp chung cho extract (CV gốc), missingSkills, skillLevelGaps.

**Hệ quả:** Guard nới một mức có chủ đích — "Java" claimed sẽ được công nhận khi JD chỉ viết "JavaScript" (một bên chứa bên kia); chấp nhận vì cùng mức lỏng `skillKnown` đã vận hành ổn, đổi lại hết rotate oan tốn 3 call/job và mất kết quả match thật. Không phải model bịa: nó nói đúng, guard không tìm thấy bằng chứng vì JD bị cắt.

**Kiểm chứng:** vitest fabrication + match-jobs 39/39 (thêm 2 test: postgres↔PostgreSQL gap pass, node↔Node.js missing pass; Kubernetes-việc-JD-không-nhắc vẫn vi phạm).

## ADR-223 — 2026-11-09 — accepted — Gỡ hoàn toàn dark mode: app chỉ còn light; vô hiệu vĩnh viễn biến thể `dark:` (supersedes phần "theme 3 chế độ" của ADR-065)

**Bối cảnh:** owner quyết định bỏ hẳn dark mode. Trước đó dark bật được qua 3 cửa: (1) nút ThemeToggle (topbar desktop + mobile header của Base, topbar AdminLayout, góc panel form /login); (2) droplist "Chủ đề màu" Sáng/Tối/Theo hệ thống ở Cài đặt → Giao diện (popup + trang /settings mobile); (3) 4 script pre-paint (Base, Auth, AdminLayout, admin/login) tự gắn class `.dark` lên `<html>` theo `localStorage.theme` hoặc màu hệ điều hành. Biến thể Tailwind `dark:` chạy kiểu class (`@custom-variant dark (&:where(.dark, .dark *))`) với ~240 class `dark:` trên 40 file + block token `.dark` trong `global.css` + rule scoped `.dark .board-page`.

**Quyết định:**
- Gỡ cả 3 cửa: xóa `ThemeToggle.tsx`; `AppearanceSettings` chỉ còn row "Thanh bên mặc định" (mục Giao diện giữ tên); script pre-paint bỏ phần theme (Base giữ phần sidebar pre-paint, 3 shell kia xóa nguyên script); meta `theme-color` mỗi shell còn 1 giá trị không media = token `--background` light `#f5f7fb` (trước đó lệch token: `#f8f9ff` canvas cũ ADR-066, `#fafafa` zinc cũ); `:root` thêm `color-scheme: light` (giống landing) — KHÔNG dùng `only light` để không chặn tính năng tự-tối mà người dùng tự bật trong trình duyệt.
- Strip mọi class `dark:` (kể cả biến thể xếp chồng `lg:dark:`) + xóa block token `.dark`, `.dark ::selection`, `.dark .board-page` — bằng tool tách token có đếm ngoặc, không dùng sed: sed đã chứng minh nuốt `;` của `@apply` (global.css), cắt dở token có `=` trong arbitrary value (`tabs.tsx`), sót biến thể xếp chồng (`admin/jobs.astro`).
- **`@custom-variant dark` KHÔNG xóa trắng mà vô hiệu: `@custom-variant dark (&:not(*));`** Bằng chứng: Tailwind v4 không giới hạn source nên quét cả `docs/` và `.agents/skills/` — CSS build có `dark\:bg-gray-800`, `dark\:scale-0`, `dark\:rotate-0` chỉ xuất hiện trong `.agents/skills`; component shadcn upstream (`npx shadcn add`) luôn kèm class `dark:`. Xóa trắng thì Tailwind rơi về biến thể mặc định theo media query màu hệ điều hành → các token đó sinh `@media (prefers-color-scheme: dark)` → user OS tối dính style tối lẻ tẻ trên token sáng. `(&:not(*))` không bao giờ khớp → class `dark:` còn sót/mới thêm chỉ là code chết vô hại.
- Không cờ bật/tắt; không migration: key `localStorage.theme` ở máy user cũ (có thể đang là `dark`) để nguyên vì không còn code nào đọc — user đang chọn Tối tự về light ở lần tải trang kế tiếp.
- Cổng kiểm `scripts/check-no-dark.sh` (`switches` / `all` / `--dist`) — bắt buộc chạy lại sau mỗi `npx shadcn add` hoặc khi chép component ngoài vào; strip class `dark:` trước khi commit.

**Hệ quả:** app luôn light kể cả khi hệ điều hành ở chế độ tối. Rollback = `git revert` các commit ADR-223. Muốn có dark lại phải thiết kế token mới từ đầu (không khôi phục ~240 class cũ) và dùng key localStorage MỚI (không dùng lại `theme` vì còn giá trị cũ mồ côi ở máy user). `next-themes` (không file nào import) gỡ khỏi dependencies. `bun.lock` (đang được track, trái rule #15) không đụng — dọn ở task riêng.

**Kiểm chứng (phase 1 — gỡ công tắc):** `scripts/check-no-dark.sh switches` PASS (chạy trên main chưa sửa thì FAIL đủ 9 mục — đối chứng âm); `tsc --noEmit` không thêm lỗi (1 lỗi có sẵn ở `api/roadmap/[matchId].ts` từ trước); vitest 612/612; `npm run build` PASS. Visual gate trên server build riêng (wrangler dev port 8788, snapshot D1 local, Playwright + ImageMagick): ma trận 27 route × 2 viewport × 2 màu hệ điều hành — (G1) sau phase 1, 54/54 cặp light vs OS-đôi giống hệt (AE=0), kể cả landing/pricing vốn fixed-light từ trước (đối chứng dương: trước phase 1, 51/54 cặp khác nhau → giả lập màu hệ điều hành hoạt động thật); diff B0-light vs P1-light chỉ nằm ở vùng nút toggle gỡ bỏ + row/droplist Cài đặt, không layout vỡ. Kiểm chứng phase 2 (strip + vô hiệu variant) ghi ở commit kế tiếp.

**Kiểm chứng (phase 2 — strip + vô hiệu variant):** tool tách token (đếm ngoặc, không sed) gỡ đúng 236/237 token class (token còn lại là 1 comment — sửa tay); chạy lần 2 = 0 token (idempotent); `lg:dark:*` (admin/jobs) và `dark:group-data-[variant=line]/tabs-list:…` (tabs.tsx) bị xóa trọn token, sibling non-dark + `;` của `@apply` nguyên vẹn; không sinh class rỗng/khoảng trắng kép. `check-no-dark.sh all` PASS (nguồn) và `all --dist` PASS (CSS build: 0 media query màu, 0 output `:where(.dark…)`, mọi selector `dark\:` chứa `:not(*)` never-match; JS chỉ còn chuỗi thư viện sonner/pdfjs đã allowlist). Visual gate 54/54 cặp P2-dark ≡ P2-light (AE=0); P2-light ≡ P1-light ở 51/54 cặp — 3 cặp còn lại (admin, admin mobile, admin payments) chênh đúng vùng bảng nhật ký admin do chính máy chụp đăng nhập thêm giữa 2 lượt (soát ảnh crop: chỉ thêm dòng log 17:18, style/layout giống hệt). Vitest 612/612; tsc không thêm lỗi.

## ADR-225 — 2026-11-13 — accepted — Mua gói việc chuyển vào app: trang /nap-viec 2 bước (chọn gói → QR), /pricing chỉ còn marketing CTA; chip việc + lỗi hết vé có nút 1-click nạp (supersedes phần UI mua của ADR-198; ADR-197/đối soát giữ nguyên)

**Bối cảnh:** owner duyệt chuyển hướng mua hàng — "click mua ở trang user sẽ chuyển hướng vào trang dashboard để user thực hiện trong dashboard". Trước đây nút mua trên /pricing POST /api/orders tạo đơn NGAY ở trang public rồi redirect sang /checkout/:code (trang riêng, ngoài app shell); trong app chỉ có link chữ "Nạp thêm" hiện KHI số việc về đúng 0, còn lỗi 429 hết vé khi tạo CV chỉ là câu chữ "xem trang Giá cả" — 2 lỗ funnel doanh thu ở thời điểm ý định mua mạnh nhất.

**Quyết định:**
- **Trang `/nap-viec`** (private, KHÔNG ép onboarding — kế thừa chính sách /checkout ADR-198): 2 bước trên 1 trang — (1) số dư hiện tại + đơn pending còn hạn "Tiếp tục" + chọn gói, (2) sau khi bấm "Thanh toán chuyển khoản" mới POST /api/orders rồi hiện QR VietQR + đếm ngược TTL 24h + poll trạng thái (tái dùng CheckoutStatus). Đơn chỉ tạo khi user đã ở trong app — TTL chạy từ ý định thật, không đẻ đơn rác từ khách tò mò bấm thử /pricing.
- **`?pack=` sống qua login**: CTA /pricing đã đăng nhập → `/nap-viec?pack=…` chọn sẵn; chưa đăng nhập → `/login?redirect=` (encodeURIComponent — sanitizeRedirect ADR-089 giữ nguyên query). **`?code=`** vào thẳng bước thanh toán (deep link); route `/checkout/:code` cũ chỉ còn redirect 302 cho link đã phát hành.
- **Backend 0 đổi logic**: POST /api/orders chỉ thêm `expiresAt` + đổi `checkoutUrl` → `/nap-viec?code=…`; webhook/đối soát 3 điều kiện/markPaid/admin giữ nguyên (ADR-198/212).
- **Đóng 2 lỗ funnel**: chip "việc" trên /dashboard click-được MỌI LÚC → /nap-viec (trước chỉ hiện link khi về 0); lỗi 429 `followup_credits_exhausted` khi tạo CV ở cả 4 call site (jobs/[id], ApplicationBoard, ApplyBriefPage, BatchApplyBar) có nút action "Nạp việc" trong toast/dialog → /nap-viec (helper `src/lib/topup.ts` gắn error code máy ADR-037 vào Error).
- **Xóa `PricingBuyButton`** (island POST ở trang public) — /pricing thuần marketing.

**Hệ quả:** Giao dịch mua nằm gọn trong app shell cạnh số dư; đơn pending được tiếp tục thay vì bỏ (createOrder vốn reuse cùng gói). Session song song đang làm trang /credits (ADR-224 — vé việc còn hạn) COMPLEMENTARY: /credits = xem số dư/vé, /nap-viec = mua; hai route tách riêng, không đụng file.

**Kiểm chứng:** vitest thêm `listPendingOrdersForUser` (chỉ pending còn hạn của đúng user, mới nhất trước, loại paid/expired/user khác); build + smoke staging xem commit batch.

## ADR-224 — 2026-11-13 — accepted — Trang /credits thống kê lượt dùng & credit cho user: stat strip số dư + vé đang mở (tiến độ 5 hạng mục) + lịch sử mua + lượt dùng tháng; composition layer credits-stats.ts, KHÔNG ledger mới

**Bối cảnh:** credit đã chạy ở 3 tầng (ADR-189 lượt AI 20, ADR-197 vé việc 3 + ticket 30 ngày, ADR-198 mua SePay) nhưng user chỉ thấy 2 chip nhỏ trên /dashboard — không có chỗ xem chi tiết: vé đang mở tiến độ bao nhiêu, đã mua gì, tháng này dùng bao nhiêu lượt. Owner chốt hướng sau khi xem 3 lựa chọn (popup Settings ADR-185 / tab /wallet / trang riêng): **trang riêng `/credits`** kiểu editorial, dữ liệu **đầy đủ** (số dư + vé + lịch sử mua + dùng tháng), và **không** thêm bảng ledger.

**Quyết định:**
- **`/credits` SSR private, không ép onboarding** (middleware PRIVATE_PREFIXES;FORCE_ONBOARDING không chứa). Layout editorial dùng rộng (HC#12b): header + stat strip 3 ô số lớn (idiom /dashboard: lượt AI còn amber-warn khi ≤3, vé còn indigo, lượt đã dùng tháng emerald) → Vé đang mở (3/5 cột, mỗi vé 5 progress bar x/3 precompute width — HC#13) + Tháng này đã dùng (2/5 cột, bar theo feature dùng nhiều nhất) → Lịch sử mua full-width (divide-y rows, pending lên đầu + link "Tiếp tục thanh toán" → /nap-viec?code=…).
- **Composition layer `src/lib/credits-stats.ts`**: `getCreditsOverview(db, userId, balances?)` gom 4 nguồn (users / followup_tickets / orders / llm_usage) thành 1 payload — trang /credits và `GET /api/credits/overview` (mirror /api/mcp/overview) cùng gọi; MCP tool/widget sau này tái dùng. Balances truyền từ SessionUser khi caller đã có (tiết kiệm 1 query).
- **Service module giữ query bảng mình**: `listActiveTickets` (JOIN jobs lấy title) vào credits.ts; `monthUsageByTask` (GROUP BY task, cùng điều kiện countMonthSuccess: ok + không cache) vào llm/usage.ts. Riêng orders SELECT đặt ngay credits-stats.ts vì billing/orders.ts là write-path session /nap-viec đang mở rộng (ADR-225) — read-only không đụng module đó.
- **KHÔNG ledger credit_events**: số dư lấy thẳng users (chính xác tuyệt đối); "đã dùng tháng" là proxy đếm llm_usage (gần đúng — gồm cả lượt miễn phí đầu + lượt được hoàn; ghi chú methodology ngay trên UI). Muốn audit trail chính xác từng biến động thì mở ADR mới.
- Nav "Lượt dùng" nhóm Ví & hồ sơ (desktop Base.astro + drawer MobileNav, icon TiTicket; KHÔNG vào bottom tab bar 4 mục chính); chip "X/20 lượt AI" trên /dashboard deep-link sang /credits (chip "N việc" đã trỏ /nap-viec từ ADR-225). CTA "Nạp việc" trên /credits chỉ hiện khi BILLING_ENABLED.

**Hệ quả:** /credits = xem, /nap-viec = mua (ADR-225) — complementary, link chéo 2 chiều (pending order trên /credits trỏ /nap-viec?code=). Lịch sử mua cap 20 đơn gần nhất. Vé hết hạn bị dọn theo ensureTicket nên danh sách chỉ toàn vé còn hạn (đúng语义 "đang mở").

**Kiểm chứng:** build + vitest pass; smoke wrangler dev local: /credits redirect login khi chưa có session; đủ 4 section + empty state từng panel; progress bar % + status đơn render đúng với data mẫu.


## ADR-226 — 2026-11-13 — accepted — Đổi tên nút chạy matching thành "Tìm việc mới"; skeleton THAY THẾ danh sách chờ quyết định khi chạy (hết xếp chồng 2 khối)

**Bối cảnh:** Trên /dashboard khi một lượt matching đang chạy (bấm tay hoặc auto-run ADR-044), UI hiển thị ĐỒNG THỜI skeleton "Đang tìm và chấm điểm việc phù hợp…" XẾP TRÊN danh sách kết quả cũ — owner thấy như nội dung bị nhân đôi. Owner đánh giá lại bản chất tính năng: đây là "làm mới / cập nhật việc" (tìm thêm việc mới + chấm điểm lại), nên (1) skeleton phải thay thế danh sách trong lúc chạy, (2) nhãn nút phải nói đúng mục đích: "Tìm việc mới".

**Quyết định:**
- **Gộp skeleton + danh sách:** wrapper danh sách chờ quyết định thêm `id="todo-section"`; handler `.run-match-btn` ẨN CẢ KHỐI này khi mở `#match-skeleton` (giữ scrollIntoView); 3 nhánh lỗi (API lỗi / updated=0 có failed / catch) hiện lại danh sách + ẩn skeleton; nhánh thành công giữ reload sau 600ms — SSR lại thì skeleton về hidden. Danh sách cũ chỉ tạm ẩn, không bao giờ mất.
- **Đổi nhãn nút** "Chạy đối chiếu mới" / "Chạy đối chiếu ngay" (header + empty-state + all-decided) → "Tìm việc mới"; spinner trong nút "Đang đối chiếu…" → "Đang tìm việc…". Khái niệm "đối chiếu" giữ ở chỗ mô tả KẾT QUẢ: stat "Đối chiếu gần nhất", "Chưa có lượt đối chiếu nào", toast "Đã đối chiếu X việc làm".
- **Đồng bộ copy chỉ dẫn** đang trỏ tên nút cũ: /overview (2 chuỗi empty-state), /wallet (mô tả tab CV tối ưu), description MCP tool `run_match` (chỉ text — MCP worker cần deploy lại để hiển thị, không đổi logic).
- **Xóa hẳn `#match-status`** (follow-up cùng ngày, ý owner): sau khi skeleton thay danh sách, dòng trạng thái riêng "Đang phân tích và chấm điểm…" dưới nút là thừa — trong lúc chạy chỉ còn spinner "Đang tìm việc…" trên nút + text trong skeleton; lỗi vẫn báo qua toast (sonner) vốn đã có từ trước, bỏ cả 3 nhánh `status.textContent` lỗi.

**Hệ quả:** Trong lúc chạy user thấy MỘT khối loading đúng vị trí danh sách; auto-run ADR-044 và ?welcome=1 đi qua cùng handler nên tự hưởng hành vi mới. BatchApplyBar (thanh nổi theo selection) không đụng — checkbox ẩn theo danh sách, reload sau chạy thì reset selection như trước. Trùng số ADR lần nữa trên main: ADR-224 đã bị session song song (trang /credits, nhắc trong ADR-225) giữ chỗ khi file mới ghi tới 225 — ADR này mở số 226.

**Kiểm chứng:** `npm run build` PASS (chạy lại sau khi xóa #match-status); `npx vitest run` 646/646. Smoke runtime để owner tự refresh lại /dashboard trên dev server (cần session đăng nhập): bấm "Tìm việc mới" → danh sách biến mất, chỉ còn skeleton; lỗi provider → danh sách hiện lại.

## ADR-227 — 2026-11-13 — accepted — /credits redesign theo owner: số dư hiển thị kiểu QUOTA (bar % còn lại, tham chiếu panel Codex), thống kê theo tính năng gom thành 1 chart TOGGLE Vòng tròn/Cột ngang do user cuối chọn (supersede phần hiển thị của ADR-224 — data layer credits-stats.ts giữ nguyên)

**Bối cảnh:** owner xem panel quota Codex (bar "% left" + đếm ngược reset) → muốn /credits hiển thị kiểu đó; phần "Tháng này đã dùng" dạng list bar từng dòng thì gom thành MỘT chart. Owner chốt thêm: kiểu hiển thị chart do USER CUỐI tự chọn (toggle). Thực hiện SAU khi session ADR-224 commit xong (11af909) — không đụng code dở.

**Quyết định:**
- **Quota panel thay stat strip 3 ô số** (ADR-224 cũ): "Lượt AI tìm việc" = bar % CÒN LẠI (mẫu số MATCH_CREDITS_DEFAULT) + `X% còn` bên phải (emerald → amber khi ≤3 lượt, cảnh báo sớm giữ nguyên); "Vé việc" = dòng giá trị `{N} việc` + mô tả vé đang mở — KHÔNG vẽ bar (vé mua không giới hạn trên, không có mẫu số; giống dòng "Paid credits" của panel tham chiếu). KHÔNG gắn đếm ngược reset giả: lượt AI không tự hồi (grant một lần khi onboarding) — timer thật duy nhất là countdown 30 ngày mỗi vé (panel "Vé đang mở" giữ nguyên) và "Lượt dùng tháng" reset theo lịch tháng.
- **Chart toggle** `UsageChart.tsx` (island mới, `client:load`): mặc định **Vòng tròn** (donut SVG tự vẽ — stroke-dasharray trên circle r=56, tổng lượt ở tâm + legend màu kèm số + %), đổi sang **Cột ngang** (bar fill màu theo feature); lựa chọn nhớ bằng localStorage `credits-usage-chart-view` (đọc sau mount — SSR luôn render donut, tránh hydration mismatch). Màu cố định hex theo tính năng (indigo/violet/sky/amber/rose/emerald) vì SVG stroke không dùng được class tailwind động. KHÔNG thêm chart lib — SVG thuần, bundle nhẹ (Workers).
- Chú thích "chỉ tính lượt chạy thật, không tính cache" chuyển vào chân chart; header panel có chip tổng `{monthTotal} lượt`.

**Hệ quả:** Data layer `getCreditsOverview`/`monthUsageByTask` (ADR-224) giữ nguyên — redesign thuần trình bày `credits.astro` + island mới. statCellCls/usageViews (bar list) xóa.

**Kiểm chứng:** build + vitest (xem commit); smoke staging: /credits render quota bar + donut, toggle sang cột ngang, reload giữ lựa chọn.

## ADR-228 — 2026-11-13 — accepted — /nap-viec redesign business layout: bỏ cột hẹp max-w-2xl, dùng rộng max-w-6xl 2 cột — cột marketing đẩy quyết định mua (5 công cụ trong mỗi vé + band cam kết) + panel checkout sticky phải; card gói giàu thông tin (+N việc to, giá/việc, badge Tiết kiệm %)

**Bối cảnh:** owner chê trang /nap-viec (ship ADR-225) "nhìn vào 2 cái thì chả biết có tính năng gì mới để thúc đẩy user mua gói" + layout cột hẹp căn giữa (max-w-2xl — sai HC#12b đã nhắc 2 lần). Card gói cũ chỉ có tên gói + tagline + giá — không nói user mua được GÌ.

**Quyết định:**
- **Layout 2 cột dùng rộng `max-w-6xl`** (idiom /pricing owner đã duyệt): header band (H1 "Mỗi việc = trọn bộ công cụ lấy việc đó." + sub + chip số dư N việc · X/20 lượt AI + link Chi tiết lượt dùng → /credits) → grid `lg:grid-cols-[minmax(0,1fr)_400px]`: cột trái marketing ("Mỗi việc bạn mở gồm" 5 feature items icon+mô tả facts ADR-197 + band "Không ưng thì không mất" 4 cam kết: 30 ngày / tạo lại miễn phí 2 lần / tự xác nhận ~1 phút / hoàn tiền 7 ngày làm việc), cột phải panel checkout sticky (`lg:sticky lg:top-6`, mobile đứng TRƯỚC để mua nhanh, flush không viền — HC#12).
- **Card gói giàu thông tin** (TopupFlow): "+N việc" cỡ 26px là sản phẩm chính, tên gói thành label nhỏ, giá + **giá/việc** (perJobVnd như /pricing), badge "Tiết kiệm X%" absolute -top cho gói per-job rẻ hơn (tính từ amountVnd/credits thô: pack_25 ≈ 20%); % + label precompute ở frontmatter page (HC#13), island chỉ render.
- Backend 0 đổi: POST /api/orders, poll CheckoutStatus, ?code=/?pack=, đơn pending "Tiếp tục" giữ nguyên (ADR-225).

**Hệ quả:** /nap-viec = landing chuyển đổi trong app; /pricing giữ vai marketing public; /credits giữ vai thống kê (ADR-224/227). Không đụng FDD 8.4 (flow 2 bước 1 trang không đổi — thuần presentation).

**Kiểm chứng:** build PASS + vitest; smoke wrangler dev local screenshot 2 viewport (desktop 2 cột sticky + mobile stack mua-trước, badge tiết kiệm + giá/việc hiển thị đúng).

## ADR-229 — 2026-11-13 — accepted — /nap-viec chuyển kiểu SUBSCRIPTION: 2 card lớn tự chứa (giá + checklist + CTA riêng, tham chiếu pricing ChatGPT/Claude), bấm mua tạo đơn rồi sang TRANG CHECKOUT RIÊNG /checkout/:code (hồi sinh route) — chia lại TopupFlow thành PackCards + CheckoutPanel (supersedes flow "2 bước 1 trang" của ADR-225 và layout marketing 2 cột của ADR-228)

**Bối cảnh:** owner xem /nap-viec (ADR-228 vừa ship) → đổi ý hướng: "làm thành 2 cái này thôi giống kiểu subscription như ChatGPT/Claude, click vào mua thì trỏ sang trang checkout" (kèm ảnh pricing OpenAI). Trang chọn gói và trang thanh toán tách rời — mỗi card gói tự chứa đủ giá trị + CTA riêng, không còn radio chọn gói + nút chung + QR inline.

**Quyết định:**
- **`/nap-viec` = trang chọn gói subscription**: header gọn (H1 "Chọn số việc bạn đang săn" + sub + chip số dư N việc · X/20 lượt AI + link /credits) + grid `md:grid-cols-2` 2 card tự chứa: tên + tagline, giá to + "một lần", "+N việc · giá/việc", checklist 4 bullet (5 công cụ / 30 ngày / tạo lại 3 lần / QR tự xác nhận), CTA "Mua <tên gói>". Gói per-job rẻ hơn = featured: viền primary/50 + badge "Tiết kiệm X%" + CTA primary tím (idiom /pricing owner duyệt). Layout dùng rộng max-w-6xl (HC#12b).
- **CTA tạo đơn → redirect `/checkout/:code`**: POST /api/orders giữ nguyên (đơn chỉ tạo khi bấm — TTL từ ý định thật, ADR-225 giữ); sau tạo đơn `location.href` sang checkout. Đơn pending hiện dưới cards (link "Tiếp tục" → /checkout/:code). `?pack=` highlight card (ring) — intent /pricing sống; `?code=` SSR redirect 302 sang /checkout/:code (link cũ không chết).
- **`/checkout/:code` hồi sinh thành trang thanh toán riêng** (ADR-225 từng biến thành redirect): SSR `getOrderForUser` — đơn không tồn tại/user khác → 302 /nap-viec; render island `CheckoutPanel` (QR VietQR + đếm ngược TTL + poll CheckoutStatus + "← Chọn gói khác"). Private, không ép onboarding (ADR-198 giữ).
- **Chia TopupFlow.tsx (xóa)**: bước 1 → `PackCards.tsx`, bước 2 → `CheckoutPanel.tsx` (export `TopupOrderView` dời sang đây). 0 đổi backend.

**Hệ quả:** 3 trang tách vai rõ: /pricing marketing public → /nap-viec chọn gói trong app → /checkout/:code thanh toán. FDD 8.4 cập nhật theo flow mới. Mobile: card là data panel (được viền — HC#12), checkout trang riêng max-w-2xl (focus 1 việc — ngoại lệ hẹp của HC#12b vì là trang thao tác đơn, không phải trang marketing).

**Kiểm chứng:** build PASS, vitest 646/646; smoke wrangler dev local: /nap-viec 2 card + badge + giá/việc, ?code= redirect 302 /checkout/:code, POST /api/orders thật → /checkout/:code render QR + countdown; screenshot 2 viewport.

## ADR-230 — 2026-11-13 — accepted — TTL đơn thanh toán 24h → 5 PHÚT + bỏ danh sách "Đơn chờ thanh toán" khỏi /nap-viec; header /nap-viec tối giản "Nâng cấp gói" (supersedes phần TTL + pending-list của ADR-198/225/229)

**Bối cảnh:** owner duyệt flow subscription (ADR-229) xong then chỉnh 2 điểm: xóa section "Đơn chờ thanh toán" dưới cards, và "set giới hạn thanh toán trong 5p thôi" — TTL 24h cũ cho phép gom đơn chờ lâu, không còn hợp flow mua-tức thời (quét QR ngay tại trang checkout).

**Quyết định:**
- **`ORDER_TTL_MINUTES = 5`** (thay ORDER_TTL_HOURS = 24): `createOrder` INSERT `datetime('now', '+5 minutes')`; expireStaleOrders/webhook vẫn hết hạn lazy như trước (F05 ADR-212). MAX_PENDING_ORDERS = 3 giữ.
- **Bỏ pending-list trên /nap-viec** (PackCards mất prop pendingOrders): TTL 5p khiến list gần như luôn rỗng; user bỏ dở → bấm mua lại, createOrder reuse đơn pending cùng gói (không đẻ rác). `listPendingOrdersForUser` giữ trong orders.ts (có test — /credits hoặc tương lai dùng lại).
- **Đồng bộ text TTL mọi nơi**: CheckoutPanel "quá 5 phút" + countdown định dạng mm:ss; CheckoutStatus expired "(5 phút)"; message 429 too_many_pending; comment webhook F05; **/terms bump 1.1 · 13/11/2026** "đơn chưa nhận tiền tự hết hạn sau 5 phút".
- Header /nap-viec tối giản chỉ còn H1 "Nâng cấp gói" (bỏ eyebrow + mô tả + chips số dư — commit riêng 2da1ce1).

**Hệ quả:** Tiền chuyển khoản về MUỘN hơn 5 phút (webhook trễ/ngân hàng chậm) → đơn đã expired → không tự khớp, vào sổ SePay unmatched/mismatch — admin duyệt tay như cơ chế sẵn có (ADR-198/199). Đây là trade-off owner chấp nhận: ưu tiên đơn tươi, xác nhận tự động trong cửa 5p.

**Kiểm chứng:** build PASS, vitest 646/646 (test createOrder đổi title TTL 5 phút — assert behavior không đổi); smoke local: /nap-viec không còn section pending, đơn mới expires_at = now+5 phút.

## ADR-231 — 2026-11-13 — accepted — Card gói /nap-viec redesign theo reference ChatGPT Go/Plus của owner: CTA pill đặt TRƯỚC giá, badge pill phải thay absolute, tính năng icon outline từng mục, card nổi bật nền tint thay viền đậm (supersedes phần card composition của ADR-229)

**Bối cảnh:** owner gửi ảnh reference (trang plan ChatGPT Go/Plus) yêu cầu "design lại cả 2 card giống như ảnh". Card ADR-229: badge absolute -top, giá ngay sau tagline, checklist checkmark đồng nhất + divider, CTA dưới cùng — khác thứ tự và nhịp reference.

**Quyết định:**
- **Thứ tự trong card theo reference**: hàng tên gói (badge pill phải — chỉ gói nổi bật) → headline lớn bold (từ tagline) → subtitle xám → **CTA pill full-width đặt TRƯỚC giá** (gói thường nền đen foreground, gói nổi bật nền tím primary) → giá 30px bold → dòng đơn vị "+N việc · giá/việc · một lần" → danh sách tính năng **icon outline từng mục** (layers/calendar/refresh/qr — xám ở gói thường, tím ở gói nổi bật; bỏ checkmark + divider) → footnote neo đáy "Không thuê bao, không tự gia hạn".
- **Gói nổi bật**: nền tint `bg-primary/[0.045]` + border-primary/25 thay viền đậm; rounded-3xl (24px); bỏ shadow. Icon key serialize qua props (`PackFeatureIcon` union) vì component không qua được Astro→island boundary.
- Flow/data giữ nguyên ADR-229/230: POST /api/orders → /checkout/:code, TTL 5 phút.

**Kiểm chứng:** build PASS; smoke local screenshot desktop đối chiếu 12/12 điểm spec (thứ tự phần tử, màu CTA/đúng vị trí trước giá, badge phải, tint nền, radius 24px, không divider) — PASS.

## ADR-232 — 2026-11-13 — accepted — Nút "Hủy thanh toán" trên /checkout/:code thay link "← Chọn gói khác": POST /api/orders/:code/cancel chuyển đơn pending → cancelled rồi về /nap-viec; tách nhánh hiển thị cancelled khỏi mismatch trong CheckoutStatus

**Bối cảnh:** owner: "bỏ nút 'Chọn gói khác' đi thay bằng nút hủy thanh toán". Link cũ chỉ điều hướng; nút mới là hành động THẬT — kết thúc đơn chủ động thay vì đợi TTL 5 phút.

**Quyết định:**
- **`cancelPendingOrder(db, userId, code)`** (orders.ts): 1 statement atomic guard 3 điều kiện — đúng mã (UPPER) + đúng user + đang pending; paid/mismatch/expired/cancelled không đụng. Đơn vị: vitest 2 case mới (pending đúng user → cancelled + idempotent-false; sai user / đã paid → false giữ nguyên).
- **`POST /api/orders/:code/cancel`**: session + assertSameOrigin (ADR-037); thành công → `{status:'cancelled'}` 200; đơn không còn pending → 409 kèm status thật; không tồn tại/user khác → 404 order_not_found.
- **CheckoutPanel**: nút destructive outline đỏ "Hủy thanh toán" (chỉ hiện khi pending) → POST → navigate /nap-viec; lỗi hiện text.
- **CheckoutStatus tách nhánh cancelled** (trước gộp với mismatch): cancelled = "Đơn đã hủy — chưa bị trừ gì, nếu đã chuyển khoản đội ngũ đối soát" + CTA "Chọn gói lại"; mismatch giữ nguyên text "Giao dịch chờ kiểm tra".

**Hệ quả:** Hủy chủ động giải phóng chỗ trong MAX_PENDING_ORDERS=3 ngay (không đợi TTL); tiền nếu đã chuyển vẫn vào sổ SePay → admin duyệt như ADR-198/199.

**Kiểm chứng:** build PASS; vitest 648/648 (+2); smoke local: cancel pending → 200 cancelled, cancel lần 2 → 409, sai Origin → 403, trang checkout đơn cancelled hiện "Đơn đã hủy" + "Chọn gói lại" và KHÔNG còn nút hủy.

## ADR-233 — 2026-11-13 — accepted — Owner duyệt BẬT bán gói việc trên production: BILLING_ENABLED=true (viecnhanhai.com) — giá chốt Gói 10 = 99.000đ, Gói 25 = 199.000đ

**Bối cảnh:** sau khi deploy production toàn bộ flow /nap-viec + /checkout (ADR-229–232), owner hỏi vì sao production không có nút "Nạp việc" — do BILLING_ENABLED=false từ ADR-198 (chờ duyệt giá). Owner duyệt bật ngay trong hội thoại ("Bật bán production ngay").

**Quyết định:** `"BILLING_ENABLED": "true"` trong `wrangler.jsonc` env.production.vars (kèm giá pack 99k/199k, STK SePay đã có sẵn từ ADR-198). Code 0 đổi — chỉ config + redeploy main worker.

**Hệ quả:** user thật mua được ngay: /credits hiện nút "Nạp việc", /nap-viec 2 card subscription, /checkout/:code QR + webhook SePay đối soát tiền THẬT. Tiền về tài khoản BIDV 8886612856 — owner cần theo dõi /admin/payments cho đơn mismatch/unmatched (TTL 5p ADR-230 → chuyển khoản chậm hơn 5p rơi vào admin duyệt tay). /pricing public giờ CTA đến /nap-viec hoạt động trọn.

**Kiểm chứng:** deploy production xong smoke login user test trên production + browser-use verify nút Nạp việc trên /credits + /nap-viec render 2 card (xem commit).

## ADR-234 — 2026-11-13 — accepted — SePay Test Mode trên production: tách biến SEPAY_WEBHOOK_ACCOUNT (tài khoản đối soát webhook) khỏi SEPAY_BANK_ACCOUNT (STK hiển thị QR) — giao dịch giả lập SePay Test Mode đi qua pipeline thật mà không đổi STK khách thấy

**Bối cảnh:** owner muốn cấu hình thanh toán SePay lên production theo TEST MODE (kiểm tra luồng end-to-end trên viecnhanhai.com chưa cần tiền thật). SePay Test Mode (docs.sepay.vn/gia-lap-giao-dich): webhook + API token + tài khoản bank RIÊNG tách khỏi Live; mô phỏng giao dịch bắn payload như thật. Kẹt: webhook check F21 (ADR-212) so `txn.accountNumber` với `SEPAY_BANK_ACCOUNT` (STK thật 8886612856) — giao dịch giả từ tài khoản test sẽ bị bỏ qua.

**Quyết định:**
- `SEPAY_WEBHOOK_ACCOUNT` (var, optional): tài khoản NHẬN đối soát webhook; bỏ trống → fallback `SEPAY_BANK_ACCOUNT` (0 đổi hành vi khi vắng). Test mode: set = STK của tài khoản test SePay; khi về Live bỏ var (fallback STK thật).
- Webhook vẫn giữ nguyên toàn bộ: Apikey timing-safe (secret `SEPAY_WEBHOOK_APIKEY` — production đặt = API token TEST mode; live đổi lại token Live), ghi sổ đủ in/out ADR-199, đối soát 3 điều kiện, TTL 5p.
- Production trước đó CHƯA có SEPAY_WEBHOOK_APIKEY → webhook fail-closed 401 mọi request (an toàn mặc định).

**Hệ quả:** giao dịch giả lập khớp (đúng STK test + đúng số tiền + nội dung chứa mã VNH) sẽ markPaid + **cộng vé THẬT** cho user của đơn — chủ đích khi test; chỉ owner (Admin/Developer trên SePay company) trigger được mô phỏng. Khi chuyển Live: đổi secret sang token Live + bỏ SEPAY_WEBHOOK_ACCOUNT.

**Kiểm chứng:** build PASS, vitest 648/648; các bước owner trên SePay dashboard + set secret/var xem checklist commit này.


## ADR-235 — 2026-11-14 — accepted — Đổi tên route /nap-viec → /upgrade + nhãn UI "Nạp việc" → "Nâng cấp" (supersedes phần đặt tên trang mua của ADR-225/229)

**Bối cảnh:** owner 14-11 khi test flow thanh toán: "/nap-viec ko hay" — muốn đổi tên. Trang này từ ADR-229 đã là kiểu SUBSCRIPTION theo mẫu "Upgrade plan" ChatGPT (header "Nâng cấp gói" từ 2da1ce1) nên tên route cũ lệch mô hình.

**Quyết định:**
- Route **`/nap-viec` → `/upgrade`** (git mv `nap-viec.astro` → `upgrade.astro`, title "Nâng cấp — Việc Nhanh AI"). `/nap-viec` giữ lại chỉ làm **redirect 301 giữ nguyên query** (?pack= intent /pricing, ?code= deep-link đơn pending) cho link cũ đã phát hành; route redirect công khai, KHÔNG nằm trong PRIVATE_PREFIXES (middleware chỉ giữ /upgrade).
- **Nhãn UI "Nạp việc" → "Nâng cấp"** mọi call site: `topupToastAction` label, dialog BatchApplyBar, nút + link /credits, chip dashboard title.
- `TOPUP_URL = '/upgrade'` (src/lib/topup.ts) — mọi đường 1-click hết vé theo về route mới. Thanh toán/checkout/SePay KHÔNG đổi (ADR-229→234 giữ nguyên).

**Hệ quả:** link cũ không chết (301); ads/analytics từ giờ canonical = /upgrade; fdd 8.3/8.4 + US-52/US-54 cập nhật tên route + nhãn theo commit này.

**Kiểm chứng:** build PASS, vitest 648/648; smoke staging: /nap-viec?pack=… 301 → /upgrade?pack=…, /upgrade 302 login khi chưa đăng nhập.

## ADR-236 — 2026-11-14 — accepted — /credits visual hierarchy: hai balance card lớn dẫn trang, summary tháng dạng ngang, ẩn section vé đang mở khi rỗng; bỏ chart toggle ADR-227

**Bối cảnh:** owner chưa hài lòng với redesign hiện tại: nội dung co cụm phía trên, hai số dư thiếu nổi bật, typography nhỏ, usage/history đơn điệu. Yêu cầu tập trung visual quality và hierarchy theo SaaS premium; giữ nguyên business logic và dữ liệu.

**Quyết định:**
- Header H1 lớn, mô tả một câu và CTA Nâng cấp 44px; content rộng tới 1440px.
- Hai balance cards cân đối là điểm nhấn: lượt AI dùng số lớn `{còn}/{20}` + progress duy nhất + tint tím; vé việc dùng số lớn, không progress, màu tím phụ trung tính. Không dùng xanh lá làm màu số dư.
- Tháng này đã dùng giảm cấp thành summary ngang (tổng + số theo tính năng), không chart/toggle/localStorage; giữ cùng payload `monthUsage` và điều kiện lượt thành công, bỏ component UsageChart không còn caller.
- Vé đang mở vẫn giữ đủ tiến độ, chỉ render khi có vé. Lịch sử giao dịch giữ đủ mã/gói/số vé/tiền/trạng thái/ngày/link pending, trình bày gọn theo hàng responsive.
- Data layer, API, database, billing và credit consumption không đổi.

**Hệ quả:** ADR-227 tiếp tục đúng cho nghĩa vụ dữ liệu/quota nhưng cách trình bày chart toggle bị superseded. US-55/FDD cập nhật cùng commit; không cần thay đổi migration hay service.

**Kiểm chứng:** chưa chạy build hoặc test theo yêu cầu làm việc hiện tại.

## ADR-237 — 2026-11-14 — accepted — Thêm lối tắt "Credit & lượt dùng" tới /credits vào menu tài khoản desktop và mobile

**Bối cảnh:** owner yêu cầu mở nhanh trang credit usage từ menu tài khoản đang mở trên `/credits`.

**Quyết định:** thêm một menu item cùng kiểu với các mục Cài đặt/Kết nối MCP, dùng chung component `SidebarUserMenu` cho sidebar desktop và drawer mobile; link trực tiếp `/credits`. Không thêm dữ liệu hay thay đổi navigation hiện có.

**Hệ quả:** trang lượt dùng truy cập được từ menu tài khoản ở cả hai layout. FDD và US-55 cập nhật cùng commit.

**Kiểm chứng:** chưa chạy build/test theo hướng dẫn lượt này.

## ADR-238 — 2026-11-14 — accepted — Menu tài khoản hiển thị inline quota credit thay shortcut điều hướng (supersedes ADR-237)

**Bối cảnh:** owner làm rõ yêu cầu: mục "Credit & lượt dùng" trong menu không được điều hướng; menu cần cho xem ngay credit còn lại.

**Quyết định:** thay menu item `/credits` bằng một khối trạng thái không tương tác trong dropdown: lượt AI `{còn}/{20}` + progress bar accessible (amber khi còn ≤3) và số vé việc. Lấy `matchCredits`/`followupCredits` từ `SessionUser` đã có; truyền qua `Base`/`MobileNav` vào component menu chung, không thêm API hay truy vấn.

**Hệ quả:** số dư xem được tức thì trên menu desktop/mobile; trang `/credits` vẫn truy cập qua nav hiện có. ADR-237 bị superseded vì shortcut link không đúng ý owner.

**Kiểm chứng:** chưa chạy build/test theo yêu cầu lượt này.

## ADR-239 — 2026-11-14 — accepted — Đổi nhãn quota trong menu tài khoản thành “Credits usage”

**Bối cảnh:** owner yêu cầu đổi nhãn “Lượt AI tìm việc” trên khối usage inline thành “Credits usage”.

**Quyết định:** chỉ đổi nhãn hiển thị và accessible label của progress bar; số dư, thang progress và số vé việc giữ nguyên theo ADR-238.

**Hệ quả:** không đổi business logic hay điều hướng.

**Kiểm chứng:** chưa chạy build/test cho thay đổi copy này.

## ADR-240 — 2026-11-14 — accepted — Gỡ shortcut Kết nối MCP khỏi menu tài khoản vì chức năng đã có trong Cài đặt

**Bối cảnh:** owner chỉ ra mục "Kết nối MCP" trong menu tài khoản bị trùng với chức năng trong Cài đặt.

**Quyết định:** xóa hàng Kết nối MCP khỏi menu desktop và mobile. Giữ nguyên tab tích hợp trong Cài đặt; không thay đổi chức năng MCP hay quyền truy cập.

**Hệ quả:** menu tài khoản gọn hơn, chỉ giữ Credits usage inline, Cài đặt và Đăng xuất.

**Kiểm chứng:** chưa chạy build/test cho thay đổi menu này.

## ADR-241 — 2026-11-14 — accepted — Sidebar Minimal Workspace: nền trắng, icon outline đồng nhất, active lavender và badges chỉ cho việc cần chú ý

**Bối cảnh:** owner yêu cầu làm mới sidebar theo hướng Minimal Workspace, giữ nguyên routes và hành vi điều hướng; nhấn mạnh active lavender, section rõ, account gọn, không tạo card cho mỗi menu item.

**Quyết định:**
- Desktop và drawer mobile dùng nền trắng, icon outline Lucide cùng nét, label nhóm uppercase nhỏ, hàng nav thoáng; active tint primary lavender, hover trung tính, transition nhẹ.
- Nhóm tiếng Việt: Tổng quan riêng, Hồ sơ nghề nghiệp, Ứng tuyển. Search desktop, gập/mở nhóm, phím Ctrl/Cmd+B, rail 64px và tooltip tiếp tục hoạt động; mobile drawer có nhóm có thể gập.
- Phiên bản hạ mức nhấn. Account trigger đáy sidebar bỏ khung card, vẫn hiện avatar/tên/email và affordance mở menu.
- Bỏ badge tĩnh 07 và badge tổng số Theo dõi; giữ badge việc chờ quyết định và sự kiện 7 ngày tới vì đây là nhắc việc.
- Route không đổi; không thêm mục điều hướng.

**Hệ quả:** sidebar dùng một accent tím nhẹ nhất quán và ít nhiễu hơn; badge chỉ gắn với mục cần chú ý. FDD và US-29/30/32 cập nhật cùng commit.

**Kiểm chứng:** chưa chạy build/test cho lượt redesign này.

## ADR-242 — 2026-11-14 — accepted — Sổ SePay lưu NGUYÊN VĂN payload webhook + admin xem đủ mọi trường khi rà soát

**Bối cảnh:** owner yêu cầu phần giao dịch ở admin phải lưu lại toàn bộ chi tiết giao dịch để rà soát — "SePay trả JSON có cái gì thì lưu lại hết". Phát hiện 2 lệch so với ý định migration 0024 (comment "payload gốc vẫn giữ nguyên ở payload_json"):

1. Webhook lưu `JSON.stringify(zod output)` — zod mặc định STRIP field lạ nên mọi field ngoài schema (kể cả field SePay thêm sau này) bị mất khỏi `payload_json`/`orders.meta_json`.
2. `/admin/payments` chỉ hiển thị 8/13 cột cấu trúc: thiếu account_number, sub_account, reference_code, transaction_date, accumulated_vnd và JSON gốc.

**Quyết định:**

- Webhook lưu nguyên văn `JSON.stringify(parsed.body)` (object sau JSON.parse, TRƯỚC zod) vào `sepay_transactions.payload_json`; cùng chuỗi này chảy vào `orders.meta_json` qua markPaid. Schema zod giữ nguyên vai trò validate + bung cột cấu trúc (cap F06/ADR-212 không đổi: body ≤64KB, payload_json ≤4.000 ký tự — payload thật ~500B nên không mất gì).
- `SepayTxnView` mở rộng đủ 13 cột + payload_json; trang admin mỗi dòng sổ giao dịch thành `<details>` thuần SSR (không island): dòng giữ nguyên các cột cũ + chevron, mở ra panel đầy đủ (loại/gateway/tài khoản/VA/mã tham chiếu/số dư lũy kế/giờ ngân hàng/webhook nhận/mã đơn khớp) + khối `<pre>` JSON gốc pretty 2-space (JSON.parse fail → hiện nguyên văn, phòng payload cắt ở cap).

**Hệ quả:** dữ liệu cũ (trước fix) vẫn là bản zod-normalized — không migrate lại; từ deploy này mọi webhook mới lưu đủ. Không đổi luồng đối soát/dedup; không thêm script client.

**Kiểm chứng:** vitest thêm case `listTransactionsForAdmin` trả đủ cột + payload nguyên văn (kể cả field ngoài schema); `npm run build` + full vitest chạy sau thay đổi.

## ADR-243 — 2026-11-14 — accepted — /credits ưu tiên balance + Usage Activity trung thực; chưa có credit event ledger

**Bối cảnh:** owner yêu cầu trang quản lý credit có ba tầng: số dư, activity chi tiết theo thời gian, và giao dịch mua ở mức phụ. Audit schema/API trước khi dựng log cho thấy dữ liệu hiện có không đủ để xác định mỗi khoản trừ credit.

**Audit dữ liệu hiện tại:**
- `llm_usage` ghi từng lần thử provider theo user, task, provider/model, token, status, cache flag, duration và timestamp; nhiều lần thử provider có thể thuộc cùng một thao tác. Dòng `ok` không cho biết đã trừ credit hay không.
- Bộ tổng hợp tháng đếm task thành công, không cache. Nó gồm lượt match đầu miễn phí và có thể gồm lượt đã được hoàn credit; do đó không phải lịch sử debit.
- Vé chỉ có một hàng `followup_tickets` theo user + job với thời điểm mở/expiry và counter tích lũy cho từng tính năng. Không có timestamp cho từng lần tạo, credit event hoặc trạng thái hoàn/consumption. `users.*_credits` là balance hiện tại; `orders` là lịch sử mua, không phải log sử dụng.
- Theo thời gian/user có thể truy vấn attempt AI, vé hiện còn hạn và đơn mua; không thể khôi phục lịch sử debit/refund chính xác, gắn mọi thao tác vào job, hoặc tách match miễn phí/đã hoàn từ `llm_usage`.

**Quyết định:**
- Redesign thuần trình bày `/credits`: balance AI có quota visualization + balance vé riêng theo ticket; Usage Activity là vùng tra cứu chính với số tổng hợp theo tính năng trong tháng, kèm giải thích rõ đây không phải debit log; chi tiết vé đang mở giữ nguyên; lịch sử giao dịch nằm trong disclosure thu gọn. Mobile xếp một cột.
- Không render `llm_usage` attempt thành activity giả, không thêm filter/per-page giả khi không có endpoint/event contract. Không đổi database, API, payment, cache hoặc consumption flow.
- Data contract tối thiểu để sau này triển khai activity log (chưa thực hiện): append-only credit event có `id`, `user_id`, credit kind (`match`/`ticket`), delta, reason/feature, `job_id` nullable, thời điểm, và `operation_id`/idempotency key; liên kết refund với debit gốc. Ghi event nguyên tử cùng balance mutation; chỉ ghi debit khi thực sự áp dụng, cache-hit/free run/failed work không tạo debit. Nếu cần trạng thái hoạt động, lưu operation outcome riêng hoặc liên kết `llm_usage` attempts bằng operation id; không suy diễn từ task count.

**Hệ quả:** UX minh bạch về giới hạn dữ liệu nhưng chưa đáp ứng lịch sử từng lần trừ; cần một quyết định backend riêng trước khi xây debit log đầy đủ. ADR-236 tiếp tục đúng về balance cards nhưng phần summary tháng/chỉ mục sử dụng được thay bằng activity summary trung thực này; payload/API `getCreditsOverview` giữ nguyên. Cập nhật FDD và US-55 cùng thay đổi.

**Kiểm chứng:** không chạy build hoặc test trong lượt này.

## ADR-244 — 2026-11-14 — accepted — /credits mobile ưu tiên một quota indicator và balance vé ít nhiễu

**Bối cảnh:** owner phản hồi ảnh mobile sau ADR-243 là chật, lặp thông tin và có cảm giác UI sinh tự động: phần trăm hiện đồng thời bằng vòng tròn và bar; vé việc có trạng thái chip bên cạnh số dư; nhiều eyebrow đánh số chiếm chú ý.

**Quyết định:**
- Mobile dùng một cột cho credit cards. AI hiện số `{còn}/{20}`, số đã dùng và một progress bar ngang; ẩn radial quota (chỉ dùng từ `lg` trở lên) để không lặp phần trăm.
- Vé việc giữ số dư + một câu mô tả cách dùng/hiệu lực; bỏ chip "Có thể dùng" và count 0 vé đang mở, chỉ hiện số vé đang mở khi lớn hơn 0. CTA mua chỉ còn nút chính trong header.
- Bỏ eyebrow đánh số và chấm màu trang trí ở usage list. Tổng lượt Activity đặt cạnh heading khi đủ rộng; list dọc toàn chiều rộng trên mobile, giao dịch vẫn thu gọn.
- Không đổi business logic, payload, database hoặc API.

**Hệ quả:** số dư và hoạt động scan nhanh hơn trên điện thoại, không lặp quota visualization. Desktop vẫn giữ bố cục cân đối hai cột và radial indicator.

**Kiểm chứng:** đã xem local ở viewport mobile hẹp và desktop; `npm run build` thành công.

## ADR-245 — 2026-11-14 — accepted — /admin/payments redesign ledger-first: sổ SePay là hero + stat strip + tìm kiếm rà soát

**Bối cảnh:** sau ADR-242 (lưu nguyên văn payload + panel chi tiết), owner yêu cầu redesign trang thanh toán admin quanh tính năng chính: "tab này có tính năng là lưu toàn bộ transaction mà SePay trả về từ users". Trước đó sổ giao dịch nằm dưới bảng đơn, không có tổng quan số liệu và không tìm được giao dịch.

**Quyết định:**

- Sổ giao dịch SePay lên làm hero: H1 đổi "Sổ giao dịch SePay" (icon ReceiptText), mô tả nêu rõ lưu mọi giao dịch tiền vào lẫn tiền ra nguyên văn payload; đơn gói việc + duyệt tay chuyển xuống section phụ bên dưới.
- Stat strip hairline 4 ô (idiom /overview): Tiền vào hôm nay (giờ VN — so `date(received_at,'+7 hours')`), Tổng tiền vào, Chưa khớp (amber khi >0), Đơn chờ thanh toán — từ service mới `getLedgerStats` (1 query SUM CASE trên sepay_transactions + 1 COUNT orders pending còn hạn).
- Tìm kiếm rà soát `?q=` (idiom admin/users): khớp code / content / description / txn_id qua LIKE ESCAPE — tra nhanh giao dịch theo mã VNH/mã tham chiếu.
- Bảng sổ redesign cột: Nội dung (chính + subline description·txn·gateway), Mã trích, Số tiền (đậm, in xanh/out đỏ), Khớp đơn, Nhận lúc 2 dòng NGÀY + GIỜ theo giờ Việt Nam (+7, trước đó hiển thị thô chuỗi UTC). Dòng `<details>` + panel 13 cột + JSON gốc ADR-242 giữ nguyên.
- Empty state flush trái (HC#12b) kèm link "Xóa tìm kiếm"; filter chips giữ ?txn + ?status khi chuyển.

**Hệ quả:** nhận lúc trên sổ giờ đúng múi VN (cột + panel); không đổi luồng đối soát/duyệt tay; không thêm island (SSR thuần + ConfirmOrderButton giữ nguyên).

**Kiểm chứng:** vitest 651/651 (thêm test q search + getLedgerStats); build pass; smoke 7 nhánh URL 200 trên dev local; screenshot desktop/mobile + expanded kiểm layout (bảng mobile cuộn ngang trong container như idiom admin).

## ADR-246 — 2026-11-14 — accepted — Giao dịch trúng đơn ĐÃ HỦY: gắn đơn + hiện "Đã hủy", không vào "Chưa khớp"

**Bối cảnh:** owner test luồng hủy đơn rồi vẫn chuyển tiền: "đối với giao dịch nào hủy thì để là đã hủy thôi chứ không cần để chưa khớp". Trước đó tiền về trúng mã đơn đã hủy (order không còn pending) rơi vào matched_order_id NULL → hiện trong "Chưa khớp" + đếm vào stat — sai ngữ nghĩa, vì "Chưa khớp" = tiền KHÔNG xác định được chủ, còn tiền này biết rõ thuộc đơn nào (đơn user tự hủy từ checkout, ADR-232).

**Quyết định:**

- Webhook thêm nhánh: quyết định đối soát là 'unmatched' NHƯNG đơn theo mã tồn tại với status='cancelled' → `markTxnMatched` gắn giao dịch vào đơn (giống nhánh mismatch). Không cộng việc — admin quyết hoàn tiền hay xử lý.
- Đơn 'expired' GIỮ nguyên rơi "Chưa khớp": duyệt tay được (F05/ADR-212) và admin cần thấy tín hiệu tiền về muộn. Đơn 'paid' + giao dịch cùng mã (trả 2 lần) cũng giữ chưa khớp để admin thấy + hoàn tiền.
- `SepayTxnView` thêm `matchedOrderStatus` (JOIN o.status); /admin/payments cột "Khớp đơn" hiện badge đỏ "Đã hủy" cạnh mã, panel chi tiết ghi rõ "đơn đã hủy — tiền về sau lúc hủy". Filter "Chưa khớp" + stat tự loại (điều kiện matched_order_id IS NULL).

**Hệ quả:** "Chưa khớp" giờ đúng nghĩa tiền không xác định; tiền của đơn hủy hiển thị đóng dấu rõ ràng thay vì trộn lẫn. Giao dịch đã gắn trước ADR-246 (nếu có) vẫn NULL — không追溯 gắn.

**Kiểm chứng:** vitest thêm case matchedOrderStatus=cancelled + rời filter unmatched; E2E staging: seed đơn cancelled → POST webhook đúng mã + đúng tiền + đúng TK → giao dịch gắn đơn, "Chưa khớp" không tăng, badge "Đã hủy" hiển thị.
## ADR-247 — 2026-11-14 — accepted — /checkout success state: giao dịch đã xác nhận + quyền lợi + biên lai

**Bối cảnh:** checkout thành công trước đó chỉ là một alert xanh hẹp, không cho thấy rõ gói, giá, memo giao dịch hay bước tiếp theo. Owner yêu cầu một trải nghiệm hoàn tất SaaS cân đối desktop/mobile, đồng thời giữ nguyên xác nhận và cộng vé từ backend.

**Quyết định:** chỉ khi trạng thái đơn backend là `paid`, `/checkout/:code` chuyển sang success composition hai vùng: hero hoàn tất + quyền lợi vé việc và CTA `/credits`/`/dashboard`; order summary gồm mã đơn/memo, gói, số tiền, vé nhận, phương thức chuyển khoản và thời điểm `paid_at` khi API có dữ liệu. Tím là màu CTA/quyền lợi; xanh lá chỉ đánh dấu thành công. `paid_at` đi qua API poll hiện có. Các trạng thái pending/mismatch/expired/cancelled và luồng SePay/batch cộng credit không đổi.

**Hệ quả:** không thêm route, dữ liệu balance hay database field; số dư vé hiện tại chưa được hiển thị vì trang/API checkout chưa cung cấp balance contract. FDD 8.4 và US-50 ghi nhận success state.

**Kiểm chứng:** `npm run build` thành công; chưa chạy test.

## ADR-249 — 2026-11-14 — accepted — /admin/payments: phân biệt dòng đơn chưa có webhook

**Bối cảnh:** Sau khi gộp sổ và đơn mua, dòng đơn chưa có bản ghi `sepay_transactions` vẫn bị trình bày với ô tài khoản/ngân hàng trống và dùng `created_at` như thời gian nhận webhook. Giá trị `paid_amount_vnd` trên đơn cũng bị đặt cạnh giá đơn dưới nhãn “tiền nhận”, dễ bị hiểu nhầm là giao dịch ngân hàng đã được xác nhận.

**Quyết định:** Dòng chỉ có đơn ghi rõ chưa có webhook SePay; dùng nhãn “Đơn tạo lúc”; chỉ hiện chi tiết thuộc đơn, không render ô metadata ngân hàng. Số tiền lưu trong đơn được gắn nhãn “số tiền lưu trên đơn”, tách khỏi bản ghi ngân hàng. Dòng giao dịch tiếp tục hiện giờ giao dịch và metadata webhook.

**Hệ quả:** Không thay đổi dữ liệu hay logic thanh toán; giao dịch ngân hàng vắng mặt vẫn phải được tra cứu ở phía sổ SePay/đối soát, không thể suy ra từ bản ghi đơn. Cập nhật FDD 7.11 và US-51.

**Kiểm chứng:** Chưa chạy build hoặc test.

## ADR-250 — 2026-11-14 — accepted — Coach loading dùng dòng trạng thái và một thanh tiến trình ngang

**Bối cảnh:** Trạng thái chờ sinh coach trên trang Lộ trình dựng đồng thời stepper giả và nhiều khối skeleton nội dung, khiến khu vực trông như có nhiều trạng thái loading chồng lên nhau. Chủ project yêu cầu một loading animation dạng line đặt dưới text.

**Quyết định:** Supersede riêng phần mô tả loading của ADR-169/170 và skeleton-loading trong ADR-172: lúc coach đang sinh, chỉ render dòng trạng thái tiến trình (đổi tối đa mỗi 9 giây, `role=status` + `aria-live=polite`) và một thanh indeterminate ngang ngay bên dưới. Bỏ stepper giả, spinner riêng và placeholder nội dung. Tôn trọng `prefers-reduced-motion`; khi dữ liệu coach đã về, render stepper và nội dung thật như hiện tại.

**Hệ quả:** Không mô phỏng tiến độ phần trăm vì LLM không stream; line chỉ báo đang chạy. Không đổi API, cache, timer trạng thái hoặc bố cục khi đã có dữ liệu.

**Kiểm chứng:** `npm run build` thành công; chưa chạy test.

## ADR-248 — 2026-11-14 — accepted — /admin/payments: bảng đối soát gộp giao dịch và đơn mua

**Bối cảnh:** Sổ giao dịch ngân hàng và danh sách đơn gói việc nằm ở hai vùng riêng nên phải tự dò mã, người mua, tiền nhận và trạng thái giữa hai bảng. Quản trị viên cần đọc một dòng để biết tiền từ giao dịch nào, vào tài khoản nào và có thuộc về tài khoản mua nào trong app.

**Quyết định:** Chỉ đổi UI và dữ liệu SSR phục vụ `/admin/payments`. Gộp giao dịch SePay và đơn chưa có giao dịch thành một bảng có các cột cùng hàng: mô tả/nội dung người chuyển, tài khoản nhận, người mua trên Việc Nhanh, số tiền, đơn/trạng thái và thời gian. Dòng mở rộng vẫn giữ payload gốc; giữ lọc, tìm kiếm và duyệt tay. Giao dịch chỉ gắn chính xác qua `matched_order_id` hoặc `orders.sepay_txn_id`; trùng mã chuyển khoản chỉ là gợi ý, không được trình bày như đã cộng quyền lợi.

Webhook SePay không có trường tên người chuyển riêng; `description` là mô tả ngân hàng gửi về nên UI ghi rõ nguồn này, không khẳng định đó là danh tính đã xác minh. Người mua trong app lấy từ user gắn với đơn. Tên chủ tài khoản nhận chỉ hiện theo cấu hình tài khoản nhận của ứng dụng.

**Hệ quả:** Không đổi schema, webhook, API nghiệp vụ hoặc trang thanh toán khác; không thêm dependency/island. Dòng giao dịch tiếp tục dùng `ConfirmOrderButton` khi đơn cho phép duyệt. FDD 7.11 và US-51 cập nhật theo bảng gộp.

**Kiểm chứng:** `npm run build` thành công; chưa chạy test.

## ADR-251 — 2026-11-14 — accepted — Loading lộ trình phỏng vấn chiếm phần nội dung còn lại của trang

**Bối cảnh:** Coach loading theo ADR-250 chỉ là status + một line trong panel cao theo nội dung. Trên trang full-page `/dashboard/board/[id]`, panel chỉ cao khoảng 130px, để trống gần hết viewport và animation không có điểm nhìn rõ.

**Quyết định:** Khi trang đang tải dữ liệu hoặc đang sinh coach mà chưa có lộ trình, phần pane dưới header + hàng chọn cột co giãn lấp phần chiều cao còn lại của viewport. Loading composition căn giữa gồm minh họa SVG gọn về JD/CV đang đối chiếu (tờ tài liệu, quỹ đạo và scan line), status + một dòng mô tả, và một line indeterminate. Animation chỉ dùng transform/opacity, gỡ chuyển động khi `prefers-reduced-motion`; SVG trang trí `aria-hidden`, status vẫn `role=status` + `aria-live=polite`. Không giả lập phần trăm hay thêm skeleton nội dung. Khi có dữ liệu, pane quay lại bố cục nội dung hiện tại.

**Hệ quả:** Loading có một tiêu điểm rõ và tận dụng chiều cao trang trên desktop/mobile; không đổi thời gian gọi LLM, cache, API hoặc nội dung playbook. Quyết định này thay phần trình bày loading của ADR-250; status theo pha 9 giây và line indeterminate vẫn giữ.

**Kiểm chứng:** Chưa chạy build hoặc test.

## ADR-255 — 2026-11-17 — accepted — Redesign toàn diện trang /overview thành Career Mission Control (thay thế giao diện của ADR-221)

> *Đánh lại số (2026-11-18, CODE-001 audit run-4): bản draft dùng số 252 — trùng ADR-252 của nhánh `feat/tear-ticket-on-shortlist` (chưa merge, xé vé tại Sẽ ứng tuyển). Theo quy tắc "ADR/US numbering on parallel branches" trong AGENTS.md, ADR overview này nhận số 255 để nhánh kia merge vào không trùng.*

**Bối cảnh:** Trang Tổng quan `/overview` theo thiết kế editorial rev 2 (ADR-221) bị đánh giá là rời rạc, chưa tối ưu thông tin: thiếu vắng toàn bộ thông tin quan trọng về số dư AI & vé việc (`credits`), tiến độ hành trình ứng tuyển (`job_applications`), và lịch phỏng vấn / hạn nộp hồ sơ sắp tới (`application_events`). Khu vực hero chiếm diện tích lớn với gauge bán nguyệt SVG đơn độc, dot-matrix 10 chấm chiếm diện tích nhưng ít thông tin. Chủ project yêu cầu đập đi xây lại toàn bộ giao diện của trang `/overview`.

**Quyết định:**
- **Kiến trúc Career Mission Control (Trung tâm Điều hành Nghề nghiệp)**: Bố cục 2 cột (8/12 trái, 4/12 phải) trên desktop (`max-w-[1360px]`), tận dụng chiều ngang rộng với mật độ thông tin cao (HC#12b).
- **Header & Quick Action Hub**: Lời chào thân thiện `greetingPrefix, firstName!` + chip hiển thị hồ sơ chính (`profileTitle`) + ngày vi-VN + 3 nút hành động nhanh: `Đối chiếu việc mới` (Primary), `Mở Ví hồ sơ`, `Bảng ứng tuyển`.
- **Dải 4 KPI Stat Cards (Top Strip)**:
  1. *Ví hồ sơ*: Tiến độ `{filled}/7` nhóm giấy tờ & progress bar % hoàn thiện.
  2. *Cơ hội việc làm*: Tổng số việc đã đối chiếu & điểm cao nhất.
  3. *Đang theo dõi*: Số lượng vị trí trên bảng Kanban & tóm tắt các bước.
  4. *Số dư AI & Vé việc*: Lượt AI còn lại `{matchCredits}/20` & số vé việc còn hạn.
- **Cột Trái (8/12 — Cơ hội & Hành trình)**:
  1. *Cơ hội nổi bật nhất (#1)*: Card phân tích sâu với điểm số Fit Score lớn, nhãn mức lương, tỷ lệ trùng khớp kỹ năng, danh sách badge kỹ năng khớp (emerald) và kỹ năng cần bổ sung (amber), nút xem chi tiết & tạo CV tối ưu.
  2. *Cơ hội phù hợp tiếp theo (Top 2–5)*: Danh sách thứ tự `#02`–`#05` với điểm số fit, công ty, địa điểm, mức lương và nút xem chi tiết.
  3. *Hành trình ứng tuyển (Pipeline Funnel)*: Dải 4 cột tiến độ (Quan tâm, Đã nộp, Phỏng vấn, Thư mời) và danh sách thẻ ứng tuyển cập nhật gần nhất.
- **Cột Phải (4/12 — Bổ trợ & Lập kế hoạch)**:
  1. *Checklist 7 nhóm giấy tờ Ví hồ sơ*: Tiến độ trực quan từng mục kèm link bổ sung nhanh `/wallet/[slug]`.
  2. *Lịch hẹn & Hạn nộp*: Lọc từ `application_events` chưa xong (`done = 0`), hiển thị badge ngày giờ, phân loại sự kiện (Phỏng vấn, Hạn nộp, Nhắc nhở) và việc làm gắn kèm.
  3. *Hoạt động gần đây*: Timeline tinh gọn với thời gian tương đối (`agoLabel`).
- **Trạng thái trống**: Onboarding 3 bước minh họa rõ ràng và truyền cảm hứng khi tài khoản chưa có hồ sơ kích hoạt.
- **Tuân thủ quy chuẩn**: 100% logic precomputed ở frontmatter (HC#13), mobile phẳng flush canvas không viền hộp (HC#12), không dark mode (ADR-223), không `asChild` (HC#9).

**Kiểm chứng:** `npm run build` thành công (0 error); `npx vitest run` 70/70 file (654/654 tests pass); `bash scripts/check-no-dark.sh switches` và `all` PASS; visual SSR render sạch sẽ.

## ADR-253 — 2026-11-17 — accepted — Redesign toàn diện trang /profiles (CV đã lưu) theo Modern Minimal SaaS, bỏ card đen đảo màu và folio tokens

**Bối cảnh:** Trang `/profiles` (danh sách CV đã lưu) trước đó sử dụng các class legacy (`folio-panel`, `folio-stamp`, `stamp-neutral`). Thẻ CV chính (Active profile) bị ép kiểu thành một khối đen tuyền (`bg-foreground text-background`), gây chói gắt và kéo theo các CSS hack phức tạp (`[data-inverted].delete-profile[data-armed]`) để nút xóa màu đỏ có thể đọc được trên nền đen. Ngoài ra thẻ thiếu các số liệu quan trọng về hiệu quả đối chiếu (số việc khớp, điểm fit cao nhất).

**Quyết định:**
- **Đồng bộ Modern Minimal SaaS**: Loại bỏ hoàn toàn các class `folio-*` và phong cách đảo màu nền đen. Sử dụng ngôn ngữ thiết kế đồng bộ với `/overview` (ADR-255): nền card sáng, viền hairline `border-border`, số liệu font mono `tabular-nums`.
- **Tôn vinh CV chính (Active Profile)**: Thẻ CV chính sử dụng viền tím thương hiệu `border-primary/40` kèm dải gradient nền tinh tế, badge trạng thái `CV chính mặc định` với chấm xanh pulse, dải 4 thước đo thông số (Kinh nghiệm, Kỹ năng, Học vấn, Việc phù hợp), và nút hành động nhanh vào Ví hồ sơ (`/wallet`) hoặc xem việc làm phù hợp (`/dashboard`).
- **Thống kê đối chiếu từng phiên bản CV**: D1 query tích hợp 2 subqueries `COUNT(matches)` và `MAX(score)` — mỗi thẻ hiển thị rõ số việc đã match và điểm fit cao nhất đạt được (`Fit cao nhất: Xđ`).
- **Các bản CV khác (Secondary Profiles)**: Hiển thị dạng lưới thẻ 2 cột trang nhã kèm nút 1-click `Đặt làm CV chính` (gọi `POST /api/cv/active` kèm loading spinner và toast Sonner) và nút `Xóa` an toàn 2 bước.
- **Dải Metric Bar 4 ô**: Tóm tắt Tổng số hồ sơ, CV chính hiện hành, Tổng lượt đối chiếu việc, và Lối tắt Ví hồ sơ.
- **Empty state tinh gọn**: Minh họa `FileTextIcon` kèm nút CTA `Mở Ví hồ sơ ngay` ngắn gọn, súc tích.

**Kiểm chứng:** `npm run build` thành công; `npx vitest run` 70/70 file (654/654 tests pass); `bash scripts/check-no-dark.sh all` PASS.

## ADR-254 — 2026-11-17 — accepted — Tối ưu khả năng đọc, nhập liệu và responsive cho dashboard cùng các luồng chính

**Bối cảnh:** Rà soát giao diện tại `/overview` và các luồng nhập hồ sơ cho thấy thao tác nhanh bị chật trên mobile; một số form xếp nhiều cột, chỉ báo lỗi chưa xuất hiện theo trường; các bảng quản trị/chính sách và board ứng tuyển có thể tạo cuộn ngang ở màn hình hẹp. Các nút/ô nhập chuẩn hiện tại cũng có chiều cao dưới mục tiêu chạm 44px.

**Quyết định:** Giữ hệ thống token Studio Velocity đang dùng (nền `#f5f7fb`, bề mặt `#ffffff`, chữ `#0f172a`, muted `#5f6b79`, primary/focus `#4f46e5`); không thêm gradient hay palette mới. Form nhập liệu người dùng giữ nguyên thứ tự trường và API, xếp một cột, nhãn nằm trên control; lỗi client hiện sau `blur` với hướng dẫn sửa. Target controls tối thiểu 44px đến tablet (`≤1023px`); vòng focus dùng màu ring đặc, ưu tiên tương phản rõ; reduced motion giữ theo `prefers-reduced-motion` toàn cục. Bảng quản trị và bảng dữ liệu pháp lý thành card dưới 768px. Board xếp các cột theo chiều dọc trên mobile, desktop giữ Kanban ngang như hiện tại. Các mã xanh/amber trạng thái dùng sắc chữ đủ đậm cho cỡ nhỏ. Placeholder và biến thể muted có opacity được chuẩn hóa về sắc muted đủ tương phản.

**Phương án đã loại:** Thêm validation khi gõ; đổi thứ tự field hoặc API; ẩn tràn ngang toàn trang bằng `overflow-x:hidden`; thay bố cục desktop; thêm thư viện kiểm thử hoặc màu thương hiệu mới.

**Hệ quả:** Cần duy trì `data-label` khi thêm hàng vào bảng responsive và kiểm tra cả trạng thái blur/error/loading/disabled của form. Bố cục Kanban mobile dài theo chiều dọc; thao tác kéo thả/API không đổi.



## ADR-256 — 2026-11-18 — accepted — Card gói /upgrade: giá đặt TRƯỚC CTA, gói tiết kiệm giữ CTA đậm duy nhất, đơn giá hiển thị chính xác (supersedes phần "CTA pill đặt TRƯỚC giá" của ADR-231)

**Bối cảnh:** Audit run-4 (UX-07) chụp /upgrade 390px: giá nằm dưới nút Mua — user chạm CTA trước khi thấy giá; CTA gói 10 việc (`bg-foreground` đen) đọc đậm hơn CTA gói 25 (`bg-primary`) dù gói 25 là featured mang badge Tiết kiệm 20% — trọng số ngược giá trị; copy chuyển khoản lặp 2 lần (bullet QR trong cả 2 card + đoạn footer); `perJobVnd` Math.round tới nghìn làm tròn LÊN đơn giá hiển thị (99.000/10 = 9.900 → hiện 10.000; 199.000/25 = 7.960 → hiện 8.000) trong khi doc của chính hàm ghi "9.900đ/việc".

**Quyết định:**
- Thứ tự trong card: tên gói + badge → headline → subtitle → GIÁ (số to + dòng đơn vị) → checklist tính năng → CTA "Mua gói" neo đáy (`mt-auto` wrapper). Giá là input của quyết định, CTA là hành động sau khi đã thấy giá. Supersedes "CTA pill đặt TRƯỚC giá" của ADR-231; giữ nguyên phần còn lại của ADR-231 (badge pill phải, card featured nền tint tím, tính năng icon outline từng mục).
- Trọng số CTA: gói featured (per-job rẻ nhất, badge Tiết kiệm) là CTA filled primary DUY NHẤT; gói cơ bản chuyển CTA secondary (viền + nền card) — hierarchy dẫn dắt lên gói giá trị tốt thay vì ngược.
- Gộp copy: bỏ bullet QR/thanh khoản khỏi checklist cả 2 card, bỏ footnote "Không thuê bao, không tự gia hạn" lặp mỗi card; footer chung một đoạn (không thuê bao · QR tự xác nhận ~1 phút · hoàn tiền 7 ngày làm việc).
- `perJobVnd` = `Math.round(amountVnd / credits)` (chính xác đến đồng): hiển thị 9.900đ/việc và 7.960đ/việc; dòng "rẻ hơn Xđ mỗi việc" tính từ số chính xác (1.940đ); badge Tiết kiệm % không đổi (19,6% ≈ 20%).

**Hệ quả:** /pricing hiển thị đơn giá đồng bộ theo số chính xác (cùng helper). Danh sách tính năng gói cơ bản còn 3 bullet, gói featured 4 bullet (mở "Mọi tính năng của gói nhỏ").

**Kiểm chứng:** tsc PASS, 654/654 vitest PASS; playwright /upgrade 390px xác nhận giá render trước CTA, đơn giá 9.900/7.960, CTA gói 25 filled primary duy nhất.

## ADR-257 — 2026-11-18 — accepted — Sidebar tổ chức lại theo label: nhóm GÓI & THANH TOÁN riêng (Credits rời Hồ sơ nghề nghiệp, thêm mục Nâng cấp)

**Bối cảnh:** Chủ project nhận xét Credits đang nằm trong nhóm "HỒ SƠ NGHỀ NGHIỆP" của sidebar (Base.astro + drawer MobileNav.tsx) không hợp lý — credit là dung lượng dịch vụ mang tính thương mại, không phải hồ sơ. Bên cạnh đó /upgrade trước giờ chỉ đến được qua CTA rải rác (chip /dashboard, nút cuối /credits, BatchApplyBar, checkout) — không có chỗ đứng cố định trong điều hướng chính.

**Quyết định:**
- Sidebar 4 nhóm theo label: Tổng quan (đứng riêng, không label) → HỒ SƠ NGHỀ NGHIỆP (Ví hồ sơ, CV đã lưu) → ỨNG TUYỂN (Việc làm, Theo dõi, Lịch) → **GÓI & THANH TOÁN** (Credits, Nâng cấp) — nhóm thương mại mới đứng cuối, sát user card.
- Thêm mục nav "Nâng cấp" (`/upgrade`, ZapIcon — cùng icon CTA nâng cấp sẵn có ở BatchApplyBar) vào sidebar desktop + drawer mobile. `/nap-viec` giữ nguyên 301 → `/upgrade` (ADR-235).
- `PRIVATE_HREFS` (Base.astro) bổ sung `/credits` + `/upgrade` — middleware PRIVATE_PREFIXES đã bảo vệ cả hai từ trước nhưng nav chưa cắm cờ `data-requires-auth`; giờ guest bấm sẽ mở AuthPromptDialog thay vì redirect trần.
- Đồng bộ cấu trúc `NAV_SECTIONS` ở Base.astro và MobileNav.tsx; id nhóm mới `account` — trạng thái gập localStorage keyed theo id nên người dùng cũ không bị vỡ.

**Phương án đã loại:** Đưa Credits xuống khu user card không label (phá mạch nhóm có label, khó mở rộng); đặt tên nhóm "TÀI KHOẢN" (settings/security/mcp đang là popup theo ADR-185, đưa vào nav là mâu thuẫn); chỉ gỡ Credits khỏi nhóm cũ mà không tạo nhóm mới (mục lơ lửng không label, nhóm 1 mục khó tìm).

**Hệ quả:** Tab bar đáy mobile không đổi (4 mục đại diện theo ADR-080). Known-limit kế thừa (không đụng trong ADR này): desktop "CV đã lưu" trỏ `/profiles` còn drawer mobile trỏ `/wallet/cv` (redirect `/wallet?tab=cv`).

**Kiểm chứng:** `npm run build` PASS; `npx vitest run` 70/70 file (654/654 tests) PASS.

## ADR-258 — 2026-11-18 — accepted — /upgrade fix UI/UX desktop: dòng ngữ cảnh số dư, phân cấp chữ card theo thang chốt, gỡ copy trùng, footer cam kết 3 cột, breadcrumb topbar derive theo nhóm nav (điều chỉnh composition của ADR-231/256, không đụng giá/CTA)

**Bối cảnh:** Theo fix list UI/UX desktop cho /upgrade: (1) trang không cho biết user còn bao nhiêu việc/lượt trước khi mua; (2) tên gói 15 medium, headline 24–26 bold và giá 30 bold gần bằng trọng lượng nhau — không có điểm nhấn; (3) headline/subtitle/bullet đầu mỗi card nói cùng một ý ("đợt săn việc chủ lực" lặp 2 lần trong card 10); (4) footer cam kết là 1 dòng dài ~1000px chữ 12px, dấu `~` trong "~1 phút" ở cỡ nhỏ dễ đọc nhầm "-1 phút"; (5) checklist mỗi dòng icon khác nhau (layers/briefcase/trending/calendar/check); (6) breadcrumb topbar hardcoded "Không gian nghề nghiệp / Việc Nhanh AI" không khớp trang nào; (7) placeholder ô tìm kiếm sidebar dài hơn ô (bị cắt "điều hu…"), email trong dropdown user menu cắt không xem được full.

**Quyết định:**
- Thang chữ chốt toàn trang: h1 32 / headline card 20 semibold / tên gói 15 semibold (nhãn nhỏ phía trên) / giá 32 bold (điểm nhấn lớn nhất card) / body 13–13.5 / footer cam kết 13. Chỉ dùng token màu hiện có + primary cho check/CTA; không gradient, không đổi font.
- Thêm dòng ngữ cảnh dưới h1 (SSR từ `Astro.locals.user` đã nạp sẵn match_credits/followup_credits — không query mới): đủ số → "Bạn đang có N việc và M/20 lượt AI"; 0 việc → "Bạn chưa có việc nào — còn M/20 lượt AI miễn phí"; thiếu số liệu → câu chung; luôn kèm link "Xem Credits" → /credits.
- Gỡ bullet đầu mỗi card ("N việc — …": trùng headline + đã có ở dòng "+N việc" dưới giá). Ý "không phải nạp giữa chừng" (chỉ có ở bullet card 25) được gộp vào subtitle card 25: "Săn nhiều việc cùng lúc, không phải nạp giữa chừng." Không thêm lợi ích mới, không đổi con số.
- Checklist: MỘT loại icon (CheckIcon 17/2) + MỘT màu (text-primary) cho cả hai card; bỏ map icon từng dòng + type `PackFeatureIcon` (features thành `string[]`).
- Footer cam kết tách 3 ý có icon (RefreshCw/QrCode/ShieldCheck), `sm:grid-cols-3` desktop / xếp dọc mobile, 13px; "trong ~1 phút" viết rõ "trong khoảng 1 phút".
- Breadcrumb topbar Base.astro derive từ NAV_SECTIONS theo currentPath: "Nhóm / Trang" (vd "Gói & thanh toán / Nâng cấp", "Ứng tuyển / Theo dõi"); nhóm home (Tổng quan) chỉ tên trang; trang ngoài nav (/jobs, /cv/:id, /checkout) giữ cặp mặc định cũ — dùng chung `isActive` (mục dài nhất thắng) nên không sai khi /dashboard vs /dashboard/board.
- Placeholder search sidebar rút còn "Tìm nhanh…" + aria-label giữ nguyên nhãn đầy đủ; dropdown SidebarUserMenu thêm `title` cho tên + email (trigger đã có sẵn title).

**Phương án đã loại:** Đổi giá/viết lại CTA (ngoài phạm vi, ADR-256 giữ nguyên trọng số CTA); lấy số dư qua API/island mới (SSR có sẵn, tránh fetch thừa); breadcrumb truyền prop từng trang (12+ trang phải khai báo, dễ quên — derive một chỗ); breadcrumb hardcode riêng /upgrade (không nhất quán với /credits cùng nhóm).

**Hệ quả:** Component dùng chung bị ảnh hưởng: Base.astro (breadcrumb + placeholder — mọi trang user-space; breadcrumb giờ phản ánh nhóm nav của từng trang) và SidebarUserMenu.tsx (title tooltip — vô hại). `TopupPackFeature`/`PackFeatureIcon` export bị xóa — chỉ upgrade.astro dùng (đã kiểm tra grep). Mobile /upgrade chỉ thay đổi do mục 1 (dòng ngữ cảnh) + mục 4 (footer xếp dọc) — bản thân card + CTA không đổi, không phá UX-07.

**Kiểm chứng:** `npx tsc --noEmit` PASS; `npx vitest run` PASS 669/669 (baseline chung nhánh đã lên 669 do batch song song); DOM audit playwright 1440 xác nhận h1 32/700, headline 20/600, giá 32/700, breadcrumb "Gói & thanh toán / Nâng cấp", placeholder "Tìm nhanh…"; screenshot trước/sau 1440 + 390 (~/audits/cv-match/upgrade-ux-2026-11-18/).

## ADR-259 — 2026-11-19 — accepted — Trang chi tiết việc: cụm CTA luôn hiển thị kể cả việc chưa đối chiếu + sticky action bar mobile (mở rộng ADR-180, theo audit run-6 P0-1)

**Bối cảnh:** Walkthrough user mới (audit run-6) cho thấy việc mở từ Kho việc làm `/jobs` đa số CHƯA có match; toàn bộ cụm CTA ("Sẽ ứng tuyển", "Tạo CV riêng", "Mở tin đăng gốc") nằm trong nhánh `{match &&}` của `/jobs/[id]` → trang chi tiết không còn nút hành động nào, dead-end duy nhất là hộp chữ "Mở Đối chiếu". API shortlist (POST /api/applications) không hề cần match row — chỉ là lỗi template.

**Quyết định:**
- Cụm CTA tách khỏi match-panel, đặt ĐẦU cột phải, hiển thị MỌI lúc: "Sẽ ứng tuyển" (primary, label ngắn + caption giải thích) / "Tạo CV riêng cho vị trí này" / "Mở tin đăng gốc". Nút có `[data-shortlist]` thay vì id để bind nhiều instance.
- Sticky action bar mobile (`fixed bottom-0`, md:hidden): "Sẽ ứng tuyển" full-width + nút icon mở tin gốc — hành động chính luôn trong vùng ngón tay khi lướt JD dài (audit: mọi action cũ nằm đầu trang, vùng tệ nhất). Spacer `h-16` chừa chỗ.
- Nhánh chưa match đổi copy: giải thích vì sao chưa có điểm + 2 lối đi (ứng tuyển luôn / mở "Đối chiếu việc mới"), thay vì chỉ link chữ "Đối chiếu".

**Hệ quả:** Người dùng từ Kho việc làm ứng tuyển được việc bất kỳ không cần chạy match trước. Không đổi API, không đổi ADR-180 contract (toast + redirect `?new` highlight giữ nguyên).

**Kiểm chứng:** tsc PASS; playwright: việc chưa match có 2 nút shortlist + sticky bar ở y=788 khi cuộn sâu 3000px; bấm ứng tuyển việc chưa match → `/dashboard/board` với thẻ mới xuất hiện.

## ADR-260 — 2026-11-19 — accepted — Board: màu header cột gán theo VỊ TRÍ thay vì hash id (điều chỉnh ADR-091, theo audit run-6 P1-4)

**Bối cảnh:** ADR-091 gán pastel màu cột theo hash id — 2 cột bất kỳ có thể trùng màu (run-4 thấy 2 cam, run-6 thấy 2 xanh), user không phân biệt giai đoạn khi màu trùng.

**Quyết định:** `COLUMN_ACCENTS[index % length]` — cột đứng cạnh nhau LUÔN khác màu (palette 6 > số cột seed mặc định 4-6); đổi thứ tự cột (kéo header) thì màu đi theo vị trí mới. Cột user tự tạo (>6) có thể trùng màu với cột xa — chấp nhận.

**Kiểm chứng:** tsc PASS, 669/669.

## ADR-261 — 2026-11-20 — accepted — Nút "Tìm việc mới" dùng loading screen minh họa thay danh sách trong lúc matching

**Bối cảnh:** Loading của matching trên `/dashboard` đang là ba hàng skeleton. Chủ project muốn khi bấm "Tìm việc mới" chuyển sang một loading screen rõ ràng hơn, cùng ngôn ngữ trực quan với pane loading của lộ trình ứng tuyển.

**Quyết định:** Thay nội dung `#match-skeleton` bằng pane loading cao tối thiểu 24rem (28rem từ `sm`): minh họa CV và kết quả đang được đối chiếu, status + mô tả, thanh indeterminate. Pane tiếp tục thay toàn bộ `#todo-section` trong lúc request; trạng thái lỗi khôi phục danh sách và thành công reload như ADR-226. Chuyển động trang trí tôn trọng `prefers-reduced-motion`; status dùng `role="status"` và `aria-live="polite"`.

**Hệ quả:** Bấm tay, auto-run và `?welcome=1` cùng handler đều dùng cùng loading screen; không đổi API matching, cache, giới hạn lượt AI hay xử lý lỗi.

## ADR-262 — 2026-11-20 — accepted — Matching dùng status loading gọn, giữ danh sách việc hiện tại trên màn hình

**Bối cảnh:** Loading screen toàn pane của ADR-261 đẩy danh sách việc làm ra khỏi vùng nhìn và làm section thống kê chiếm gần hết chiều cao màn hình. Người dùng yêu cầu giữ không gian cho phần việc làm.

**Quyết định:** Thay loading pane cao bằng status một hàng (spinner + dòng trạng thái, thanh indeterminate ngắn trên màn rộng). Trong lúc POST `/api/match`, giữ danh sách hiện tại hiển thị; status nằm ngay trước danh sách và tự ẩn khi lỗi. Nén section đầu trang: ba chỉ số chuyển thành các ô thấp, gọn; phần ví, lượt AI, vé việc và nút chạy giữ nguyên.

**Hệ quả:** Kết quả cũ vẫn xem được trong lúc matching, sau thành công trang tải lại để hiển thị kết quả mới. Không thay API, toast, auto-run, hay logic matching. Quyết định này supersedes cách trình bày loading của ADR-226 và ADR-261.

## ADR-263 — 2026-11-20 — accepted — Khôi phục loading screen toàn pane cho matching; giữ section thống kê gọn

**Bối cảnh:** Người dùng xem bản status loading gọn và yêu cầu quay lại loading screen minh họa toàn pane như ADR-261.

**Quyết định:** Khi matching chạy, hiện pane minh họa CV/kết quả, status và thanh indeterminate; pane thay danh sách hiện tại. Lỗi khôi phục danh sách, thành công tải lại trang. Giữ việc nén section thống kê ở đầu trang theo ADR-262 để phần nội dung phía trên vẫn gọn. Animation trang trí tiếp tục tôn trọng `prefers-reduced-motion`.

**Hệ quả:** Quyết định này supersedes phần loading presentation của ADR-262; luồng API, xử lý lỗi, auto-run và giới hạn AI không đổi.

## ADR-264 — 2026-11-20 — accepted — Bỏ rate limit 3 lần/15 phút cho matching

**Bối cảnh:** User bấm “Tìm việc mới” nhưng bị 429 `rate_limited` khi đã chạy matching ba lần trong 15 phút. User yêu cầu bỏ giới hạn này.

**Quyết định:** Gỡ rate limit `llm-match` khỏi `/api/match`, MCP `run_match` và `/api/jobs/:id/rescore`; xóa biến `LLM_MATCH_15M_LIMIT` và hiển thị/copy giới hạn đã hết hiệu lực. Không thay đổi guard ngân sách LLM toàn hệ thống, quota 20 match credits/user, giới hạn cứng 10 job/run, cache TTL 7 ngày hay quyền scope `match:run`.

**Hệ quả:** Matching có thể chạy nhiều lần liên tiếp, nhưng lượt thành công vẫn tiêu credit theo ADR-189 và call mới vẫn bị chặn khi ngân sách tháng chạm ngưỡng. Các rate limit của roadmap, tailor, ví và thao tác khác không đổi.

## ADR-265 — 2026-11-20 — accepted — Gộp ngữ cảnh Ví hồ sơ vào header “Quyết định ứng tuyển”

**Bối cảnh:** `/dashboard` hiển thị trạng thái Ví hồ sơ thành một banner riêng ngay trên section “Quyết định ứng tuyển”, khiến cùng một vùng nội dung có hai khung lớn liên tiếp trước danh sách việc làm.

**Quyết định:** Bỏ banner ví độc lập. Gộp tên hồ sơ, số kỹ năng, trạng thái đạt chuẩn và link cập nhật thành hàng ngữ cảnh trong cùng section; desktop đặt cạnh tiêu đề khi đủ chỗ, màn hẹp xếp dưới tiêu đề. Giữ dải ba chỉ số, số dư, lượt AI, CTA và loading screen.

**Hệ quả:** Header ứng tuyển là một panel thống nhất, bớt một khung viền và khoảng cách trước danh sách việc làm. Không đổi dữ liệu Ví, trạng thái sẵn sàng hay luồng matching.

## ADR-266 — 2026-11-20 — accepted — Redesign bố cục section “Quyết định ứng tuyển”

**Bối cảnh:** Sau khi gộp banner Ví vào section, bố cục cũ vẫn giữ ba stat card màu và hàng điều khiển rời rạc, chưa tạo phân cấp rõ cho thông tin và hành động.

**Quyết định:** Tổ chức lại section thành ba lớp: tiêu đề và ngữ cảnh hồ sơ ở đầu; ba chỉ số trong một dải trung tính; vùng matching riêng bên phải trên màn rộng, gồm số dư lượt AI/vé việc, lần đối chiếu gần nhất và CTA. Màn hẹp xếp dọc; giữ nguyên dữ liệu, điều kiện nút, link và loading pane toàn màn hình.

**Hệ quả:** Section dùng một khung thống nhất, bớt màu nền cạnh tranh và gom các thao tác matching vào một vùng dễ quét; danh sách việc bắt đầu gần hơn với đầu trang. Không đổi API hay hành vi matching.

## ADR-267 — 2026-11-20 — accepted — Lịch dùng chung chế độ tháng, tuần và ngày

**Bối cảnh:** Brief redesign lịch yêu cầu ba chế độ xem nhất quán, điều hướng qua lại giữ ngày đang chọn, và tận dụng dữ liệu sự kiện hiện có. ADR-155 đã chọn month/day-only; lịch hiện có cần thêm tuần mà không đổi nghiệp vụ.

**Quyết định:** Giữ một island `ScheduleCalendar` tại `/dashboard/calendar`, với view state `month | week | day`, selected date và cùng một collection sự kiện đã lọc. Tháng hiển thị lịch 7 cột và rail sự kiện sắp tới; ngày giữ mini-month cùng time-grid 24 giờ; tuần hiển thị time-grid 7 ngày trên desktop và dải chọn 7 ngày cùng agenda ngày chọn trên mobile. Điều hướng tuần ±7 ngày, ngày ±1 ngày; đổi chế độ giữ selected date. Event click tiếp tục mở dialog hiện có. Thống kê chỉ dùng số đơn ứng tuyển, phỏng vấn sắp tới và sự kiện hoàn tất từ dữ liệu đã tải; bỏ tỷ lệ phản hồi vì không có nguồn hiện tại.

**Giữ nguyên:** API/schema, quyền sở hữu và mutation event, bộ lọc loại, tạo/hoàn tất/xóa, kéo đổi giờ trong day view, màu semantic event và luồng gắn ứng tuyển. Mỗi event vẫn chiếm một giờ trên time-grid như ADR-155 vì `application_events` không lưu duration hoặc all-day; không thêm giả lập hai khả năng đó.

**Hệ quả:** ADR-267 supersedes phần month/day-only presentation của ADR-155. Month/week/day không tải dữ liệu riêng hay đổi route; responsive weekly agenda chỉ là một cách trình bày cùng tuần. Kéo đổi giờ vẫn chỉ có trong day view theo ADR-156.

## ADR-268 — 2026-11-20 — accepted — Lộ trình ứng tuyển: trạng thái lỗi có hành động đúng và không lặp thông báo

**Bối cảnh:** Khi chiến lược phỏng vấn bị chặn vì vị trí chưa có CV riêng, trang hiển thị cùng một thông báo ở panel chính và hàng phụ; panel căn giữa với khoảng trống lớn và chỉ có nút “Thử lại”, dù thao tác đúng là tạo CV.

**Quyết định:** Panel chính căn nội dung theo trục trái, nêu trạng thái rõ ràng và phân biệt lỗi cần vé việc với lỗi thử lại được. Khi cần vé, CTA “Tạo CV riêng” gọi luồng tailor hiện có; lỗi khác giữ nút thử lại và trạng thái bận. Khu phụ trình bày số kỹ năng thiếu/đã sẵn sàng thành chỉ số gọn; chỉ hiển thị lỗi coach tại đây khi vẫn có vòng để người dùng tiếp tục xem, tránh lặp lỗi khi danh sách vòng rỗng.

**Hệ quả:** Không đổi quyền truy cập, API hay logic tạo CV/coach. Lỗi vé việc vẫn do server quyết định; CTA chỉ giúp người dùng đi đúng luồng hiện có.

## ADR-269 — 2026-11-20 — accepted — Trang lộ trình ứng tuyển lấp đầy phần thân trang còn lại

**Bối cảnh:** Panel lộ trình kết thúc ngay sau nội dung ngắn, để lại một vùng trống lớn phía dưới trong khi trang đang dùng chiều cao viewport đầy đủ. Chủ project yêu cầu kéo panel đến hết phần thân trang.

**Quyết định:** Root của `ApplyBriefPage` nhận chiều cao linh hoạt còn lại từ app shell. Khung stepper/panel chiếm phần không gian còn lại; tabpanel giãn theo khung và hàng tóm tắt/coach giữ ở cuối. Nội dung nhiều bước vẫn được phép tăng chiều cao tự nhiên.

**Hệ quả:** Header trang và chọn cột giữ nguyên kích thước; không đổi dữ liệu, điều hướng hay thao tác lộ trình.

## ADR-270 — 2026-11-20 — accepted — Lộ trình ứng tuyển: minh họa lỗi nhiều màu, header gọn và bỏ bộ chọn cột

**Bối cảnh:** Review UI trang lộ trình yêu cầu (1) trạng thái thiếu vé trực quan hơn với graphic và animation, (2) bỏ hàng chips chọn cột, (3) thu gọn header.

**Quyết định:** Trạng thái `followup_ticket_required` có minh họa CV riêng cùng các lợi ích CV/lộ trình/phỏng vấn/chấm điểm, dùng Motion đã cài và tôn trọng reduced-motion; lỗi khác giữ khối thử lại gọn. Header gom công ty, điểm, tiến độ và trạng thái vào meta line, đưa nút quay lại và hành động về một hàng từ breakpoint `lg`. Bỏ bộ chọn cột khỏi trang chi tiết cùng state/mutation client chỉ phục vụ nó; cập nhật ADR-180 phần mobile. Khi trạng thái thiếu vé đang hiện, ẩn CTA tạo CV trên header để chỉ còn một nút chính trong minh họa. Quyết định này supersedes phần layout ADR-251 nhắc hàng chọn cột cạnh pane loading.

**Hệ quả:** Desktop tiếp tục đổi cột bằng kéo-thả; offer/reject tiếp tục tự chuyển cột. Mobile không còn thao tác chuyển cột thủ công từ trang chi tiết. API GET vẫn trả `columnId` và `columns` để không đổi contract hiện có; không thay backend hay schema.

## ADR-271 — 2026-11-20 — accepted — Xem chi tiết việc từ header lộ trình bằng liên kết tên việc

**Bối cảnh:** Header trang Lộ trình có nút “Apply / Xem tin gốc”, nhưng người dùng cần mở trang chi tiết việc ngay trong app mà không thêm nút xem riêng.

**Quyết định:** Khi có `jobId`, tên việc cùng metadata công ty/điểm/trạng thái là một anchor tới `/jobs/[id]`, có affordance hover/focus. Link tin đăng ngoài chuyển thành text-link “Xem tin gốc”; không thêm nút xem chi tiết. Lối về Theo dõi và CTA CV giữ nguyên theo trạng thái hiện tại.

**Hệ quả:** Trang chi tiết app truy cập được trực tiếp từ tên việc; tin đăng nguồn vẫn mở tab mới. Không đổi route, API hay dữ liệu.

## ADR-272 — 2026-11-20 — accepted — Xé vé khi dùng công cụ đầu tiên của việc; CV riêng là bước cuối, không còn là chìa khoá

**Bối cảnh:** Luật xé vé của ADR-197 chỉ cho xé vé qua "Tạo CV tối ưu" (`/api/tailor` là nơi duy nhất gọi `ensureTicket`); plan/coach/roadmap/rescore chỉ đọc vé qua `getActiveTicket` nên trả 429 `followup_ticket_required` khi chưa có CV riêng — bấm vào chiến lược phỏng vấn không bao giờ chạy. Chủ project xác nhận intent ban đầu: bấm công cụ nào là chạy ngay; CV riêng là bước CUỐI của hành trình (làm xong lộ trình/chuẩn bị mới xuất CV), không phải điều kiện mở đầu.

**Quyết định:** 4 route `plan`/`coach`/`roadmap`/`rescore` đổi từ `getActiveTicket` sang `ensureTicket` — lần đầu dùng **bất kỳ** hạng mục nào trong bộ 5 cho một việc thì tự xé vé (trừ 1 followup credit, TTL 30 ngày, giữ nguyên cap 3 lần sinh/hạng mục và tier cache trả trước gate). Xoá mã lỗi `followup_ticket_required` + `FOLLOWUP_TICKET_REQUIRED_MESSAGE`; hết credit giờ là lỗi duy nhất: 429 `followup_credits_exhausted` (CTA nạp `/upgrade` theo ADR-225). `GET /api/applications/:id` thêm `hasTicket`; `ApplyBriefPage` chỉ auto-sinh coach (ADR-163) khi **đã có vé** — chưa có vé thì panel chính hiện CTA "Tạo chiến lược phỏng vấn" (kèm dòng chi phí 1 vé/30 ngày) để việc xé vé là hành động chủ đích, không đốt credit ngầm chỉ vì mở trang. Nút "Tạo CV riêng" trên header luôn hiển thị lại (bước cuối, dùng chung vé đã xé). Supersedes: phần "xé vé khi lần đầu tạo CV tối ưu" của ADR-197; trạng thái lỗi gate + CTA "Tạo CV riêng" của ADR-268; phần minh họa thiếu vé + ẩn CTA CV trên header của ADR-270 (giữ minh họa, đổi CTA sang tạo chiến lược phỏng vấn).

**Hệ quả:** Không đổi schema hay bảng `followup_tickets`; `ensureTicket`/`bumpTicketGen` giữ nguyên; rescore vẫn không trừ match credit (ADR-189). Nhánh unmerged `feat/tear-ticket-on-shortlist` (ADR-252) nếu merge sau thì giải conflict theo hướng này.

## ADR-273 — 2026-11-20 — accepted — Trang chi tiết việc dùng toàn chiều ngang, thay aside bằng dải trạng thái gọn

**Bối cảnh:** Aside trên `/jobs/[id]` chiếm gần nửa thân trang bằng CTA, phân tích AI và thông tin theo dõi; người dùng muốn đọc đầy đủ mô tả việc trên thân trang, đồng thời vẫn xem được trạng thái ứng tuyển và chi tiết đối chiếu mà không cần nút mở chi tiết mới.

**Quyết định:** Bỏ bố cục 2 cột và aside. Hiển thị hồ sơ vị trí cùng toàn bộ kỹ năng yêu cầu và mô tả công việc theo chiều ngang nội dung chính; thay aside bằng dải trạng thái ứng tuyển gọn ở đầu phần nội dung, kèm các thao tác hiện có. Đưa phân tích AI vào phần `<details>` có thể mở rộng; giữ lộ trình ở full-width phía dưới. Link tin gốc vẫn nằm trong hồ sơ vị trí; không thêm nút xem chi tiết.

**Hệ quả:** Người dùng đọc JD mà không bị cột bên cạnh thu hẹp, vẫn có thể theo dõi trạng thái, tạo CV, mở lộ trình, xem phân tích AI và truy cập tin gốc. Không đổi API, schema hay luồng hành động.

## ADR-274 — 2026-11-20 — accepted — Xác nhận trước khi dùng vé tạo chiến lược phỏng vấn lần đầu

**Bối cảnh:** CTA `Tạo chiến lược phỏng vấn` trên trang Theo dõi là hành động đầu tiên có thể kích hoạt vé và trừ 1 credit việc trong 30 ngày. Người dùng muốn được hỏi xác nhận trước khi việc đó xảy ra.

**Quyết định:** Khi chưa có vé, bấm CTA mở dialog xác nhận có minh họa trực quan, nêu rõ chi phí 1 vé và thời hạn 30 ngày. Chọn “Để sau” chỉ đóng dialog, không gọi API; chọn “Xác nhận và tạo” mới gọi endpoint coach hiện có. Khi đã có vé, giữ nguyên hành vi tự sinh coach lúc mở trang. Quyết định này điều chỉnh riêng điểm khởi phát coach so với nguyên tắc “bấm công cụ là chạy ngay” của ADR-272.

**Hệ quả:** Lần đầu dùng coach cần một thao tác xác nhận rõ ràng trước khi backend xé vé; không đổi API, quy tắc vé, cache, giới hạn sinh hay luồng tạo chiến lược.

## ADR-275 — 2026-11-20 — accepted — Empty state hết vé trên trang Theo dõi có minh họa và hành động nạp rõ ràng

**Bối cảnh:** Khi hết vé, panel coach chỉ hiện một dòng thông báo chung cùng nút “Nạp thêm việc”, nằm giữa một vùng trống lớn. Thông báo chung còn nhắc tạo CV riêng dù người dùng đang muốn tạo chiến lược phỏng vấn.

**Quyết định:** Thay nhánh `followup_credits_exhausted` trong `ApplyBriefPage` bằng bố cục hai vùng responsive: minh họa vé việc đã hết ở một bên, hướng dẫn gắn với chiến lược phỏng vấn và các công cụ được mở trong 30 ngày ở bên còn lại; CTA chính tới `/upgrade`, link phụ tới `/pricing`. Motion của illustration tôn trọng `prefers-reduced-motion`. Lỗi khác vẫn giữ trạng thái thử lại hiện có; không đổi API hoặc copy chung được dùng ở các route khác.

**Hệ quả:** Trạng thái hết vé dễ nhận biết và có bước tiếp theo rõ ràng trên cả màn rộng lẫn mobile, không gây hiểu nhầm về thao tác cần nạp. Không đổi số dư vé, billing hay điều kiện truy cập.

## ADR-276 — 2026-11-20 — accepted — Empty state hết vé gắn rõ với vị trí đang xem

**Bối cảnh:** Review hình ảnh ADR-275 cho thấy illustration ghi “0 còn” nhưng nhãn phía dưới lại nói “Sẵn sàng cho vị trí mới”; copy cũng chỉ nói “vị trí này” nên chưa kết nối rõ trạng thái vé với job đang mở.

**Quyết định:** Đổi nhãn illustration thành trạng thái nhất quán “Đã dùng hết vé miễn phí”; CTA panel nêu rõ “Chiến lược cần 1 vé việc”, đặt tên vị trí hiện tại (`jobTitle`) làm tiêu đề, hiện công ty nếu có, rồi giải thích hết vé và cách tiếp tục ngay bên dưới. Giữ CTA `/upgrade`, link `/pricing` và nội dung mở công cụ 30 ngày.

**Hệ quả:** Người dùng nhận ra ngay thông báo áp dụng cho đúng vị trí họ đang xem, không nhầm trạng thái vé đã hết với sẵn sàng sử dụng. Không đổi API, credit, hay luồng nạp.

## ADR-277 — 2026-11-20 — accepted — Trạng thái hết vé dùng màu đỏ cảnh báo có tương phản cao

**Bối cảnh:** Review tiếp theo cho thấy dù empty state đã nêu tên vị trí, badge hết vé và câu nguyên nhân vẫn nhạt, chưa nổi bật như một trạng thái chặn hành động.

**Quyết định:** Dùng icon cùng badge nền đỏ nhạt/chữ đỏ đậm cho “Hết vé miễn phí · cần 1 vé”; nhấn câu “Bạn đã dùng hết vé miễn phí” bằng chữ đỏ đậm. Tên vị trí vẫn là tiêu đề chính; phần hướng dẫn và CTA giữ thứ bậc hiện tại.

**Hệ quả:** Lý do chưa thể tạo chiến lược được quét thấy ngay, vẫn giữ màu đỏ cho trạng thái cảnh báo và CTA thương hiệu riêng. Không đổi API hay luồng vé.

## ADR-278 — 2026-11-20 — accepted — Stepper ứng tuyển luôn hiển thị đầy đủ tên vòng

**Bối cảnh:** Tab bar vòng ứng tuyển cắt tên dài bằng truncate và ẩn tên ở pane hẹp, khiến người dùng khó hiểu các vòng tiếp theo gồm những gì.

**Quyết định:** Luôn hiển thị tên đầy đủ trong từng tab, cho phép xuống dòng; bỏ timeline hint khỏi hàng stepper vì hint của vòng đang chọn đã có trong panel nội dung. Giữ số vòng, trạng thái, bàn phím ←/→ và mũi tên nối; bar chỉ cuộn ngang khi các tab tối thiểu không thể cùng vừa. Quyết định này supersedes phần truncate/ẩn tên của ADR-172.

**Hệ quả:** Người dùng quét được tên vòng đầy đủ trên màn rộng; trên màn hẹp có thể cuộn để đọc hết tên mà không làm chữ bị cắt. Không đổi dữ liệu hay thao tác chọn vòng.

## ADR-279 — 2026-11-20 — accepted — /upgrade dùng huy hiệu vé trực quan để so sánh số việc trong gói

**Bối cảnh:** Hai card giá có cùng cấu trúc và phần phân biệt số lượng chỉ nằm trong tên gói/dòng giá, nên người dùng khó quét nhanh giá trị 10 việc so với 25 việc.

**Quyết định:** Thay nhãn tên gói ở đầu mỗi card bằng huy hiệu vé có icon và số việc; giữ badge tiết kiệm trên gói 25. Bỏ phần lặp “+N việc” bên dưới giá, chỉ để đơn giá chính xác và thanh toán một lần. Giữ headline, giá lớn nhất trong card, danh sách quyền lợi, phân cấp CTA và các giá trị/luồng mua hiện tại theo ADR-256/258.

**Hệ quả:** Số lượng và mức tiết kiệm dễ so sánh hơn trước khi đọc chi tiết; không đổi giá, tính năng, quyền lợi, đơn hàng hoặc thanh toán.

## ADR-280 — 2026-11-20 — accepted — Calendar có rail sự kiện tháng và panel chi tiết ngày cạnh lịch

**Bối cảnh:** Trang lịch cần bám ba trạng thái tham chiếu: tháng kèm sự kiện sắp tới, ngày được chọn cạnh lịch, và tuần với timeline cùng chi tiết ngày. Giao diện hiện chỉ có rail ở tháng; tuần không có panel chi tiết, còn click ngày tháng chuyển sang time-grid nên làm mất ngữ cảnh tháng.

**Quyết định:** Tách tiêu đề “Lịch của tôi” khỏi nhóm điều khiển và trình bày ba KPI có dữ liệu thật. Tháng giữ lưới 7 cột bên trái và rail sắp tới bên phải; chọn ngày mở panel chi tiết thay rail, đóng panel trở về lịch tháng. Tuần dùng time-grid desktop với panel ngày bên phải; chọn ngày cập nhật panel, đóng panel cho timeline dùng toàn chiều rộng. Panel liệt kê sự kiện thật, có empty state và chỉ gợi ý mở lộ trình phỏng vấn hiện có khi event gắn với application. Giữ chế độ Ngày 24 giờ có kéo-thả, bộ lọc, dialog và mutation.

**Giới hạn dữ liệu:** Không hiển thị tỷ lệ phản hồi vì chưa có nguồn; không giả lập địa điểm, thời lượng, sự kiện cả ngày hoặc nội dung AI. Event tiếp tục chiếm một giờ trên time-grid theo schema hiện tại.

**Hệ quả:** Quyết định này supersedes cách trình bày tháng full-width và thao tác click-ngày chuyển ngay sang day view của ADR-155, đồng thời bổ sung panel chi tiết cho tháng/tuần so với ADR-267. API, schema, quyền sở hữu, dữ liệu, thao tác tạo/sửa/xóa/hoàn thành và kéo đổi giờ không đổi.

## ADR-281 — 2026-11-20 — accepted — Dialog xác nhận trước khi chạy "Tìm việc mới"

**Bối cảnh:** Nút "Tìm việc mới" trên trang Quyết định chạy matching ngay khi bấm, trong khi mỗi lần chạy tiêu 1 lượt AI (ADR-189) và mất ~30–60 giây. Người dùng có thể bấm nhầm hoặc không biết trước chi phí/thời gian cho tới khi danh sách biến thành loading pane.

**Quyết định:** Chèn một bước xác nhận dạng `<dialog>` native giữa nút và việc chạy, chỉ áp dụng cho cú bấm CHỦ ĐỘNG của người dùng. Dialog gồm: hero minh họa nhiều màu (thẻ hồ sơ → lõi AI sparkle/radar → quạt 3 thẻ việc với pill điểm 87/64/52 đúng idiom pill điểm của app, nền gradient indigo→sky→amber + blob mờ, chuyển động orbit/nét đứt chạy/thẻ nổi — đều `motion-safe`); ba dòng thông tin có chip màu riêng (so khớp tới 10 việc làm mới · tốn 1 lượt AI kèm số lượt còn lại và chính sách hoàn khi không chấm được việc mới · khoảng 30–60 giây); footer "Để sau" + "Bắt đầu tìm việc". Esc, nút hủy và bấm vùng trống của dialog (event trúng chính `<dialog>`) đều đóng. Hai luồng auto-run (`?welcome=1` ADR-188 và `data-auto-run` ADR-044) gọi thẳng `runMatch()` tách riêng, không qua dialog để không chặn onboarding. Luồng chạy thật, API và semantics credit không đổi.

**Kỹ thuật:** Dialog native để 0 hydration, có sẵn focus trap/Esc/top-layer. Chuỗi hiển thị precompute ở frontmatter (HC#13); keyframes `match-pop/fade/dash/float/pulse` nằm trong `global.css` kèm guard `prefers-reduced-motion`. Gotcha: Tailwind preflight reset `margin: 0` giết `margin: auto` của UA stylesheet cho modal dialog — dialog bị dính góc trên-trái; phải thêm `m-auto` class.

## ADR-282 — 2026-11-20 — accepted — Rail sự kiện tháng thu gọn được và không kéo cao trạng thái rỗng

**Bối cảnh:** Trên viewport hẹp, rail sự kiện rỗng bị căn giữa trong chiều cao cả lưới tháng, tạo vùng trống lớn và làm phần lịch bị chật. Người dùng cần chủ động mở rộng lịch khi muốn tập trung xem ngày.

**Quyết định:** Rail tháng tự cao theo nội dung; trạng thái rỗng dùng bố cục gọn. Nút thu gọn đặt trong header của rail; khi rail ẩn, nút mở lại xuất hiện trong header lịch và lưới dùng toàn bộ chiều ngang. Trên desktop rail có giới hạn chiều cao và cuộn nội bộ khi danh sách dài; dưới desktop rail xếp sau lưới và không có chiều cao rỗng.

**Hệ quả:** Người dùng có thể ưu tiên toàn chiều ngang cho lịch và mở rail lại ngay tại header. Không đổi dữ liệu, API hoặc hành vi sự kiện.


## ADR-285 — 2026-11-20 — accepted — Bỏ vé việc: MỘT pool credit cho mọi tính năng AI, mỗi lần chạy trừ 1 credit

**Bối cảnh:** Mô hình vé việc (ADR-197, chỉnh ADR-272) tạo 2 đơn vị song song (lượt AI tìm việc 20 + vé việc 3) và nhiều luật đi kèm (TTL 30 ngày, cap 3 lần/hạng mục, gate theo việc) — owner xác nhận user khó hiểu và khó giải thích. Quyết định gộp về MỘT đơn vị "credit" duy nhất, đúng nghĩa chi phí AI: mọi tính năng dùng LLM đều trừ credit, tạo lại tốn thêm.

**Quyết định:** `users.match_credits` (giữ tên cột lịch sử) là pool credit chung 20 credit miễn phí/tài khoản. Quét việc giữ nguyên `consumeMatchCreditOrFirstRun` (lần đầu miễn phí, F19). Mỗi lần SINH MỚI kết quả (tailor/roadmap/plan/coach/rescore) trừ 1 credit qua `consumeCredit` mới (atomic `WHERE > 0`), đặt SAU validation rẻ + cache check và TRƯỚC LLM; LLM hỏng / không sinh kết quả → `refundCredit` hoàn lại. Migration 0026: cộng dồn `followup_credits` vào `match_credits`, DROP cột + DROP bảng `followup_tickets`. Xoá `ensureTicket`/`getActiveTicket`/`bumpTicketGen`/`ticketAllowsGen`/`listActiveTickets` và mã lỗi `followup_ticket_required`/`ticket_gens_exhausted`; `TOPUP_EXHAUSTED_CODE` thống nhất `'credits_exhausted'` toàn app. Bỏ auto-sinh coach khi mở trang (ADR-163) — mở trang không bao giờ tự tốn credit; hero CTA + dialog xác nhận "1 credit/lần tạo". Giá gói giữ nguyên 99k/199k, đơn vị hiển thị đ/credit. Supersedes: ADR-197 toàn bộ mô hình vé, ADR-272 (xé vé khi dùng công cụ đầu tiên), phần auto-coach ADR-163, `hasTicket`/CTA gate của ADR-269/272; điều chỉnh ADR-189: `match_credits` giờ là credit dùng chung, không chỉ lượt quét.

**Hệ quả (audit chống lạm dụng):** (1) trừ atomic 1 statement — không double-spend kể cả request song song; (2) refund chỉ khi LLM thật sự không trả kết quả — không có đường "gây lỗi để free", chạy toàn cache không charge; (3) cache TTL trả trước gate — input không đổi không tốn lần 2; (4) rate limit per-user per-route + `guardLlmBudget` (F29) trần thiệt hại mỗi user; (5) ownership check trước charge. Rủi ro còn lại (accepted): farm tài khoản mới nhận 20 credit — chi phí farming đã được nâng bởi email verification bắt buộc + OAuth; có thể hạ default sau nếu thấy lạm dụng. Dashboard/overview//credits//upgrade//pricing/terms đổi sang đơn vị "credit"; `SidebarUserMenu` bỏ dòng vé; số dư có thể vượt 20 sau khi nạp (bar % hiển thị theo mức miễn phí, cap 100%).

## ADR-284 — 2026-11-20 — accepted — Chuyển động thu/mở rail lịch ngắn và tôn trọng reduced-motion

**Bối cảnh:** Thu/mở rail đã đổi bố cục đúng nhưng trạng thái chuyển tức thì, khiến việc lịch nở ra hoặc rail xuất hiện bị đột ngột.

**Quyết định:** Animate cột lưới, khoảng cách, chiều cao tối đa, opacity và translate trong 300ms với easing giảm tốc; khi `prefers-reduced-motion` bật, bỏ transition.

**Hệ quả:** Thao tác thu/mở có phản hồi liên tục mà không thêm thư viện animation hay thay đổi dữ liệu.

## ADR-286 — 2026-11-20 — accepted — Nút mở lại rail lịch là tay nắm riêng ở mép ngoài

**Bối cảnh:** Nút mở lại rail đặt trên thanh công cụ của lịch khiến aside trông như một chế độ của calendar, dù rail là panel độc lập.

**Quyết định:** Nút thu gọn ở trong aside. Khi aside ẩn, nút mở lại trở thành tay nắm nhỏ ở mép phải vùng nội dung, nằm ngoài section lịch và không chiếm cột lưới. Giữ chuyển động theo ADR-284. Quyết định này supersedes vị trí nút mở lại trong header lịch của ADR-282.

**Hệ quả:** Thanh điều khiển lịch chỉ giữ thao tác ngày; aside vẫn mở lại được mà calendar không phải dành chiều ngang cho một cột phụ.

## ADR-287 — 2026-11-20 — accepted — Empty state lịch dùng minh họa calendar nhiều màu

**Bối cảnh:** Empty state rail sự kiện chỉ có icon calendar đơn sắc nên chìm giữa khoảng trắng và chưa gợi được nội dung lịch.

**Quyết định:** Thay icon rời bằng minh họa calendar nhiều lớp màu tím, xanh và vàng, có dấu sparkle/check trang trí; đặt cạnh tiêu đề, lời hướng dẫn và CTA thêm sự kiện. Giữ copy và mutation hiện có, không giả lập dữ liệu sự kiện.

**Hệ quả:** Empty state có điểm nhận diện thị giác rõ hơn mà vẫn giữ nguyên ý nghĩa và thao tác.
**Hệ quả (audit chống lạm dụng):** (1) trừ atomic 1 statement — không double-spend kể cả request song song; (2) refund chỉ khi LLM thật sự không trả kết quả — không có đường "gây lỗi để free", chạy toàn cache không charge; (3) cache TTL trả trước gate — input không đổi không tốn lần 2; (4) rate limit per-user per-route + `guardLlmBudget` (F29) trần thiệt hại mỗi user; (5) ownership check trước charge. Rủi ro còn lại (accepted): farm tài khoản mới nhận 20 credit — chi phí farming đã được nâng bởi email verification bắt buộc + OAuth; có thể hạ default sau nếu thấy lạm dụng. Dashboard/overview//credits//upgrade//pricing/terms đổi sang đơn vị "credit"; `SidebarUserMenu` bỏ dòng vé; số dư có thể vượt 20 sau khi nạp (bar % hiển thị theo mức miễn phí, cap 100%).

## ADR-288 — 2026-11-20 — accepted — SePay chuyển workspace LIVE trên production: webhook riêng + API key sinh riêng, bỏ biến test

**Bối cảnh:** Từ ADR-234 production chạy SePay TEST MODE (secret SEPAY_WEBHOOK_APIKEY = token test + SEPAY_WEBHOOK_ACCOUNT = STK test) — tiền thật chuyển vào BIDV 8886612856 không tự đối soát. Owner yêu cầu chuyển LIVE trước đợt deploy production.

**Quyết định:** Trên workspace SePay LIVE tạo webhook "Viecnhanhai Production" → `https://viecnhanhai.com/api/webhooks/sepay`: chỉ tài khoản BIDV 8886612856, loại "Tiền vào", JSON, tự gửi lại khi lỗi, bật "Dùng để xác thực thanh toán", auth **API Key** (header `Authorization: Apikey <key>` — khớp code sepay.ts hiện có, không cần HMAC/OAuth). Key là **chuỗi tự sinh `vnh_live_<48 hex>`** (random 24 bytes) chứ KHÔNG dùng company API token — key chỉ là shared secret webhook, không mang quyền gọi API. Secret production `SEPAY_WEBHOOK_APIKEY` đổi sang key này; **xoá** `SEPAY_WEBHOOK_ACCOUNT` khỏi production → code fallback về `SEPAY_BANK_ACCOUNT` (BIDV 8886612856, đúng STK QR khách thấy). Staging GIỮ NGUYÊN test mode (ADR-234) làm nơi thử nghiệm.

**Hệ quả:** Webhook LIVE giờ bắn tới production với key mới — đã smoke: không key/sai key → 401 fail-closed; đúng key → 400 invalid_payload (auth pass). Đơn LIVE chỉ tự cộng credit khi code `de2b070` (ADR-285) được deploy + migration 0026 áp production — trước đó đơn thật markPaid vẫn cộng vào followup_credits (vé) sẽ bị migration drop → KHÔNG cho khách mua trước khi deploy xong. Lịch sử gửi/sự cố theo dõi ở SePay tab "Lịch sử gửi"/"Sự cố".

## ADR-289 — 2026-11-21 — accepted — Dialog focus container/field đầu tiên thay vì nút đầu tiên: bỏ focus ring hiện sẵn trên nút khi mở

**Bối cảnh:** Mở mọi dialog trong app đều thấy viền tím (focus-visible ring) quanh nút đầu tiên ("Hủy"/"Để sau"): (1) Radix `AlertDialog` mặc định focus nút Cancel ngay khi mở, `Dialog`/`Sheet` focus phần tử focusable đầu tiên; (2) native `<dialog>` dashboard (ADR-280/281) theo HTML spec focus phần tử focusable đầu trong `showModal()`. Chromium coi focus bằng script là keyboard-like → `:focus-visible` khớp → ring từ base class Button (`focus-visible:outline-2 focus-visible:border-ring`) hiện sẵn và ở nguyên tới khi click/Tab đi chỗ khác. Owner: "Bỏ đi".

**Quyết định:** Sửa tập trung ở wrapper UI, không đụng từng usage: (a) `AlertDialogContent` — mặc định `onOpenAutoFocus` preventDefault + `contentRef.focus()` (tabIndex=-1, outline-none); (b) `DialogContent` + `SheetContent` — preventDefault + focus **field nhập liệu đầu tiên** (`input:not([type=hidden])`, `textarea`, `select`) nếu có (giữ UX gõ ngay của dialog ghi chú/deadline), ngược lại focus chính content; caller override bằng prop `onOpenAutoFocus` của mình (preventDefault từ caller chặn cả handler mặc định nhờ `composeEventHandlers` của Radix); (c) native dialog dashboard: `tabindex="-1" autofocus outline-none` trên div hero đầu tiên — dialog focusing steps của spec focus div này thay vì nút "Để sau".

**Hệ quả:** Ring không còn hiện khi mở dialog; Tab/Shift+Tab/Esc/Enter giữ nguyên (focus ring vẫn hiện khi user THẬT SỰ Tab bằng bàn phím — giữ accessibility theo WCAG 2.4.7, cố ý không bỏ focus-visible khỏi Button base). Enter trên AlertDialog giờ không còn "may mắn" trúng nút Cancel (focus đang ở container) — bấm Enter không làm gì, phải chọn rõ; an toàn hơn cho action phá vỡ. Không đổi gì với dropdown-menu (menu là pattern riêng).

## ADR-290 — 2026-11-21 — accepted — Focus indicator toàn app đổi sang mực trung tính (--ring = --foreground), bỏ khung indigo quanh input khi focus

**Bối cảnh:** Sau ADR-289 (bỏ focus ring sẵn trên nút khi mở dialog) owner tiếp tục chỉ ra form login: input password đang focus có khung chữ nhật màu xanh. Mọi focus indicator của app (border-ring/outline-ring/ring-ring trên Input/Textarea/Select/Checkbox/Button + fallback `:focus-visible` toàn cục global.css) đều lấy màu từ một token `--ring: #4f46e5` (indigo) — nên bất kể chỗ nào đang focus cũng ló khung xanh, kể cả field đang gõ.

**Quyết định:** Đổi MỘT token trong `src/styles/global.css`: `--ring: var(--foreground)` (mực #0f172a) thay vì indigo đặc. Không đụng bất kỳ component nào — toàn bộ 25+ chỗ dùng `border-ring`/`outline-ring`/`ring-ring/*` và fallback `:focus-visible !important` tự đổi theo.

**Hệ quả:** Field/control đang focus giờ đổi viền sang đen mực thay vì xanh indigo — vẫn thấy rõ đang ở đâu (contrast ~17:1, tốt hơn cả W-05 viền control thường #64748B; WCAG 2.4.7/1.4.11 giữ nguyên). Điểm khác nút-trong-dialog (ADR-289): input text luôn match `:focus-visible` khi focus theo spec (kể cả click chuột) — đây là trạng thái "đang gõ", indicator có chức năng nên giữ hue trung tính thay vì bỏ hẳn. Brand indigo (`--primary`) không đổi — chỉ indicator focus đổi màu. Có thể revert bằng 1 dòng nếu owner muốn màu khác.

## ADR-291 — 2026-11-21 — accepted — Bỏ hẳn focus ring/outline toàn app theo owner, không chỉ đổi màu

**Bối cảnh:** Sau ADR-289 (bỏ ring sẵn trên nút khi mở dialog) owner tiếp tục chỉ ra form login: input đang focus có khung chữ nhật màu xanh. Đề xuất đổi hue indigo → mực trung tính bị owner từ chối thẳng: "không phải đổi màu mà bỏ cái đó luôn, tôi không muốn hiện cái ring đó nữa".

**Quyết định:** Gỡ toàn bộ focus indicator khỏi mọi control, ở nguồn class chứ không che bằng CSS: (1) xoá các utility `focus:`/`focus-visible:` ring-\*/outline-\*/border-ring trong ~40 file .tsx/.astro (Input, Textarea, Select, Checkbox, Button, Tabs, dialog close, nav link, trang admin...); (2) xoá rule fallback `:focus-visible { outline: 2px solid var(--ring) !important }` trong global.css. GIỮ NGUYÊN: `outline-none`, hover/bg-highlight states, viền đỏ lỗi `aria-invalid`, skip-link, `focus:bg-*` của menu. Điều chỉnh ADR-289: câu hệ quả "focus ring vẫn hiện khi user Tab bằng bàn phím (giữ accessibility)" không còn đúng.

**Hệ quả:** Không còn khung/ring quanh control ở bất kỳ trạng thái focus nào, toàn app, mọi môi trường. Input text vẫn cho thấy vị trí qua caret nháy. Tradeoff accessibility (owner chấp nhận rõ ràng): người dùng bàn phím mất chỉ báo focus khi Tab (WCAG 2.4.7 không đạt) — nếu cần phục hồi, revert commit này là đủ vì mọi thay đổi là xoá class thuần. Lưu ý vận hành song song: thay đổi này viết cùng lúc session khác đang làm ADR-290 (gỡ password) trong working tree — commit này chỉ chứa các file UI, không cuộm hunks của session đó.

## ADR-292 — 2026-11-21 — accepted — Dialog xác nhận đăng xuất redesign theo ngôn ngữ hero minh họa của ADR-281

**Bối cảnh:** Popup xác nhận đăng xuất (LogoutConfirmDialog, thay window.confirm từ 2026-10-23, dùng chung NavUser/MobileNav/AdminLogoutRow) chỉ có tiêu đề căn giữa + hai nút, trơ và lệch tông so với dialog "Tìm việc mới" (ADR-281) cùng hệ thống.

**Quyết định:** Redesign LogoutConfirmDialog theo đúng ngôn ngữ ADR-281: hero minh họa nhiều màu trên nền gradient rose→amber→indigo + blob mờ (khung "phiên" chứa thẻ avatar với chấm online xanh nhấp nháy, cánh cửa hé mở, mũi tên đứt nét chạy ra, avatar tròn indigo bước ra ngoài kèm sparkle amber — tái dùng keyframes match-dash/float/pulse, đều motion-safe); eyebrow chip đỏ nhạt "PHIÊN ĐĂNG NHẬP" + tiêu đề "Đăng xuất khỏi Việc Nhanh AI?" + mô tả căn trái editorial; dòng meta an toàn (ShieldCheck emerald) xác nhận tài khoản/credit/dữ liệu được giữ nguyên và có thể đăng nhập lại; footer "Hủy" + "Đăng xuất" (destructive mềm như cũ), mobile stack full-width flex-col-reverse. Nội dung AlertDialogContent đổi sang p-0 overflow-hidden để hero full-bleed; chỉ override trong LogoutConfirmDialog, không đụng alert-dialog.tsx dùng chung. Hành động confirm (POST logout qua form ẩn) và focus mở dialog (ADR-289) không đổi.

**Hệ quả:** Một ngôn ngữ confirmation thống nhất toàn app (Tìm việc mới + đăng xuất); popup đăng xuất có thêm thông điệp trấn an giảm lo mất dữ liệu/credit khi đăng xuất. Admin console cũng nhận diện mạo mới vì dùng chung component (tiêu đề vẫn "Việc Nhanh AI", chấp nhận cho cả hai bối cảnh).

## ADR-294 — 2026-11-21 — accepted — Sidebar đổi thứ tự nhóm: ỨNG TUYỂN lên trước HỒ SƠ NGHỀ NGHIỆP

**Bối cảnh:** Owner yêu cầu đưa nhóm ỨNG TUYỂN (Việc làm / Theo dõi / Lịch) lên trên nhóm HỒ SƠ NGHỀ NGHIỆP (Ví hồ sơ / CV đã lưu) — việc làm là tác vụ hằng ngày, hồ sơ chỉ ghé thỉnh thoảng. ADR-257 đang đặt Hồ sơ trước Ứng tuyển.

**Quyết định:** Đổi thứ tự trong NAV_SECTIONS ở CẢ HAI nơi định nghĩa (duplicate có chủ đích, ADR-257: desktop `Base.astro` + drawer mobile `MobileNav.tsx`): Tổng quan → **ỨNG TUYỂN** → HỒ SƠ NGHỀ NGHIỆP → GÓI & THANH TOÁN. Thành phần từng nhóm không đổi.

**Hệ quả:** Cấu trúc 4 nhãn của ADR-257 giữ nguyên, chỉ đổi thứ tự 2 nhóm đầu — chuỗi thứ tự ghi trong ADR-257 được thay bởi ADR này. Breadcrumb topbar derive theo href (không phụ thuộc thứ tự mảng) nên không đổi hành vi. Vận hành song song: hunk `Base.astro` của thay đổi này bị commit focus-ring `1fc2271` cuộm (session khác commit khi working tree đang chứa edit này); `MobileNav.tsx` + docs nằm trong commit riêng của ADR này.

## ADR-293 — 2026-11-21 — accepted — Bỏ mật khẩu người dùng: đăng nhập email hoàn toàn bằng mã OTP (passwordless)

**Bối cảnh:** Owner chỉ vào ô mật khẩu trang /login: "Bỏ tính năng nhập password ở đăng nhập và đăng ký đi, chỉ sử dụng email và xác thực OTP hoặc là các bên thứ 3". Mật khẩu user tồn tại từ ADR-016 (PBKDF2 + verify email bắt buộc), luồng quên/đặt lại qua OTP từ ADR-186 — nhưng mọi luồng email vốn đã dùng OTP 6 số làm bằng chứng sở hữu mailbox, mật khẩu chỉ còn là lớp phụ.

**Quyết định:** (1) `email-flow.ts` chỉ còn 3 action `register|login|verify-otp`: login GỬI OTP thay vì verify mật khẩu (email chưa có tài khoản → 404 `email_not_found`, UI gợi ý chuyển tab đăng ký kèm email đã nhập — chấp nhận lộ enumeration vì tab đăng ký vốn đã lộ qua 409 `email_exists`, đổi lấy UX không đường chết); verify-otp thống nhất — mã đúng = chứng minh sở hữu mailbox = tạo session cho MỌI tài khoản (đã verify: đăng nhập; chưa verify: `COALESCE(verified_at)` rồi vào app), bỏ filter `verified_at IS NULL` và bước re-hash mật khẩu; XOÁ action `forgot`/`check-otp`/`reset` cùng toàn bộ chính sách mật khẩu (ADR-200). (2) OTP dùng lại MỘT purpose `verify_email` (copy email khác nhau theo trạng thái verified: "Mã đăng nhập" vs "Mã xác minh") — không cần đụng CHECK constraint `auth_tokens`. (3) Migration 0027 `ALTER TABLE users DROP COLUMN password_hash` — xóa hash chết (hygiene dữ liệu cá nhân PDPL); LƯU Ý destructive không đảo ngược: rollback code sau migration = người dùng không còn đường đăng nhập mật khẩu (OTP vẫn hoạt động). (4) Xoá `POST /api/auth/password` + PasswordPanel/ChangePasswordForm + tab "Mật khẩu" (/security còn Passkey + Phiên, SettingsDialog, settings.astro); xoá tài khoản bỏ nhánh proof mật khẩu (ADR-220 chỉ còn passkey step-up / session-only). (5) THAY năng lực "thu hồi mọi phiên khác" vốn chỉ tồn tại qua đổi mật khẩu (ADR-034): giữ `deleteOtherSessionsStmt` + thêm `POST /api/auth/logout-others` + nút "Đăng xuất mọi thiết bị khác" trong SessionsPanel; `revokeProgrammaticTokensStmts` xóa (caller duy nhất là đổi/reset mật khẩu). (6) `identity.ts` OAuth link không còn NULL password_hash — F02/ADR-208 vô nghĩa khi chủ mailbox luôn tự lấy lại được tài khoản chưa verify qua OTP login. (7) Admin console (`ADMIN_PASSWORD_HASH` env) KHÔNG đổi — hệ thống riêng; `password.ts` giữ lại cho admin.

**Hệ quả:** Supersedes ADR-030 (form email+password trước), ADR-034 (đổi mật khẩu), ADR-186 phần quên/đặt lại mật khẩu (phần OTP đăng ký giữ), ADR-200 (min-length), ADR-208 (NULL password pre-hijack). AuthScreen còn 3 mode `login|register|otp` (URL `?mode=forgot|reset` → login), nút submit login đổi "Tiếp tục"; OTP 6 số + glow ADR-202 + auto-submit + resend 60s + consent ADR-201 giữ nguyên; rate limit theo action giữ (login 10 / verify 10 / register 4 mỗi IP + khóa email 5 lần sai mã). /privacy bumped 1.4 + /terms cập nhật ("không lưu mật khẩu"). Vận hành song song: ADR-291 (bỏ focus ring) viết cùng lúc trong working tree — AuthScreen viết lại theo ADR này đã chủ động bỏ focus-within utilities để khớp ADR-291; đua số ADR 3 lần liên tiếp trong ngày (289→293).

## ADR-295 — 2026-11-21 — accepted — Panel "Chi tiết ngày" đồng bộ ngôn ngữ thị giác với rail "Sự kiện sắp tới"

**Bối cảnh:** ADR-280 cho panel chi tiết ngày thay rail sự kiện khi chọn ngày, nhưng hai panel lệch tông: rail có empty-state minh họa mini-lịch 3D màu (violet/sky/amber + sparkle + check) trong khi panel chi tiết ngày chỉ có icon lịch xám + hai dòng chữ, lại kéo full-height theo grid để lại khoảng trắng lớn (674px cho nội dung ~200px).

**Quyết định:** Đồng bộ hai panel trong ScheduleCalendar: (1) tách minh họa empty-state mini-lịch 3D thành biến `emptyCalendarArt` dùng chung cho cả rail "Sự kiện sắp tới" và panel "Chi tiết ngày đã chọn" (cùng bố cục grid minh-họa-trái/chữ-phải); (2) panel chi tiết ngày thêm `self-start` để khít nội dung như rail thay vì stretch toàn cột. Hành vi thay nhau khi chọn/đóng ngày theo ADR-280 không đổi (verify playwright: rail biến mất khi mở chi tiết, quay lại khi đóng).

**Hệ quả:** Hai panel thay nhau trong cùng vị trí mà thị giác liền mạch; panel chi tiết ngày rút từ 674px xuống 264px ở empty state, hết vùng trắng; sửa minh họa sau này chỉ đụng một chỗ (biến chung). Áp cho cả view tháng lẫn tuần vì dùng chung `renderDayDetails`.

## ADR-296 — 2026-11-21 — accepted — /credits redesign phong cách business dashboard: số dư "X/20" + bar phần còn (bỏ ring gauge + card tint), usage bảng bar dày theo tính năng, lịch sử giao dịch bảng luôn hiển thị (bỏ disclosure) — supersede phần trình bày của ADR-227/236/243, data layer giữ nguyên

**Bối cảnh:** owner yêu cầu redesign `/credits` "theo phong cách business" (họ tham chiếu Stripe dashboard/Linear/OpenRouter — cùng dòng tham chiếu HC#12b). Trình bày cũ mang tính consumer: hero card tint lavender + ring gauge conic-gradient "%" (ADR-227/236), usage dạng list 3 cột lỏng lẻo không có cấu trúc bảng, lịch sử giao dịch ẩn trong `<details>` disclosure.

**Quyết định:** Giữ nguyên data layer `getCreditsOverview`/`monthUsageByTask` (ADR-224) và API — thuần trình bày `credits.astro`:

- **Ngôn ngữ bảng business**: card trắng bề mặt trung tính (`bg-card`, không tint), micro-label uppercase 11px cho mọi section header, số `tabular-nums`, hàng bảng dày divider hairline + `hover:bg-muted/30`, màu chỉ dành cho data (bar fill, badge trạng thái) và cảnh báo amber.
- **Số dư**: "N credit còn lại" (46–56px tabular) + bar phần CÒN so với mức miễn phí 20 (fill = % còn, cap 100% khi nạp vượt — giữ ngữ nghĩa trung thực của ADR-227, KHÔNG đổi sang "đã dùng" vì balance ≠ consumption theo lịch sử), caption "Còn X/20 · Y%", note "Đã nạp thêm N credit ngoài mức miễn phí" khi vượt 20, badge amber "Sắp hết" khi ≤3. BỎ ring gauge. Ba chỉ số phụ (đã dùng tháng này / giao dịch / đơn chờ thanh toán) thành metric strip hairline trong cùng card.
- **"Cách tính credit"**: card phụ cột phải (5/12) gọn — 3 dòng check icon, bỏ icon badge trang trí.
- **Usage**: bảng bar ngang theo tính năng (label | bar tỷ lệ max | lượt | % tổng), header strip có chip tháng + tổng lượt; footer disclaimer giữ nguyên nghĩa vụ "tổng hợp, không phải debit log" (ADR-243).
- **Lịch sử giao dịch**: bảng LUÔN hiển thị, cột phẳng Mã đơn (mono) / Gói · +N credit / Số tiền (phải, tabular semibold) / Trạng thái badge ngữ nghĩa / Thời gian; đơn pending giữ link "Tiếp tục" → /upgrade?code=; footer "Hiển thị n/20 giao dịch gần nhất" (số động thay label tĩnh). Mobile mỗi đơn xếp 3 dòng bằng `sm:contents` — không duplicate DOM.

**Hệ quả:** ADR-227 giữ nghĩa vụ quota "X% còn" nhưng bỏ ring gauge; ADR-236 (hai balance card lớn) và phần disclosure của ADR-243 bị supersede về trình bày. Verify playwright 4 trạng thái (thường / low ≤3 amber / pending+paid+cancelled badge / empty + vượt 20): không overflow ngang (docScrollWidth == clientWidth), cột align header. US-55/FDD 8.5 cập nhật cùng commit. Không đụng DB/migration/API.

## ADR-297 — 2026-11-21 — accepted — SePay prod nhận song song giao dịch thật + giả lập Test mode: allowlist SEPAY_WEBHOOK_ACCOUNTS (BIDV thật + STK sandbox) + webhook testmode thứ hai cùng key, chip "Giả lập (test)" ở sổ admin

**Bối cảnh:** Sau ADR-288 prod chỉ đối soát đúng STK thật (fallback `SEPAY_BANK_ACCOUNT` = BIDV 8886612856). Owner muốn trên viecnhanhai.com test được trọn luồng mua bằng SePay Test mode (giả lập, không tiền thật) song song với chuyển khoản thật. SePay giao payload giả lập CHỈ cho webhook cấu hình trong Test-mode workspace (webhook Live không bao giờ nhận payload testmode) và payload không có flag phân biệt test/live — nên đường test bị chặn 2 lớp: không webhook testmode nào trỏ prod với key live `vnh_live_...`, và STK sandbox (VPBank 0000000001 — xác nhận từ sổ sepay_transactions staging D1) ≠ STK thật nên bị F21 lọc ngay.

**Quyết định:**
- Var mới `SEPAY_WEBHOOK_ACCOUNTS` (wrangler `env.production.vars` = `8886612856,0000000001`): danh sách STK nhận đối soát, phân tách phẩy/khoảng trắng. Helper `expectedReceivingAccounts()` (`src/lib/billing/orders.ts`) ưu tiên ACCOUNTS → fallback chuỗi cũ ADR-234 (`SEPAY_WEBHOOK_ACCOUNT`) → `SEPAY_BANK_ACCOUNT` → `[]` (fail-closed F21 giữ nguyên). Webhook `POST /api/webhooks/sepay` đổi từ so-sánh 1 STK sang `includes()` trong allowlist — mọi điều kiện còn lại (Apikey timing-safe, đúng mã đơn pending TTL 5p, tiền `===`, PK txn_id dedup) không đổi.
- SePay Test-mode workspace (owner tự cấu hình — agent không đăng nhập console hộ): webhook thứ hai trỏ `https://viecnhanhai.com/api/webhooks/sepay`, chỉ tài khoản sandbox, loại "Tiền vào", JSON, auth API Key = CÙNG key `vnh_live_...` của webhook Live → không đổi secret prod. Webhook Live giữ nguyên.
- `/admin/payments`: giao dịch có STK ∈ allowlist nhưng ≠ `SEPAY_BANK_ACCOUNT` hiện chip amber "Giả lập (test)" (cả mobile lẫn desktop) — sổ không lẫn doanh thu thật với credit sinh ra từ giả lập; tên chủ TK chỉ hiện cho STK thật.

**Hệ quả:** Giao dịch giả lập (đúng mã + đúng tiền + đơn còn hạn) tự markPaid + cộng credit THẬT không tiền thật — chỉ owner (Admin/Developer trên SePay company) bấm được nút mô phỏng. Người ngoài KHÔNG thể fake thanh toán: webhook từ SePay của họ phải mang `Apikey` 48-hex của prod (timing-safe, fail-closed 401) và SePay không có endpoint công khai bắn webhook hộ tài khoản khác (đối chiếu developer.sepay.vn — Test mode chỉ giao cho webhook trong cùng company). Rủi ro cũ không đổi: ai truy cập được dashboard SePay company đọc/sửa được cả webhook Live (ngưỡng tin đã chấp nhận ở ADR-234). Gỡ đường test sau này = xóa STK sandbox khỏi var hoặc xóa webhook testmode — không phải đổi key. Staging/local không đặt ACCOUNTS nên giữ đúng hành vi cũ.

## ADR-298 — 2026-11-21 — accepted — Trang 404 mới: MỘT trang standalone editorial cho mọi user (KHÔNG sidebar/app shell — owner bác biến thể in-app) + scene minh hoạ "Trang này đã nghỉ việc" dựng HTML/CSS thuần

**Bối cảnh:** mọi URL không khớp từng rơi vào 404 mặc định của Astro (khung xám). Owner yêu cầu redesign "màu mè, nhiều visual/graphic". Bản đầu làm hai nhánh (có session → render trong Base shell giữ sidebar; không session → standalone) — owner xem rendered rồi BÁC nhánh sidebar: "Đã trang 404 thì cho nó xuất hiện cái sidebar làm cái gì nữa" — chốt MỘT trang standalone tự do cho mọi trường hợp. (Số 298 vì ADR-297 bị session song song — SePay Test mode — chiếm giữa chừng.)

**Quyết định:**

- `src/pages/404.astro` standalone editorial duy nhất, đúng ngôn ngữ landing ADR-177 (kem #F4F1EC, serif BVP ADR-179, accent tím #4318E0), header/footer riêng, `noindex`; KHÔNG dùng Base/sidebar với bất kỳ ai. HTTP status 404 do SSR route đảm nhiệm. Chỉ CTA/đường tắt thích ứng session: có user → nút header "Bảng điều khiển", secondary "Về bảng điều khiển", đường tắt Dashboard/Việc làm/Ví/Trang chủ; không user → "Đăng nhập" + đường tắt public.
- Concept on-brand: **"Trang này đã nghỉ việc."** — scene minh hoạ `src/components/NotFoundScene.astro` dựng THUẦN HTML/CSS/SVG (nguyên tắc ADR-183, không ảnh AI): tờ CV đóng dấu tím "ĐÃ NGHỈ VIỆC", giấy bay theo đường dashed animate, sticky note, 2 job card fit-score (87 emerald / 92 sky), blob màu tím/sky, crop marks + corner label + vert-rule editorial.
- Scene co giãn bằng container query `cqw` (pattern landing) — KHÔNG px cứng trong bố cục %; `aspect-ratio: 5/4` đặt trong scoped CSS (utility Tailwind arbitrary aspect không sinh ra cho file mới — verify computed = auto); float animation dùng property `translate` độc lập với `transform: rotate`, tắt theo `prefers-reduced-motion`.
- Chống va chạm bằng verify hình học DOM (bounding box + công thức overlap) trên 4 biến thể (authed/anonymous × desktop/mobile): tem nằm TRÊN CV, không đụng 2 job card/note/plane/label; container query hẹp (<420px) chuyển sticky note lên góc trên-trái + ẩn dấu + (dải đáy chật); `overflow-x-clip` main chống crop marks nhô -18px tràn viewport mobile.

**Hệ quả:** Bất kỳ URL sai nào cũng ra trang 404 thương hiệu duy nhất, nhẹ (không pull sidebar islands). Scene là component dùng chung — tái dùng được nếu cần empty-state kiểu minh hoạ. Không đụng DB/API/middleware. FDD 6.11 note cùng commit.

## ADR-299 — 2026-11-21 — accepted — Credit ledger append-only + hoàn tiền đơn đã paid + alert giao dịch vào chưa đối soát (hiện thực data contract ADR-243)

**Bối cảnh:** audit LLM/credit 21-11 + spec billing lifecycle của owner: user chưa thanh toán/hủy thì KHÔNG được cộng credit (đã đúng sẵn); tiền đã thật sự vào STK mà không auto-pay thì hệ thống KHÔNG được im lặng; đã cộng credit rồi hoàn tiền ngoài ngân hàng thì phải trừ lại được; khiếu nại payer không giải được vì không có sổ cái (ADR-243 ghi data contract từ 14-11 nhưng để "quyết định backend riêng" — đây là quyết định đó).

**Quyết định:**
- Bảng `credit_transactions` (migration 0028) — append-only, `delta <> 0`, `reason` ∈ backfill/grant_signup/topup/topup_manual/usage/usage_refund/refund/admin_adjustment (admin_adjustment để dành), `task` (tính năng AI của usage rows), `reference_type/reference_id` (order), `related_tx_id` (usage_refund → debit gốc — đúng yêu cầu liên kết refund-debit của ADR-243), `balance_after`. Backfill 1 dòng số dư cho user hiện có (delta 0 bỏ qua) để bất biến SUM(delta) = users.match_credits khớp từ đúng thời điểm migration; lịch sử TRƯỚC migration không dựng lại (ADR-243 đã audit là không thể).
- Ghi nguyên tử cùng balance mutation ở mọi đường batch: markPaid → 'topup', manualConfirm → 'topup_manual', refundOrder → 'refund', signup → 'grant_signup' +20 trong chính batch tạo user (cả 2 điểm: OTP email-flow + OAuth identity), correlation guard như statement cộng credit (request thua cuộc không ghi). Consume AI là statement rời sau UPDATE...RETURNING (best-effort, lỗi chỉ console.error) — chấp nhận vì hướng lệch an toàn (sổ thừa credit chứ không thiếu) và phát hiện được bằng truy vấn đối soát SUM(delta).
- Hoàn tiền: `orders.status` thêm `refunded` (rebuild CHECK pattern 0023/0025); `refundOrder` 1 db.batch với nonce meta chống hoàn 2 lần (pattern manualConfirm Run-3 REG1). Chính sách số dư theo khuyến nghị owner đã chốt: KHÔNG âm — mặc định chặn khi user không còn đủ credit; `force=true` là nghiệp vụ ngoại lệ admin chủ động (trừ tối đa phần còn lại, ghi rõ requested/deducted vào meta + ledger). Race hẹp "đơn flipped nhưng stmt trừ thua" (balance đổi giữa lúc đọc và batch): xoá bù dòng ledger vừa ghi trong cùng request + trả deduct_failed cho admin xử lý lại — nonce đảm bảo không bao giờ trừ kép.
- Endpoint `POST /api/admin/orders/:id/refund` (adminApiGuard + assertSameOrigin, lý do bắt buộc 3–280 ký tự, audit action `order_refund`); UI `RefundOrderButton` ở /admin/payments (input lý do + checkbox force) cạnh nút Duyệt tay; CheckoutStatus + /credits + filter /admin/payments nhận trạng thái 'refunded'.
- Webhook SePay (bổ sung cho ADR-297 cùng ngày của session khác): payload có trường `status` mà != 1 → chỉ ghi sổ, KHÔNG đối soát/không cộng credit (SePay chỉ coi completed là thành công). Tiền vào STK thật (SEPAY_BANK_ACCOUNT) mà không auto-pay (mismatch/unmatched — gồm tiền về muộn cho đơn hết hạn TTL, đơn user đã hủy, mã không trích được) → alert admin: email Resend đến `ADMIN_ALERT_EMAIL` (var mới, rỗng = tắt email) + luôn console.warn; STK sandbox test mode không alert (tránh nhiễu); gửi best-effort không bao giờ throw (webhook phải trả 200 sau ghi sổ vì retry SePay bị dedup nuốt).
- Cancel vs Refund tách bạch: cancel (ADR-232) giữ nguyên — user tự hủy đơn pending, chưa có tiền; refund là luồng mới sau khi đã paid + cộng credit.

**Hệ quả:** owner cần set `ADMIN_ALERT_EMAIL` ở staging/production (kèm RESEND_API_KEY + AUTH_EMAIL_FROM) để nhận email — chưa set thì chỉ console.warn; dòng usage ledger không mang request_id liên kết llm_usage (activity log chi tiết để sau nếu /credits cần); consume ledger có thể thiếu dòng nếu crash đúng giữa 2 statement (balance không sai — chỉ lệch sổ, đối soát được); các trang dùng OrderStatus phải xử lý 'refunded' (đã cập nhật payments/checkout/credits).

**Kiểm chứng:** `npx vitest run` 674/674 pass (thêm ~20 test: ledger topup/topup_manual/refund + hoàn 2 lần + insufficient/force/0-balance, consume/refund txId + related_tx_id, signup grant, alert pure functions + best-effort); `npm run build` pass.

## ADR-301 — 2026-11-21 — accepted — 404 tối giản POSTER (supersede phần chrome trang của ADR-298): bỏ hẳn header/footer/sidebar — chỉ số 404 khổng lồ mà chữ số 0 là tờ CV đóng dấu "ĐÃ NGHỈ VIỆC" + một dòng + một nút

**Bối cảnh:** ADR-298 đã bỏ sidebar nhưng vẫn giữ header (logo + CTA) + footer + đường tắt. Owner: "vẫn còn cái header và footer?… chỉ hiển thị đúng cái cơ bản thôi: số 404 to lên + vài visual minh hoạ". (Số 301 vì 299 credit ledger + 300 admin OTP login do session song song chiếm.)

**Quyết định:** `404.astro` chỉ còn MỘT poster căn giữa trên nền kem: NotFoundScene trở thành bố cục `4 [CV] 4` — hai chữ số serif 44cqw (~360px desktop / ~154px mobile), chữ số 0 là tờ CV (29cqw, viền dày 0.55cqw) đóng dấu tím "ĐÃ NGHỈ VIỆC · 404 KHÔNG TỒN TẠI"; giấy bay + trail dashed lách trên góc CV, sticky note vàng góc dưới-trái, job card fit 87 góc dưới-phải, blob tím/sky/amber + plus/sparkle/ring/dots; float `translate` độc lập rotate. Dưới poster đúng MỘT dòng headline "Trang này đã nghỉ việc." + một dòng phụ + đúng MỘT nút (authed → "Về bảng điều khiển" /dashboard, anonymous → "Về trang chủ" /) + link chữ "Xem việc đang tuyển". Toàn bộ kích thước cqw trong container `nf-stage` — không cần breakpoint nào.

**Hệ quả:** Trang 404 là poster thương hiệu tự do, không chrome; mọi ngữ cảnh (đăng nhập/không, trong app/link ngoài) thấy như nhau. Verify DOM 4 biến thể: không header/footer node, số render đúng cqw, stamp nằm trên CV, không va chạm note/card/CV, không overflow. ADR-298 giữ lại vai trò lịch sử (concept + scene gốc); trình bày trang do ADR-301 supersede.

## ADR-300 — 2026-11-21 — accepted — Đăng nhập quản trị bằng email OTP (bỏ hẳn mật khẩu) — supersede phần credentials của ADR-046

**Bối cảnh:** Password admin prod là chuỗi random 24 ký tự bắt đầu bằng `-` — owner không nhớ nổi, 21-11 vừa gây 5 lần sai → rate limit 15 phút. Owner chốt: thay bằng OTP gửi email `khoatran.payment@gmail.com`, XÓA HẲN mật khẩu (không giữ break-glass), và yêu cầu tài khoản user thường (kể cả email trùng) không bao giờ truy cập được chức năng admin.

**Quyết định:** `/admin/login` chuyển sang form 2 bước thuần HTML (không island): nhập email → `POST /api/admin/login/otp/request` luôn redirect sang bước nhập mã kể cả email không khớp (anti-enumeration) → `POST /api/admin/login/otp/verify` đúng mã thì set cookie `cvm_admin` như cũ (HMAC tách miền ADR-204, TTL 8h) + audit `admin_login` meta `{method:'otp'}`. Secret duy nhất `ADMIN_EMAIL` (allowlist 1 địa chỉ; bỏ trống = console tắt); xóa `ADMIN_USERNAME`/`ADMIN_PASSWORD_HASH` + `verifyAdminCredentials` + `password.ts` (đã hết chỗ dùng — ADR-293 đã bỏ mật khẩu user). Mã 6 số TTL 10 phút, bảng mới `admin_otp_tokens` (migration 0029) KHÔNG FK users — flow admin hoàn toàn tách user flow (`email-flow.ts`): không đọc/ghi users. Hash keyed `HMAC(AUTH_SECRET, 'admin-otp.v1:<email>:<code>')` (quy ước ADR-204/F26). Rate limit: request 5/15'/IP + cap gửi 5 email/15'/ADMIN_EMAIL (chống bomb); verify 5/15'/IP + fail-lock 5 lần sai/15'/email. Cron purge dọn `admin_otp_tokens` (cleanup.ts). Email riêng "Mã đăng nhập quản trị" với cảnh báo nặng hơn email user; local dev thiếu Resend → mã in console (MODE development).

**Hệ quả:** Cổng `/admin` vẫn CHỈ mở qua cookie `cvm_admin` (giữ nguyên ADR-047) — session user không bao giờ qua được (có regression test: user có email trùng ADMIN_EMAIL + session hợp lệ vẫn bị hasAdminAccess từ chối). Thỏa hiệp chấp nhận của owner: Resend/Gmail là đường depended duy nhất vào console — không thêm điểm lỗi mới vì user login đã OTP-only từ ADR-293; nếu email không deliver thì không vào được console (không có break-glass) — owner cân nhắc bật 2FA Gmail. Ai nắm inbox ADMIN_EMAIL = nắm console (như mọi hệ thống email-OTP). `adminActor` audit đổi từ ADMIN_USERNAME sang ADMIN_EMAIL.

## ADR-302 — 2026-11-21 — accepted — 404 đổi chữ: bỏ chơi chữ "Trang này đã nghỉ việc" → "Không tìm thấy trang này" + tem CV "KHÔNG TÌM THẤY" (owner không hiểu chữ chơi)

**Bối cảnh:** ADR-298/301 dùng headline chơi chữ "Trang này đã nghỉ việc" (phù hợp sản phẩm việc làm). Owner phản hồi: "Nghỉ việc là sao?" — chơi chữ gây khó hiểu thay vì vui.

**Quyết định:** Copy 404 phải trực tiếp: h1 "Không tìm thấy <em>trang này.</em>" (giữ nhấn tím italic), dòng phụ giữ nguyên; tem trên tờ CV (chữ số 0) đổi "ĐÃ NGHỈ VIỆC" → "KHÔNG TÌM THẤY" (small "404 · Không tồn tại" giữ) cho nhất quán thông điệp. Bố cục poster ADR-301 không đổi.

**Hệ quả:** Nguyên tắc copy rút ra: KHÔNG dùng chơi chữ/ẩn dụ phải giải thích trên trang lỗi — người dùng cần biết chuyện gì xảy ra trong 1 giây. Verify DOM: h1 + tem render đúng, tem không đụng chữ số, không overflow.

## ADR-303 — 2026-11-21 — accepted — 404 bỏ nốt link phụ "Xem việc đang tuyển" — chỉ đúng MỘT nút đường về

**Bối cảnh:** ADR-301 để 1 nút + 1 link chữ; owner chọn link "/jobs" trên trang rồi bảo "xóa" — poster càng tối giản càng đúng ý "chỉ cái cơ bản".

**Quyết định:** Gỡ link phụ, CTA row chỉ còn MỘT nút (authed → "Về bảng điều khiển", anon → "Về trang chủ"). Người dùng vẫn tới được /jobs qua nút đó → dashboard/trang chủ có entry việc làm.

**Hệ quả:** Câu chữ "một dòng + một nút" của ADR-301 giờ đúng nghĩa đen. Không đụng gì khác.

## ADR-304 — 2026-11-21 — accepted — Admin OTP chặn email lạ NGAY bước 1 (bỏ anti-enumeration của ADR-300)

**Bối cảnh:** Owner thử nhập email khác `khoatran.payment@gmail.com` tại /admin/login và thấy trang claim "Mã 6 số đã được gửi tới a***@gmail.com" (anti-enumeration của ADR-300: mọi email hợp lệ được redirect như nhau để không lộ email admin). Owner hiểu nhầm là "vẫn cho vào" và ra lệnh rõ: email lạ phải bị chặn ngay từ bước nhập email; chỉ email admin mới được thấy màn nhập mã.

**Quyết định:** `POST /api/admin/login/otp/request` với email không khớp `ADMIN_EMAIL` → redirect về bước 1 kèm `error=not_admin` ("Email này không phải email quản trị — chỉ email quản trị mới nhận được mã."), KHÔNG sang bước nhập mã. Tầng lib (`admin-otp.ts`) giữ nguyên trả `wrong_email` im lặng (không gửi, không ghi DB) — chỉ route đổi mapping.

**Hệ quả:** Nhánh anti-enumeration của ADR-300 bị thay thế. Email quản trị giờ có thể bị dò ra qua thông báo lỗi — tradeoff owner chấp nhận: biết email không cho quyền gì (mã chỉ về inbox ADMIN_EMAIL, verify email lạ vẫn fail-closed, rate-limit giữ nguyên). Người dùng thật gõ nhầm email sai thấy lỗi ngay thay vì chờ mã không bao giờ đến (UX tốt hơn cho case 1 người vận hành). Bảo mật không giảm về mặt khả năng đăng nhập: attacker vẫn cần mã trong inbox admin.

## ADR-305 — 2026-11-21 — accepted — Phiên quản trị 30 ngày + gia hạn trượt: giảm tần suất nhập OTP về ~1 lần/tháng

**Bối cảnh:** ADR-300 giữ TTL phiên 8h như thời password — owner login mỗi ngày là mỗi ngày một mã OTP/email Resend ("giới hạn trong 1 tháng" quota), trong khi console chỉ có 1 người vận hành.

**Quyết định:** `ADMIN_SESSION_TTL_MS` 8h → 30 ngày; middleware `/admin*` mint lại cookie mỗi lần truy cập thành công (gia hạn trượt — stateless, mint token HMAC mới, không DB; tùy chọn cookie gom về `adminCookieOptions()` dùng chung login route + middleware). Owner chỉ nhập OTP khi: lần đầu, sau 30 ngày KHÔNG vào /admin, hoặc chủ động logout (cookie persistent, sống qua restart trình duyệt).

**Hệ quả:** Tần suất email OTP rơi từ ~30/tháng xuống ~1/tháng trở xuống khi dùng đều. Tradeoff: cookie bị đánh cắp sống tới 30 ngày (trước là 8h) — chấp nhận cho console 1 người: cookie HttpOnly/Secure/SameSite=Lax, đường vô hiệu hóa khẩn cấp = bump version trong `ADMIN_SESSION_DOMAIN` (đăng xuất toàn bộ ngay lập tức), logout chủ động vẫn xóa cookie. OTP 10 phút + rate-limit giữ nguyên.

## ADR-306 — 2026-11-21 — accepted — Passkey (WebAuthn) cho console /admin: đăng nhập không cần email + trang quản lý Bảo mật

**Bối cảnh:** Owner muốn giảm nốt tần suất OTP email (ADR-305 đã hạ còn ~1/tháng): thêm passkey = đăng nhập console bằng vân tay/PIN thiết bị, 0 email. Yêu cầu kèm trang trong dashboard để thêm/xóa passkey.

**Quyết định:** Bảng riêng `admin_passkeys` (migration 0030, mirror `passkey_credentials` bỏ FK users) + challenge tái dùng `passkey_challenges` với purpose mới `'admin-register'`/`'admin-auth'` (user_id NULL) — passkey USER không bao giờ xác thực được admin và ngược ra (cách ly ADR-047/300). Routes: `POST /api/admin/passkey/register/{options,verify}` (YÊU CẦU cookie cvm_admin + same-origin + rate-limit 5/15'/IP; `generateRegistrationOptions` userID cố định `admin`, userName = ADMIN_EMAIL, residentKey required, `requireUserVerification: false` như ADR-059); `POST /api/admin/login/passkey/{options,verify}` PUBLIC (rate-limit 10/15'/IP, chưa có passkey → 404 no_passkey) — verify dùng `verifyAuthenticationResponse` + counter touch → mint cookie cvm_admin 30 ngày (ADR-305) + audit `admin_login` meta method=passkey; `DELETE /api/admin/passkey/[id]` (session admin, cho xóa passkey cuối — còn OTP fallback). Migration 0030 đồng thời mở rộng CHECK `admin_audit_logs` thêm action `admin_passkey_enroll`/`admin_passkey_remove` (rebuild pattern 0023/0025). UI: nút "Đăng nhập bằng passkey" (island `AdminPasskeyLogin`) trên /admin/login CHỈ render khi console đã có ≥1 passkey (SSR check); trang mới `/admin/security` (AdminLayout, nav "Vận hành" → Bảo mật, icon shield) với island `AdminPasskeyManager` (thêm có đặt tên, xóa có AlertDialog). `@simplewebauthn/browser` đã có sẵn trong vite optimizeDeps.

**Hệ quả:** Đường vào console: passkey (chính, 0 email) ↔ OTP email (fallback ADR-300, chặn bước 1 theo ADR-304). Tradeoff: enrollment chỉ cần session 30 ngày — kẻ cắp cookie có thể thêm passkey của chúng nó (khác user flow có step-up ADR-211 vì không có passkey thứ hai để step-up khi console chưa có cái nào) — mitigation: bump `ADMIN_SESSION_DOMAIN` hủy toàn bộ phiên + audit mọi enroll/remove hiện trong sổ /admin/audit; owner chấp nhận cho console 1 người. rpID suy từ URL như user flow: passkey đăng ký trên staging.viecnhanhai.com KHÔNG dùng được trên viecnhanhai.com (rpID khác) — mỗi môi trường cần đăng ký passkey riêng.

## ADR-307 — 2026-11-21 — accepted — Matching chấm cả batch 10 job MỘT lượt song song (CHUNK 4→10): nút "Tìm việc mới" từ ~75-105s xuống ≈ call chậm nhất

**Bối cảnh:** Owner hỏi sao bấm "Tìm việc mới" chờ lâu. Đo thật `llm_usage` prod 21-11 (task=match): mỗi call LLM qua gateway bulk-custom mất 22.9s avg / 37s max (prompt JD 6000 ký tự + maxTokens 3072 cho model reasoning). `matchProfileToJobs` chạy chunk 4 call song song × 3 lượt nối tiếp (4+4+2 cho cap 10 job/run) → tổng thời gian = 3 × call chậm nhất mỗi lượt ≈ 75-105s dù D1 steps chỉ ~1s. Chunk 4 là di sản thời 25 job/run trên free tier (Gemini/Groq/Mistral/Cerebras): dồn 25 call đồng loạt sợ 429 + cần xong trong ~100s trước response deadline của Cloudflare. Cả 2 lý do đều không còn: cap đã hạ 10 job/run (trần 50 subrequest free plan), provider chính giờ là gateway tự host (ADR-010) có cooldown rotate khi lỗi.

**Quyết định:** `CHUNK = 4` → `10` trong `matchProfileToJobs` (match-jobs.ts) — toàn bộ job của một run (web `/api/match` và MCP `run_match` dùng chung hàm này) chấm MỘT lượt song song. Chất lượng KHÔNG đổi: vẫn tối đa 10 cuộc gọi LLM riêng, mỗi job 1 prompt riêng đọc JD riêng, không gộp. Comment trong code ghi rõ: nếu ngày nào nâng `MAX_JOBS_PER_RUN` > 10 thì phải chunk lại để không dồn subrequest/429.

**Hệ quả:** Thời gian run ≈ call chậm nhất (~25-40s quan sát được) thay vì 3 lượt nối tiếp; 10 subrequest << trần 50. Rủi ro 10 call đồng loạt dồn gateway: nếu 429/5xx thì cooldown 60s (ADR-007) đẩy call kế sang hướng khác — tệ nhất 1 lượt bị rotate làm chậm thêm nhưng vẫn không tệ hơn 3 lượt nối tiếp cũ. Kèm theo trong ngày: secret `BULK_LLM_MODEL` `auto/chat` → `codex` mọi env (prod session trước đã sửa, còn sót .dev.vars + staging main; đo gateway cho codex nhanh ~3× alias cũ trên call thử). MCP worker bundle cùng module — deploy lại cả 2 worker khi match-jobs.ts đổi.

## ADR-308 — 2026-11-21 — accepted — Ghi lại quá trình sinh AI (bảng llm_jobs + tim đập): tải lại trang giữa chừng không mất kết quả, không mất credit

**Bối cảnh:** Owner báo lỗi ở /dashboard/board/[id]: tải lại trang trong lúc AI đang viết chiến lược phỏng vấn → màn quay về "Bắt đầu chuẩn bị…" như chưa từng tạo, credit vẫn bị trừ; bấm tạo lại là trừ tiếp credit lần 2. Nguyên nhân: (1) trạng thái "đang tạo" chỉ nằm trong React state của island — mất ngay khi reload; (2) `POST /api/applications/:id/coach` trừ credit trước LLM (ADR-285) nhưng chỉ hoàn trong `catch (LlmError)` — client rời đi giữa chừng thì không ai biết có một lần sinh dang dở, và exception khác LlmError (vd. D1 lỗi lúc lưu) cũng rơi khỏi nhánh hoàn. Thực nghiệm workerd + tài liệu Cloudflare: tác vụ gắn request "may be canceled" khi client ngắt kết nối; `ctx.waitUntil()` chỉ kéo dài tối đa **30s** sau khi response trả về hoặc client ngắt — nên KHÔNG thể đổi sang kiểu "trả 202 ngay rồi chạy ngầm" (call LLM 25–70s > 30s), mà phải giữ request dài như cũ và lưu lại tiến trình.

**Quyết định:** Bảng `llm_jobs` (migration 0031; task `coach` đi đầu — schema/task là cột nên plan/tailor/roadmap/rescore chuyển sau theo cùng cơ chế): mỗi lần sinh mới = 1 dòng `running` mang `heartbeat_at` (server tự cập nhật mỗi 5s trong lúc chờ LLM), `credit_tx_id` (debit gắn job), `refunded_at`, `error`, `result_id`. Luồng `POST /coach`: cache còn mới → trả như cũ (free); đã có job `running` còn tim đập → trả `202 {pending}` — KHÔNG trừ credit, KHÔNG gọi LLM (chặn đôi khi 2 tab/reload bấm lại); job `running` mà tim ngưng >20s = chết → chốt `failed/abandoned` + hoàn credit rồi mới nhận job mới. Trừ credit + gắn debit vào job + ghi sổ cái trong MỘT `db.batch` tương quan (`UPDATE…WHERE EXISTS(SELECT FROM llm_jobs…)`) — đóng khe hở crash giữa "đã trừ" và "đã ghi" của ADR-299 với đường này. Lưu playbook + chuyển `done` cùng một batch, kết quả chỉ lưu khi job vẫn `running` — không tồn tại đường "được cả kết quả lẫn hoàn credit". Mọi thất bại (LLM hỏng, exception khác, job chết, user xoá vị trí đang sinh) chốt qua MỘT batch chốt-fail: chuyển `failed` + hoàn credit + dòng sổ cái `usage_refund` liên kết debit + đóng `refunded_at` → hoàn đúng MỘT lần kể cả gọi lặp. Route truyền promise job vào `locals.runtime.ctx.waitUntil` — invocation sống thêm sau khi client rời (tới 30s nền tảng): kịp xong thì có kết quả, không kịp thì job chết → hoàn. Client: `GET /api/applications/:id` trả thêm `coachJob` (job đang chạy) → mở lại trang thấy đang sinh thì hiện tiếp màn "Đang tạo…" rồi hỏi `GET /api/applications/:id/coach` (status) mỗi 2.5s tới khi xong/lỗi; POST gãy giữa chừng (mạng) cũng hỏi status trước khi báo lỗi. Job chết quan sát được → client gọi `POST /coach {release:true}` chốt + hoàn NGAY (không đợi bấm Thử lại) rồi báo "bị gián đoạn — credit đã hoàn lại". Cron ingest (6h) quét llm_jobs chết hoàn hộ dân không quay lại; `deleteApplication` chốt + hoàn job đang chạy trước khi xoá (chống mất credit khi xoá vị trí giữa chừng). Giữ nguyên hợp đồng 201 và request dài của luồng bình thường — chỉ thêm bản ghi + đường resume.

**Hệ quả:** Bất biến: một lần sinh hoặc cho kết quả (đã charge) hoặc được hoàn credit — không có trạng thái thứ ba sống quá một chu kỳ cron. Reload giữa chừng: xong trong 30s grace → mở lại thấy playbook (charge 1); không kịp → ~20-55s sau hiện "bị gián đoạn", credit hoàn, Thử lại ròng 0. `alive` tính bằng đồng hồ D1 (`heartbeat_at > datetime('now','-20 seconds')`) — 4 nhịp tim lỡ mới coi là chết, sai lệch đồng hồ JS không ảnh hưởng. GET thuần đọc (không read-repair — mọi ghi vẫn ở POST same-origin theo ADR-037). Chi phí: 1 D1 write/5s cho mỗi job đang chạy (job bị giới hạn bởi credit). Hạn chế công khai: ai reload rồi KHÔNG mở lại trang chờ tối đa 6h (chu kỳ cron) mới thấy credit hoàn — mở lại là hoàn ngay; 4 route sinh khác vẫn mô hình cũ (cùng bệnh khi client rời giữa chừng) — chuyển dần, không gộp lần này để giữ blast-radius nhỏ. MCP worker không đụng (không có tool coach). Deploy: migration 0031 trước, code sau.

**Kiểm chứng:** `npx vitest run` 707/707 pass (thêm 14 test: llm-jobs 9 — claim chặn đôi, consume batch tương quan, release hoàn đúng 1 lần khi gọi lặp, job chết reclaim, completeJob guard, heartbeat, scope abandon, latest-wins; runCoachJob 5 — thành công+seed, hadSteps, LlmError hoàn, exception ngoài LLM hoàn, superseded); `npm run build` + `tsc --noEmit` sạch với các file đổi. Thực nghiệm workerd (wrangler dev): client ngắt giữa chừng handler vẫn chạy tới cùng, `waitUntil` hoàn thành sau response (giới hạn 30s theo docs Cloudflare). Smoke thật trên `astro dev` (local D1 + LLM thật): (A) sinh mới force → giữa chừng GET brief trả coachJob running/alive, POST lần 2 → 202 pending, credit trừ đúng 1, xong → 201 + brief có playbook mới; (B) job chết → GET /coach alive:false → POST release:true → failed/abandoned + hoàn liên kết debit → POST Thử lại ăn cache free; (C) UI headless Chrome trên application test riêng: mở trang khi job chạy → TỰ hiện "Đang tạo…" (không bấm gì) + dòng trấn an → tim chết → panel "bị gián đoạn" + Thử lại → bấm → sinh thật ~60s → playbook hiện đủ; dọn smoke xong SUM(ledger) = match_credits.

## ADR-309 — 2026-11-21 — accepted — Dialog xác nhận trước khi "Tạo lại lộ trình ứng tuyển" (mở rộng confirmation family ADR-280 sang plan regen)

**Bối cảnh:** Audit UX credit-đột-ngột: nút "Tạo lại lộ trình" (ApplyBriefPage, hiện khi `canRegen` = có steps + chưa tick bước nào + chưa có outcome) bấm là gọi thẳng `POST /api/applications/:id/plan` → trừ 1 credit im lặng (ADR-285) + xoá toàn bộ vòng hiện tại (kể cả vòng user tự thêm). User không biết tốn credit cho tới khi bị trừ — sai nguyên tắc bộc lộ chi phí mà ADR-280 đã dựng cho nút "Tìm việc mới" (dialog chi phí/thời gian/hoàn lượt). Owner duyệt fix với chỉ dẫn "UIUX cực kỳ quan trọng".

**Quyết định:** Thêm `RegenPlanConfirmDialog` (React island, components/board/) theo đúng confirmation family ADR-280/292: native `<dialog>` + m-auto (gotcha ADR-281 preflight), hero gradient + blob + SVG minh họa (thẻ việc → AI sparkle → dải các vòng + mũi tên vòng lặp) tái dùng keyframes match-float/match-dash/match-pulse, focus hero thay nút đầu (ADR-289). 3 hàng thông tin: (1) lộ trình mới THAY bản hiện tại — nêu rõ xoá cả vòng user tự thêm; (2) "Dùng 1 credit · còn N credit" kéo từ GET /api/credits/overview lúc mở dialog (null = đang tải, vẫn cho xác nhận) + hoàn nếu AI lỗi; (3) ước lượng 15–40 giây. Nút regen đổi onClick sang mở dialog; xác nhận mới gọi generatePlan(true). Copy nhấn mạnh "chưa tick bước nào nên không mất tiến trình" (đúng vì canRegen đã chặn).

**Hệ quả:** Nút "Tạo chiến lược phỏng vấn" (coach) và "Chấm lại" vẫn CHƯA có dialog — coach đang được session khác làm dở (ADR-308 llm_jobs), tránh đụng file; ghi nợ thêm dialog cho coach/tailor/rescore sau khi ADR-308 chốt. Phần wiring ApplyBriefPage bị session ADR-308 cuộm vào commit 400067e (git add khi code này đang nằm working tree — verify chung 707/707 + build + smoke của session đó); component + docs ADR-309 commit riêng ngay sau.


## ADR-310 — 2026-11-21 — accepted — Board là kanban ngang ở MỌI viewport — mobile vuốt ngang thay vì xếp cột dọc (supersede phần mobile của ADR-254)

**Bối cảnh:** Owner xem /dashboard/board trên mobile: "tôi muốn nó phải ở dạng kanban thay vì các cột nó xuôi xuống dòng" — các cột (Quan tâm → Đã đóng) đang xếp dọc thành danh sách dài phải cuộn trang (ADR-254 chốt mobile xếp dọc; UX-04 audit run-4 thêm dòng hướng dẫn). Hạ tầng vốn đã sẵn cho rail ngang: FDD 3.6/ADR-132 tuyên bố "MỌI viewport dùng chung kanban ngang 280px", touch DnD ADR-133 auto-scroll `rail.scrollLeft` theo trục NGANG, ghost "Thêm cột" đã w-280 mọi viewport, shell `main#main-content:has(> .board-page)` cap max-height 100dvh mọi breakpoint — chỉ lớp class mobile (flex-col + overflow-x-hidden + cột w-full/self-stretch/max-h-none) là ép dọc.

**Quyết định:** Bỏ lớp ép dọc trong ApplicationBoard: rail luôn `flex-row + overflow-x-auto + touch-pan-x/y`, wrapper zoom luôn row, cột luôn `w-[280px] shrink-0 self-start max-h-full` (thẻ cuộn ngầm trong cột kiểu Trello, đúng ADR-092). Mobile 390px hở peek ~110px của cột kế làm tín hiệu vuốt; hint mobile-only đổi thành "Vuốt ngang để đổi cột — chạm thẻ để mở chi tiết, chuyển cột, thêm lịch." KHÔNG thêm scroll-snap — tránh đánh nhau với auto-scroll ngang của touch DnD khi kéo thẻ gần mép và với pinch-zoom. Pinch zoom (ADR-133) + kéo-thả long-press giữ nguyên.

**Hệ quả:** Mobile dùng đúng MỘT cơ chế board như desktop (hết 2 bố cục song song); touch DnD auto-scroll ngang giờ phát huy thật. Màn hẹp 320px peek mỏng (~28px) nhưng hint nói rõ cơ chế. Mệnh đề "Board xếp các cột theo chiều dọc trên mobile" của ADR-254 bị thay thế; UX-04 (audit run-4) hết cần dòng hướng dẫn riêng — nay hint nói về vuốt. Verify: mobile 390px rail scrollWidth 2032 / clientWidth 374, cột 280×659 cuộn ngầm trong khung, desktop 1440px không đổi.


## ADR-311 — 2026-11-21 — accepted — Redesign /upgrade theo pricing ChatGPT và đẹp hơn: CTA trên giá (action-first), giá số to + "đã gồm VAT", per-feature icon, badge % tiết kiệm thật, chip số dư

**Bối cảnh:** Owner gửi tham chiếu modal pricing ChatGPT (card "Plus / RECOMMENDED") và yêu cầu /upgrade "đẹp hơn" trang đó. Thiết kế cũ (ADR-256/258) đặt GIÁ trước CTA và checklist MỘT loại check — ChatGPT làm ngược lại ở cả hai (CTA "Start now" nằm TRÊN giá — action-first; danh sách lợi ích dùng icon riêng cho từng mục) và đây là điểm owner thích.

**Quyết định:** Card mới trong PackCards (chỉ /upgrade dùng): tên gói 15 semibold + badge (featured solid tím "TIẾT KIỆM 20%" — số thật tính từ giá packs; base viền "MUA LẺ") → headline 22 → subtitle → CTA h-11 rounded-full NGAY sau mô tả (supersedes "giá trước CTA" ADR-256; featured tím + SparklesIcon + shadow tím) → GIÁ 38 tabular với "đ" nhỏ + dòng "một lần · đã gồm VAT" + "+N credit · đơn giá/credit" (minh bạch hơn ChatGPT — ChatGPT chỉ ghi "(inclusive of VAT)" nhỏ) → hairline → danh sách lợi ích PER-FEATURE ICON màu primary (scan/shapes/layers/piggy/infinity — supersedes "một loại check" ADR-258; icon map từ tên chuỗi SSR gửi sang, không bundle icon object). Featured: ring tím + halo shadow thay nền tint. Header trang thêm chip "Số dư: N credit" (SSR session — kiểu "Your current plan" của ChatGPT nhưng là số thật) cạnh h1. 3 cam kết thanh toán (UX-07/ADR-258) chuyển từ island về SSR. Thêm dòng lợi ích "Credit không hết hạn" (đúng schema — match_credits không TTL). Copy giữ nguyên tinh thần ADR-258: không trùng lặp, số liệu tính động từ packs.

**Hệ quả:** 2 mệnh đề ADR-256 (giá trước CTA) và ADR-258 (một loại check) bị thay thế cho /upgrade; /pricing công không đụng (không dùng PackCards). TopupPackCard đổi shape (priceNumber + features gắn icon tên) — chỉ upgrade.astro dùng. Verify: staging env wrangler-dev thật (billing bật qua --var): 2 card render, island hydrate, click "Mua Gói 10 credit" → POST /api/orders → redirect /checkout/:code; screenshot desktop 1440 + mobile 390 đạt; test data dọn sạch sau.


## ADR-312 — 2026-11-21 — accepted — Cảm giác giảm giá cho gói featured /upgrade: giá mua-lẻ gạch ngang + chip −20% đỏ cạnh giá + badge tổng tiền tiết kiệm (điều chỉnh ADR-311)

**Bối cảnh:** Owner nhìn giá 199.000đ của Gói 25: "gói này có nhãn giảm 20% á nên design sao cho cảm giác giảm giá cho user hứng thú" — badge % nằm trên đỉnh card, xa giá, không tạo cảm giác deal.

**Quyết định:** Bộ 3 tín hiệu giảm giá quanh GIÁ (nơi quyết định): (1) NEO GẠCH NGANG "247.500đ" — đúng phép tính mua lẻ tương đương (25 credit × 9.900đ đơn giá Gói 10), KHÔNG bịa "giá gốc" chưa từng tồn tại (title attr giải thích phép so sánh); (2) chip đỏ solid "−20%" (red-600, tròn, tabular) ngay cạnh số giá to — quy ước e-commerce VN; (3) badge đỉnh card đổi từ "TIẾT KIỆM 20%" sang TỔNG TIỀN "TIẾT KIỆM 48.500Đ" (tiền cụ thể đánh mạnh hơn %). Dòng đơn vị gộp thêm "một lần · đã gồm VAT" về dưới. Gói base giữ nguyên (không gạch ngang — không có gì để giảm). Số tính động từ packs (đổi giá tự cập nhật), chỉ featured (savingsPct ≥ 5) nhận treatment.

**Hệ quả:** Trung thực giá: neo là so-sánh-mua-lẻ thật, % làm tròn từ phép chia thật; nếu ngày nào giá gói base đổi, cả strike/−%/tổng tiết kiệm tự đổi. Chip đỏ là màu "sale" duy nhất trên trang — không lạm dụng chỗ khác.


## ADR-313 — 2026-11-21 — accepted — Bỏ "dòng ngữ cảnh số dư" dưới h1 /upgrade — chip "Số dư: N credit" đã nói cùng điều (supersedes phần đó của ADR-258)

**Bối cảnh:** Owner: "đã có số dư rồi còn cái dòng text đó có ý nghĩa gì" — chip số dư (ADR-311) và dòng "Bạn đang có 12 credit AI (mỗi lần chạy AI tốn 1 credit). Xem Credits" (ADR-258) trùng lặp hoàn toàn trên cùng một header.

**Quyết định:** Header /upgrade chỉ còn h1 + chip số dư (link /credits). Bỏ cả dòng lẫn link "Xem Credits" thừa; phần giải thích "mỗi lần chạy AI tốn 1 credit" chuyển vào `title` của chip (tooltip) và đã có sẵn ở dòng đầu checklist gói base. Nhánh không có số liệu giờ không hiển thị gì thêm (login là luôn có số).

**Hệ quả:** Header gọn một hàng; một nguồn duy nhất cho số dư ngay tại trang mua. Supersedes mệnh đề "dòng ngữ cảnh" của ADR-258 (phần còn lại của ADR-258 giữ nguyên).


## ADR-314 — 2026-11-21 — accepted — Copy /upgrade bỏ khẩu ngữ marketing, tông sản phẩm chuyên nghiệp: hai headline song song "Dành cho…" (điều chỉnh ADR-311)

**Bối cảnh:** Owner chê 4 dòng card /upgrade là slop: "Đúng cho đợt săn việc chủ lực / Đủ credit cho quét việc + bộ công cụ chuẩn bị" và "Tiết kiệm hơn cho hành trình dài / Săn nhiều việc cùng lúc…" — yêu cầu "bớt slop, đổi tên cho nghe enterprise hơn".

**Quyết định:** Headline CẤU TRÚC SONG SONG như ChatGPT ("For focused… / For multi…"): pack_10 "Dành cho đợt ứng tuyển tập trung", pack_25 "Dành cho ứng tuyển đa vị trí". Subtitle tả giá trị cụ thể, không chữ marketing: "Đủ cho quét việc, CV riêng và chiến lược phỏng vấn của 1–2 vị trí." / "Theo đuổi nhiều vị trí song song, không cần nạp lại giữa chừng." Quy tắc copy rút ra cho /upgrade (và tham chiếu trang bán hàng khác): tránh "săn việc / chủ lực / hành trình dài / đúng cho…"; dùng danh ngữ tĩnh mô tả trường hợp dùng; hai gói giữ cú pháp đối xứng.

**Hệ quả:** /pricing vẫn còn tagline cũ cùng tông ("hành trình săn việc", "đợt săn việc nghiêm túc", "săn việc dài hạn") — chưa đụng theo phạm vi yêu cầu; khi owner muốn đồng bộ thì áp cùng quy tắc này.


## ADR-315 — 2026-11-21 — accepted — Badge gói featured /upgrade rút còn "TIẾT KIỆM" — bỏ số tiền (điều chỉnh ADR-312)

**Bối cảnh:** Owner sau khi thấy badge "TIẾT KIỆM 48.500Đ": "Bỏ số tiền đi chỉ để tiết kiệm là được."

**Quyết định:** Badge chỉ còn chữ "TIẾT KIỆM" (solid tím). Số liệu giảm giá không mất — đã có đủ quanh giá: neo gạch ngang 247.500đ + chip −20% (ADR-312) + dòng "tiết kiệm 1.940đ mỗi credit" trong checklist.

**Hệ quả:** Badge ngắn gọn hơn, không lặp số thứ ba lần trên cùng card.

## ADR-316 — 2026-11-22 — accepted — Đồng bộ tagline /pricing về quy tắc copy ADR-314 (owner duyệt "fix đi" 22-11)

**Bối cảnh:** ADR-314 dọn slop copy cho /upgrade nhưng để nguyên /pricing theo phạm vi yêu cầu lúc đó; consequence của ADR-314 ghi rõ "khi owner muốn đồng bộ thì áp cùng quy tắc". 22-11 owner duyệt đồng bộ trong đợt dọn nợ.

**Quyết định:** Áp quy tắc ADR-314 (danh ngữ tĩnh, cú pháp đối xứng, tránh "săn việc / hành trình") cho /pricing: tagline gói miễn phí "Đủ mọi tính năng AI, không bản rút gọn" (tả thực tế sản phẩm — free là full product, không bản rút gọn); tagline 2 gói trả phí LẤY NGUYÊN từ /upgrade cho đồng nhất một giọng bán hàng: "Dành cho đợt ứng tuyển tập trung" (Gói 10) / "Dành cho ứng tuyển đa vị trí" (Gói 25). Dọn nốt 2 dòng cùng tông slop còn sót trên trang: og:description bỏ "trọn bộ săn việc" (đổi thành mô tả факт: "CV viết riêng cho từng tin việc, lộ trình học, chuẩn bị phỏng vấn — trả một lần…"), dòng CTA cuối "trải trọn một hành trình săn việc thật" → "20 credit dùng thử mọi tính năng AI" (số thật, specific hơn).

**Hệ quả:** Meta description (served cho SEO) giữ nguyên — không còn từ slop. Tagline 2 gói /pricing ↔ /upgrade một nguồn ngữ nghĩa; đổi tên gói sau này đổi ở packs (labels.ts/packs.ts) như cũ.

## ADR-317 — 2026-11-22 — accepted — Dialog xác nhận tốn 1 credit cho "Tạo CV riêng" trên /jobs/[id] — hoàn tất phạm vi còn nợ của ADR-309

**Bối cảnh:** ADR-309 lập confirmation family (bộc lộ chi phí TRƯỚC khi đốt credit) nhưng chỉ kịp wire "Tạo lại lộ trình"; phần còn nợ ghi trong ADR-309: coach, rescore, tailor. Điều tra 22-11: dialog **coach ĐÃ CÓ** (session ADR-308 thêm sẵn trong ApplyBriefPage — Radix Dialog + disclosure "1 CREDIT / LẦN TẠO" + hoàn khi lỗi); **rescore CHƯA có UI nào gọi** (endpoint POST /api/jobs/:id/rescore tồn tại nhưng không có nút nào trong pages/components) — không có gì để guard; duy nhất **tailor trên /jobs/[id]** vẫn trừ credit im lặng.

**Quyết định:** Thêm dialog xác nhận cho nút "Tạo CV riêng" theo đúng family (native `<dialog>` 0 hydration như match-confirm ADR-280, KHÔNG phải Radix — trang là .astro thuần): hero gradient + SVG thẻ việc → AI → trang CV riêng (match-float/dash/pulse), 3 hàng disclosure (CV mới lưu trong Ví, hồ sơ gốc giữ nguyên / "Dùng 1 credit · còn N" kéo GET /api/credits/overview lúc mở dialog, hoàn khi lỗi / ~30 giây), copy nêu ràng buộc ADR-005 ("chỉ dùng thông tin có trong hồ sơ, không thêm gì mới"). Nút gốc giờ chỉ mở dialog; handler chạy thật giữ nguyên, chỉ tách thành runTailor() gọi từ nút confirm.

**Hệ quả:** Đóng hết nợ ADR-309. Khi nào có UI gọi /api/jobs/:id/rescore thì PHẢI sinh kèm dialog cùng family (ghi là ràng buộc, không chỉ khuyến khích). Fallback: nếu markup dialog thiếu, nút chạy thẳng như cũ (không chặn funnel).

## ADR-318 — 2026-11-22 — accepted — Redesign checkout thành trải nghiệm thanh toán hai vùng, thêm motion có giảm chuyển động

**Bối cảnh:** `/checkout/:code` vẫn trình bày QR, countdown, thông tin chuyển khoản và trạng thái nối tiếp trong một cột hẹp. Chủ project yêu cầu làm mới UI/UX theo hướng hiện đại và thêm visual animation. Đây là bước nhập tiền thật, cần giúp người dùng đọc số tiền, nội dung chuyển khoản và thời hạn nhanh, đồng thời giữ được cảm giác đáng tin trên điện thoại.

**Quyết định:** Giữ palette, type scale và ngôn ngữ sản phẩm hiện hành. Trên desktop, chia vùng QR lớn và bảng thông tin đơn/nhận tiền; mobile xếp dọc, nội dung thao tác flush canvas. Làm rõ nhãn cửa hàng, gói, tổng tiền, thời gian còn lại và hai bước thanh toán; thông tin ngân hàng vẫn có nút copy. Thành công tiếp tục hiển thị xác nhận, credit đã cộng, biên nhận và CTA; mismatch/expired/cancelled/refunded giữ đúng nội dung riêng. Thêm entrance ngắn, đường scan nhẹ trên QR, pulse cho trạng thái chờ và nhấn xác nhận thành công. Chuyển động chỉ dùng opacity/transform, tắt khi `prefers-reduced-motion: reduce`; không thêm thư viện.

**Hệ quả:** Không đổi API, SePay, QR payload, timer 5 phút, polling 4 giây, hủy đơn, hay quy tắc chỉ hiển thị thành công sau khi backend xác nhận `paid`. FDD 9.4 và US-50 mô tả lại UI checkout.

**Kiểm chứng:** `npm run build` thành công; không chạy test suite trong bước này.

## ADR-319 — 2026-11-22 — accepted — Bỏ phần giới thiệu đầu checkout, ưu tiên QR ở đầu nội dung

**Bối cảnh:** Owner xem checkout trên mobile và phản hồi cụm đầu trang gồm nhãn ngân hàng, tiêu đề đơn, lời hướng dẫn, tên cửa hàng và nhãn bảo mật chiếm nhiều chỗ; muốn dọn phần thừa và đưa QR lên cao để dễ quan sát.

**Quyết định:** Gỡ header giới thiệu khỏi `/checkout/:code`. QR VietQR là nội dung đầu tiên trong trang và đứng trước dòng nhãn ngắn "Quét QR để thanh toán". Số tiền, tên gói, thời hạn, mã đơn, tài khoản nhận và trạng thái tiếp tục nằm ở vùng thông tin bên dưới hoặc bên cạnh QR.

**Hệ quả:** Trang hiển thị mã thanh toán sớm hơn trên mobile, không đổi dữ liệu hoặc hành vi thanh toán. FDD 9.4 và US-50 cập nhật.

## ADR-321 — 2026-11-22 — accepted — Giữ nội dung aside trong khung responsive và làm rõ xác nhận hủy đơn

**Bối cảnh:** Owner review trên desktop cho thấy các dòng tài khoản/copy trong aside checkout sát mép panel; nút hủy nhìn như một dòng chữ phụ và confirmation thiếu visual.

**Quyết định:** Dùng grid một cột `minmax(0, 1fr)` làm mặc định và giới hạn aside `min-w-0 w-full`; luôn đặt `CheckoutStatus` trong wrapper có padding, trên mọi trạng thái. Nút hủy là hàng tương tác có nền đỏ nhạt, mô tả tác động và icon. Hộp xác nhận có sơ đồ phiếu chuyển khoản → trạng thái dừng, chuyển động nhẹ tôn trọng `prefers-reduced-motion`, nội dung nói rõ đơn bị đóng, không ghi nợ credit, còn tiền đã chuyển vẫn được đối soát. Hành động hủy có nền destructive rõ; "Giữ đơn" vẫn là lựa chọn an toàn. Dòng countdown nói rõ: "Đơn hết hạn sau 5 phút. Nếu bạn đã chuyển tiền, đội ngũ sẽ kiểm tra giao dịch và xử lý."

**Hệ quả:** Tăng khả năng đọc thông tin ngân hàng/copy trên khung hẹp và giúp người dùng hiểu kết quả của thao tác hủy trước khi xác nhận. API hủy và xử lý giao dịch đã chuyển không đổi. FDD 9.4 và US-50 cập nhật.

## ADR-320 — 2026-11-22 — accepted — PWA installable + service worker offline保守 (manifest + icons + SW không cache HTML/API)

**Bối cảnh:** Owner hỏi PWA (web.dev/explore/progressive-web-apps) như phương án trung gian trong khi kế hoạch mobile Expo còn treo (6 quyết định chờ owner). CV-Match đã là web app HTTPS trên domain riêng, `public/` được Workers ASSETS serve ở root — chi phí để user mobile (đến từ ads) cài app lên màn hình chính gần bằng 0, không qua store, không mất bước funnel "tải app". Rủi ro lớn nhất của PWA trên app SSR có session cookie: service worker cache nhầm HTML/API → trạng thái stale hoặc trang của người này lọt sang người khác.

**Quyết định:** Làm PWA hai lớp. (1) Installable: `public/manifest.webmanifest` ("Việc Nhanh AI", start_url /overview, display standalone, theme/background #f5f7fb = token `--background` theo ADR-223) + PNG icons sinh từ `favicon.svg` bằng sharp có sẵn trong node_modules (192/512 any + 512 maskable mark 62% + apple-touch 180) + component `PwaHead.astro` (link manifest + apple-touch) inject 7 head: Base, Auth, index, pricing, terms, privacy, 404 — admin bỏ qua như MarketingPixels. (2) Offline: `public/sw.js` hand-rolled, KHÔNG dùng @vite-pwa/astro (0 dependency mới, kiểm soát tuyệt đối chính sách cache): chỉ cache GET same-origin static (/_astro/* hash, /fonts/*, /icons/*, favicon/logo/manifest) cache-first; HTML navigation network-first KHÔNG BAO GIỜ `cache.put` (SSR có auth); /api/* pass-through hoàn toàn; navigation lỗi mạng → fallback `/offline.html` precache. Đăng ký SW bằng is:inline IIFE trong PwaHead, guard bỏ localhost. `public/_headers` (wrangler static assets): /sw.js no-cache + Service-Worker-Allowed: /. Đổi manifest/sw về sau PHẢI bump VERSION trong sw.js (cache đặt tên theo VERSION, activate dọn cache cũ).

**Hệ quả:** Chrome/Edge/Android hiện prompt cài đặt; iOS Safari Add to Home Screen thủ công dùng apple-touch-icon. Push notification là phạm vi tương lai (cần push service server + iOS 16.4+ đã install) — nền SW đã sẵn. start_url /overview khi chưa đăng nhập redirect /login như hiện tại. Ghi chú đánh số: ADR-319 của session checkout song song — PWA chủ động lấy 320 tránh đua số lần 4.

## ADR-322 — 2026-11-22 — accepted — Redesign trạng thái đơn checkout hết hạn

**Bối cảnh:** `/checkout/:code` đã hết hạn hiện một alert phẳng với câu “tiền không bị mất”, chưa phân biệt việc tự xác nhận với việc cần đội ngũ kiểm tra; CTA tạo đơn mới cũng đứng một mình. Owner yêu cầu làm lại UI/UX của trạng thái này.

**Quyết định:** Thay alert bằng bố cục trạng thái responsive có minh họa phiếu chuyển khoản và đồng hồ hết hạn; ghi rõ đơn được giữ trong 5 phút. Khi countdown về 0, ẩn QR và chuyển UI sang trạng thái hết hạn ngay, không chờ poll; vẫn poll nền nếu D1 còn pending để nhận kết quả cuối như thanh toán vừa về. Nếu người mua đã chuyển tiền, hướng dẫn gửi mã đơn để đội ngũ kiểm tra trước khi tạo/chuyển lại. Hiển thị hai lựa chọn riêng: tạo đơn mới và liên hệ hỗ trợ, email tự điền mã đơn.

**Hệ quả:** Người dùng thấy nguyên nhân hết hạn, cách xử lý khi đã chuyển tiền và bước tiếp theo rõ ràng; QR không còn hiện sau TTL. Không đổi TTL hay đối soát giao dịch. FDD 9.4 và US-50 cập nhật.

## ADR-323 — 2026-11-22 — accepted — Gộp trạng thái hết hạn checkout thành một container visual (supersedes phần hiển thị của ADR-322)

**Bối cảnh:** Bản full-body theo ADR-322 tách 3 container (stage minh họa gradient, hero card, sidebar "Chi tiết đơn hàng" kèm progress bar 05:00/05:00). Owner phản hồi ngay trên trang đang chạy: gộp hết các container vào trong cái visual, nội dung đơn giản — chỉ cần thông báo hết hạn, mã đơn và hướng giải quyết; tập trung UI/UX responsive từng platform.

**Quyết định:** Trạng thái `expired` của `CheckoutStatus` render MỘT panel duy nhất: nền gradient ấm (amber → orange → rose) + 2 blob mờ góc chính là container (không còn card con). Bên trái sân khấu minh họa SVG (đồng hồ kim dừng đúng 5:00 + vương miện, dấu X hết hạn, pill "HẾT 05:00", phiếu chuyển khoản mini-QR trôi nổi, đồng xu ₫, sparkle — tái dùng keyframes match-dash/match-float/match-pulse/checkout-check qua `motion-safe:`, tôn trọng prefers-reduced-motion). Bên phải nội dung tối giản: pill mono "QUÁ HẠN 05:00" → H1 "Đơn đã hết hạn" → câu dẫn "bạn không mất gì:" + 3 CAM KẾT có icon (Không trừ tiền, không trừ credit · Đã chuyển TRƯỚC khi hết hạn? Tiền vẫn được đối soát đầy đủ · Tạo đơn mới bất cứ lúc nào, quyền lợi giữ nguyên — owner 22-11 chỉnh trực tiếp: copy phải là thông báo + cam kết cho user, bản mô tả kỹ thuật "đơn được giữ 5 phút…" bị coi slop; cùng ngày owner chốt KHÔNG hứa cho tiền chuyển SAU hết hạn cho dễ kiểm soát đơn — cam kết giới hạn thời gian "trước khi hết hạn", QR/STK đã ẩn sau TTL nên trang không còn đường chuyển mới) → hộp mã đơn nét đứt CÓ NÚT COPY (tái dùng state copied/onCopy của panel) → 2 hướng giải quyết: "Tạo đơn mới" (amber-700 solid → /upgrade) và "Kiểm tra giao dịch" (mailto tự điền mã đơn ở subject). Panel KÉO FULL chiều cao body (owner 22-11): chuỗi flex-1 từ wrapper trang → CheckoutPanel root → grid → aside → panel, nội dung `content-center` căn giữa dọc; mobile xếp dọc (minh họa max-w-560 căn giữa trên, nút full-width stack, tap ≥44px), `lg:` hai vùng items-center. Bỏ sidebar chi tiết đơn + progress bar + footnote (trùng cam kết 2). Giữ nguyên hành vi của ADR-322: countdown về 0 chuyển UI expired ngay + poll nền tới khi D1 chốt.

**Hệ quả:** Trang hết hạn chiếm trọn chiều cao vùng nội dung (không còn trang trắng dưới panel), copy hướng cam kết giảm lo lắng. Mã đơn copy ngay tại chỗ (trước chỉ có trong mailto); mất bối cảnh số tiền/gói ở màn hết hạn — chấp nhận theo yêu cầu tối giản, xem lại ở /upgrade khi tạo đơn mới. Kim giờ SVG chỉ 5:00 khớp nhãn HẾT 05:00 (tọa độ theo chiều kim đồng hồ, dễ sai dấu). Container ngoài của CheckoutPanel bỏ max-w-6xl cho expired (thếp trạng thái paid); wrapper trang thêm flex-1 (vô hại với pending/paid vì con không stretch). Verify đa viewport (390/820/1440) bằng playwright + vision pass. FDD 9.4 cập nhật.

## ADR-324 — 2026-11-22 — accepted — Đặt lịch từ vòng phỏng vấn AI coach + link "Mở trong Google Calendar" cho mọi sự kiện (mức nhẹ, không OAuth)

**Bối cảnh:** Owner đề xuất 22-11: từ lộ trình phỏng vấn, user đưa từng vòng vào lịch trong web VÀ Google Calendar cùng lúc. Hai mức được đề xuất: (1) mức nhẹ — prefill dialog có sẵn + URL template chính thức của Google, không OAuth; (2) đồng bộ thật qua calendar_connections/outbox/worker riêng theo audit Calendar v3 FINAL 21-11, đang chờ owner duyệt F.1–F.7. Owner chốt triển mức nhẹ ngay (đẩy nhanh tiến độ, delegate subagent + session làm manager), mức đồng bộ giữ nguyên trạng thái chờ.

**Quyết định:**
- Mở rộng nút "Đặt lịch" trên trang lộ trình `/dashboard/board/[id]` cho vòng CHỈ do AI coach dự đoán (trước giờ chỉ bật khi vòng có application_step): tái dùng dialog + `POST /api/events` hiện có — không API mới, không migration mới.
- Prefill từ stage: kind `interview`, title `{label} · {jobTitle}` (≤120), notes Mục tiêu/Chiến thuật/Chuẩn bị lấy NGUYÊN VĂN playbook (≤500, truncate); `startsAt` do user chọn (default hiện có = kỳ sau 09:00); `timelineHint` chỉ hiển thị dạng text gợi ý cạnh ô ngày giờ — KHÔNG parse thành ngày (timelineHint là text tự do, cấm bịa ngày theo tinh thần ADR-005).
- Helper thuần `src/lib/gcal.ts` (unit test riêng): `googleCalendarEventUrl()` — URL `calendar.google.com/calendar/render?action=TEMPLATE` với `ctz=Asia/Ho_Chi_Minh` cố định; kind `deadline` → all-day (end = ngày kế, quy ước exclusive-end của Google); kind khác → slot 30 phút; `startsAt` sai định dạng → null (UI ẩn link).
- Link "Mở trong Google Calendar" đặt 2 chỗ: trạng thái thành công của dialog Đặt lịch (cả 2 flow step lẫn coach) và footer dialog chi tiết sự kiện trên `/dashboard/calendar` (mọi sự kiện).
- KHÔNG OAuth, KHÔNG lưu token, KHÔNG đồng bộ 2 chiều — bản Google là bản sao rời do user tự bấm Lưu; sửa/xóa hai phía không liên thông (trade-off ghi rõ ở US-58).

**Hệ quả:** Vòng coach vào lịch web trong ~2 chạm + 1 click sang Google; mọi sự kiện lịch đều có link GCal. Không đổi schema D1, không thêm dependency (helper thuần + component có sẵn, không đụng optimizeDeps). Đồng bộ thật (update/xóa/nhắc việc) vẫn chờ duyệt F.1–F.7 theo audit v3 — khi làm sẽ thay link này bằng flow kết nối. FDD 3.12 + US-58 cập nhật. Ghi chú đánh số: ADR-323 của session checkout song song chiều cùng ngày — lấy 324 sau khi check tail decisions.md.

## ADR-325 — 2026-11-22 — accepted — Boot splash graphic cho PWA đã cài (overlay in-app, mở rộng ADR-320)

**Bối cảnh:** Owner muốn splash khi mở app visual/graphic hơn thay vì chỉ icon giữa nền đặc — format splash do OS sinh từ manifest (Android: icon + name + background_color) bị khóa cứng, không thể graphic hơn ở tầng hệ điều hành. Ba hướng được đề xuất: boot splash in-app (overlay), trang /splash làm start_url, chỉ tweak manifest. Owner chốt boot splash in-app.

**Quyết định:** Component `src/components/BootSplash.astro` đặt NGAY sau `<body>` mở ở đúng 7 surface đã inject PwaHead (Base, Auth, index, pricing, terms, privacy, 404 — KHÔNG nhét vào PwaHead vì head-component cấm div, gotcha $$renderHead). Nội dung: nền TRẮNG app #f5f7fb (khớp `background_color` manifest → splash OS sang splash in-app liền mạch) + quầng indigo rất nhẹ sau mark + 2 blob pastel blur trôi + 2 ring hairline indigo (bản gradient indigo→navy bị owner chê xấu cùng ngày: đáy navy desaturate đọc muddy + banding; bản sửa giữ một họ hue indigo–violet vẫn bị owner bác — chốt bỏ hẳn nền gradient, trắng như app); katana bolt (`KATANA_BOLT_MARK` tái dùng, blades navy mực qua currentColor + spark `--primary` indigo mặc định — màu brand gốc trên nền sáng, nudge 7px cân quang học) scale-in; 3 spark 4 cánh indigo twinkle quanh mark; wordmark "VIỆC NHANH AI" navy tracking rộng + tagline "VÍ HỒ SƠ NGHỀ NGHIỆP" slate fade-rise; hairline loading indigo có track + sweep. Toàn bộ style là `<style is:inline>` CSS thuần (không Tailwind, không đợi bundle CSS) để vẽ ngay ở first paint; mọi animation nằm trong `@media (prefers-reduced-motion: no-preference)`. Gate bằng script is:inline ngay sau div (chặn parser → không flash nội dung): chỉ hiện khi `display-mode: standalone/fullscreen/minimal-ui` (hoặc `navigator.standalone` iOS) VÀ chưa hiện trong session (`sessionStorage cvm-boot-splash` — app là MPA, mọi điều hướng là full load, gate session tránh splash lại mỗi click). Ẩn: load + 500ms → class `bs-out` fade/scale 320ms → remove; fail-safe 2500ms nếu load event không fire.

**Hệ quả:** Mở PWA đã cài thấy splash brand ~0,5–2,5s rồi fade vào trang thật; browser thường (không standalone) không thấy gì, dev/localhost không ảnh hưởng. Không đụng service worker/manifest (ADR-320 giữ nguyên — splash nằm trong HTML SSR, không cache mới). KHÔNG hiện khi mở offline.html (static, không SSR) — chấp nhận. FDD 6.16 + US-57 bổ sung AC splash.

## ADR-326 — 2026-11-22 — accepted — Hạ mức credit AI miễn phí mỗi tài khoản 20 → 3 (thay mức grant của ADR-188/189)

**Bối cảnh:** Owner yêu cầu 22-11 đổi thông tin credit: giới hạn free từ 20 xuống 3 trước khi thảo luận thêm một số vấn đề kinh tế/thế giá đang cần làm rõ. Mức 20 đặt từ ADR-188 (grant onboarding) và ADR-189 (pool credit) khi mục tiêu là dùng thử rộng; nay thu hẹp để đẩy chuyển đổi sang gói mua sớm hơn.

**Quyết định:** `MATCH_CREDITS_DEFAULT = 3` (src/lib/credits.ts). Vì SQLite/D1 không `ALTER COLUMN DEFAULT` được (DDL migration 0021 còn `DEFAULT 20` legacy, không rebuild bảng users), CẢ HAI đường tạo user — `resolveOAuthUser` (identity.ts) và register email (email-flow.ts) — nay set `match_credits` TƯỜNG MINH bằng constant ngay trong INSERT; mọi đường INSERT users sau này bắt buộc khai cột này. Ledger `grant_signup` (ADR-299) đọc từ row nên tự ghi đúng 3. Toàn bộ copy hardcode "20 lượt/20 credit" đổi thành 3: /pricing (feature card Free + final CTA), /overview dòng trấn an, trang MCP connector + TokenManager, mô tả tool `run_match` (src/lib/mcp/tools.ts). Các chỗ hiển thị động (/credits bar "Mức miễn phí", sidebar/mobile nav, CREDITS_EXHAUSTED_MESSAGE, header /upgrade) dùng constant nên tự cập nhật. KHÔNG migration mới.

**Hệ quả:** Tài khoản tạo sau thay đổi nhận đúng 3 credit + lượt đầu chạy match miễn phí như cũ (cơ chế ADR-212 không đổi). Tài khoản ĐÃ TỒN TẠI giữ nguyên số dư `users.match_credits` trong DB — KHÔNG clamp về 3; hệ quả hiển thị: /credits hiện "Mức miễn phí: 3" và dòng "Đã nạp thêm N credit ngoài mức miễn phí" sẽ sai ngữ nghĩa với user cũ chưa từng nạp còn dư >3 (đa số là tài khoản test/owner) — chấp nhận tạm, chờ owner quyết giữ nguyên hay clamp bằng migration (clamp phải loại trừ user đã từng top-up qua ledger). MCP worker `cv-match-mcp` phải deploy lại để cập nhật mô tả tool + constant (chưa deploy — thay đổi chỉ ở code). FDD 3.2/3.5/9.4 + US-46/US-49 cập nhật theo mức 3.

## ADR-327 — 2026-11-22 — accepted — Đồng bộ chiều cao 2 panel tháng: rail "Sự kiện sắp tới" ↔ "Chi tiết ngày"

**Bối cảnh:** Tháng 11 view, rail "Sự kiện sắp tới" và panel "Chi tiết ngày đã chọn" thay nhau MỘT slot (ADR-280) và dùng chung emptyCalendarArt (ADR-295), nhưng header/detail cũ (icon size-10 + py-4 + body p-4 riêng) cao hơn header rail 22px — owner chê "2 empty-state giống hệt mà cao thấp lệch, click ngày nó nhảy dài ra, UIUX tệ".

**Quyết định:** Panel "Chi tiết ngày" (renderDayDetails) dùng NGUYÊN VĂN pattern chrome của rail: panel `p-4 sm:p-5`, header 1 dòng compact `flex items-center justify-between gap-3 border-b pb-3` (icon size-4 + title truncate + pill "N sự kiện" + nút đóng h-8 — bừ box icon size-10), body `gap-4` không padding riêng. Cả 2 empty grid thêm `min-h-40` (160px) — ép chiều cao deterministic bất kể số dòng copy (upcoming 2 dòng vs detail 1 dòng từng lệch 11px). Nhánh có sự kiện vẫn content-driven (self-start theo ADR-295).

**Bổ sung cùng ngày (owner chỉ thêm 2 điểm sau khi xem lại):** (1) aside detail cũ còn dùng CỘT RỘNG hơn rail (minmax(20rem,1fr)/1.25fr vs 17rem/0.95fr) → click ngày panel "kéo dài" ngang 136px + lịch co giật — 2 trạng thái giờ DÙNG CHUNG một template cột `lg:grid-cols-[minmax(0,2fr)_minmax(17rem,0.95fr)]`; (2) thuật ngữ thống nhất MỘT chữ "sự kiện" — đổi empty state detail "Chưa có lịch trình nào / Bạn chưa có sự kiện nào trong ngày này." → "Chưa có sự kiện nào / Thêm lịch phỏng vấn hoặc hạn ứng tuyển để dễ theo dõi." (mirror nguyên văn rail).

**Hệ quả:** Đo playwright 1440px: aside 360.67×247 TRƯỚC và SAU click (lệch 0.0px cả rộng lẫn cao), lịch 759px đứng yên — swap chỉ đổi nội dung, không đổi khung. Header detail gọn hơn, mất box icon màu (chấp nhận — nhất quán ngôn ngữ với rail). min-h-40 chỉ áp 2 grid empty của month; week/day detail section không đụng. FDD 3.6 cập nhật.

## ADR-328 — 2026-11-22 — accepted — Đổi tên đơn vị hiển thị "credit" → "Job" toàn app (terminology layer, không đụng code/DB)

**Bối cảnh:** Owner nhận xét đơn vị "credit" mơ hồ với user — cơ chế trừ gần như bám theo việc (5/6 hành động AI per-job: CV riêng/lộ trình/kế hoạch/coach/chấm lại; riêng "Tìm việc mới" 1 đơn vị cho cả batch ≤10 vị trí). Lịch sử: pricing P1 (ADR-197) từng bán theo "vé việc", đơn giá từng hiển thị "đ/việc"; ADR-285 gộp pool thì tên "việc" bị bỏ vì mất tính 1-1 — "credit" sinh ra từ đó và trở nên trừu tượng. Owner chốt qua hỏi đáp: đơn vị hiển thị = **"Job"** (chữ Anh viết hoa như tên riêng, KHÔNG dùng "việc" tiếng Việt — vì UI đang đếm job listing bằng "N việc" ở header /upgrade, board; "Job" ≠ "việc" nên hai khái niệm không đụng nhau, đếm job listing giữ nguyên chữ "việc").

**Quyết định:** Đổi MỌI chuỗi hiển thị người dùng từ "credit" (và đơn vị "lượt AI" ở dashboard toast/MCP) sang "Job": /pricing (features "+10/+25 Job AI", FAQ, final CTA, "đ/Job"), /upgrade (checklist "Mỗi Job = 1 lần chạy AI", "Job không hết hạn", chip "Số dư: N Job", "đ/Job"), /credits (title tab "Số dư Job", "Số dư Job AI", "Còn N Job", "Mức miễn phí: 3 Job", "Cách tính Job", "Gói 10/25 Job", "Nạp Job"), checkout (+N Job AI / "Job nhận được" / "không trừ Job" / refunded note), dashboard (chip N Job, "Nạp Job", confirm dialog "Dùng 1 Job · còn N Job", toast "Còn N Job"), dialogs tailor/roadmap/coach "Dùng 1 Job"/"1 Job / lần tạo", empty-state coach "Hết Job AI · cần nạp thêm", CREDITS_EXHAUSTED_MESSAGE, apiError messages "(Job đã hoàn lại)" (tailor/rescore/coach/plan/roadmap), admin (toast + dialog + audit reason "±N Job", alert email đối soát), sidebar Base + MobileNav label "Số dư Job" (URL /credits giữ), MCP (mô tả run_match "3 Job/tài khoản, lần đầu miễn phí" + copy connector/TokenManager). GIỮ NGUYÊN toàn bộ tầng kỹ thuật: `MATCH_CREDITS_DEFAULT`, cột `users.match_credits`, bảng `credit_transactions`, mã lỗi `credits_exhausted` (API contract ADR-037), route `/credits` + `/api/credits/*` (đổi `/credits`→`/jobs` sẽ đụng kho việc làm), tên module credits.ts, biến perCreditVnd/matchCredits… — ai đọc code thấy 2 tên (code "credit", UI "Job"), ADR này là mối liên kết.

**Hệ quả:** User nhìn thấy MỘT đơn vị "Job" nhất quán pricing → checkout → sidebar → dialog → MCP; "lượt" chỉ còn nghĩa "số lần chạy" ở bảng usage /credits (không còn là đơn vị tiền). Không migration, không break API/MCP client (machine code giữ). MCP worker `cv-match-mcp` phải deploy lại cho mô tả tool mới (chưa deploy). Packs title đổi "Gói 10/25 Job" — tên gói nằm trong packs.ts dùng chung /pricing + /upgrade + checkout + ledger reference. Docs fdd/US cập nhật các chỗ mô tả hiển thị; ADR cũ ghi "credit" giữ nguyên như biên bản lịch sử. Ghi chú đánh số: ADR-327 bị session calendar lấy lúc 11:4x (đua số lần thứ 4 trong ngày) — lấy 328 sau khi check tail.

## ADR-329 — 2026-11-22 — accepted — Boot page tĩnh /boot làm start_url — lấp khoảng trắng cold launch PWA (mở rộng ADR-320/325)

**Bối cảnh:** Owner báo lỗi khi mở PWA đã cài: một khoảng nền trắng hiện ra MỘT LÚC rồi splash in-app (ADR-325) mới xuất hiện. Nguyên nhân vật lý: overlay BootSplash nằm trong HTML SSR của app — OS splash của Android tắt sau ~300ms cố định trong khi `/overview` (start_url cũ) phải chờ network + Worker SSR + query D1 auth (chưa đăng nhập còn 302 → /login thêm lượt), cộng CSS render-blocking trong head trước first paint. Khoảng trống đó không thể fix bằng overlay trong app.

**Quyết định:** Thêm `public/boot.html` — trang splash TĨNH hoàn toàn (cùng visual BootSplash.astro bản trắng: nền #f5f7fb + bolt navy + spark indigo + glow + rings + hairline sweep; CSS/SVG inline 100%, không tài nguyên ngoài) serve từ static assets của Workers (html_handling: serve tại `/boot`). `manifest.start_url` đổi `/overview` → `/boot`. Script trong boot page: nếu standalone → set `sessionStorage cvm-boot-splash=1` (chặn overlay ADR-325 hiện lại trên trang app ngay sau — tránh splash kép) rồi `location.replace('/overview')` (replace để Back không quay về splash); browser giữ boot page trên màn hình cho tới khi app paint xong — splash che toàn bộ thời gian fetch SSR. Nếu mở bằng browser thường (không standalone) → replace thẳng không diễn. Fail-safe: sau 6s nếu chưa điều hướng, hiện nút "Mở ứng dụng". Service worker precache thêm `/boot` (cold launch offline vẫn thấy splash; sang app thì offline fallback như thường) — bump VERSION `cvm-v1` → `cvm-v2` theo quy tắc ADR-320. **Sửa cùng ngày sau owner báo "vẫn trắng một hồi":** precache mà fetch handler vẫn network-first cho MỌI navigation thì `/boot` cache xong không bao giờ được phục vụ — cold launch vẫn đợi mạng trọn độ trễ. Bổ sung branch riêng: navigation tới `/boot` (± `.html`) → **cache-first** (miss mới ra mạng); HTML tĩnh không session nên an toàn như offline fallback, đổi nội dung đi kèm VERSION bump. VERSION → `cvm-v3`. **Sửa tiếp theo yêu cầu owner "disable zoom + chọn chữ ở splash":** cả `/boot` (viewport `maximum-scale=1, user-scalable=no`) lẫn overlay BootSplash.astro thêm `user-select/-webkit-touch-callout: none` + `touch-action: none` — splash là artifact thoáng qua, không cần bôi đen/zoom (viewport của các trang app phía sau giữ nguyên toàn quyền zoom vì accessibility); `/boot` đổi nội dung nằm trong SW cache-first → VERSION → `cvm-v5` (v4 của ADR-338 session song song).

**Hệ quả:** Chuỗi mở app: splash OS (icon + nền #f5f7fb) → boot page tĩnh vẽ gần như tức thì do CÙNG nền và cùng mark → app paint — không còn khoảng trắng. BootSplash.astro giữ nguyên cho lối vào trực tiếp (link từ notification, mở PWA đang chạy nền). HTML navigation vẫn KHÔNG bị SW cache (chỉ /boot precache tĩnh, không có session — an toàn như /offline). FDD 6.16 + US-57 cập nhật.

## ADR-330 — 2026-11-22 — accepted — Bỏ rail "Sự kiện sắp tới", month view chỉ còn một aside "Chi tiết ngày"

**Bối cảnh:** Tiếp chuỗi ADR-327 — owner bấm X trên panel "Chi tiết ngày" thì aside quay lại thành rail "Sự kiện sắp tới" ("sao bấm dấu x nó lại back về cái aside đó"): 2 panel thay nhau 1 slot là thiết kế ADR-280 nhưng owner thấy rối, chốt "chỉ dùng 1 cái thôi, bỏ 1 trong 2".

**Quyết định:** Giữ lại MỘT aside duy nhất là "Chi tiết ngày": click ô ngày lịch tháng → aside mở cạnh lịch (wrapper collapsible transition max-height/opacity + grid-template 300ms như rail cũ); bấm X → thu gọn hẳn, lịch chiếm toàn chiều ngang, KHÔNG fallback về panel nào. Xóa hoàn toàn rail "Sự kiện sắp tới": state upcomingOpen, collapsible aside#upcoming-events-panel, nút tab nổi mở lại, upcomingCount/upcomingEvents/upcomingInterview, icon PanelRight*. Empty state + "Gợi ý cho bạn" của detail giữ nguyên (ADR-323/327). Supersedes phần rail sắp tới của ADR-282/284/286/287 và làm ADR-327 về syncing 2 panel thành mô-tả lịch sử (chỉ còn 1 panel).

**Hệ quả:** Bớt 1 khái niệm UI trên trang lịch; mặc định lịch full-width (stats tổng quan vẫn có "Lịch phỏng vấn sắp tới" đếm số). Đo playwright 1440px: mặc định không aside (lịch 1136px), click ngày → aside 361px + lịch 759px, bấm X → aside opacity-0 + inert, lịch về 1136px, không revert. Build pass; 1 test fail trên main là tests/pwa/manifest.test.ts (start_url /boot của ADR-329 chưa cập nhật test — việc của session PWA, không liên quan thay đổi này). FDD 3.6 cập nhật.

## ADR-331 — 2026-11-22 — accepted — Dialog xác nhận trước khi tạo đơn mua gói trên /upgrade

**Bối cảnh:** Owner yêu cầu 22-11: bấm "Mua gói" trên /upgrade phải có bước confirm trước khi chốt — trước giờ CTA POST /api/orders ngay rồi redirect checkout. Yêu cầu kèm "design UIUX visual" theo skills ui-ux-pro-max + impeccable (context .impeccable.md RESUFORGE).

**Quyết định:** Bấm CTA card KHÔNG POST nữa — mở `PurchaseConfirmDialog` (AlertDialog Radix, cùng confirmation family ADR-281/292: hero SVG nhiều màu + eyebrow chip + meta an toàn; tone PRIMARY vì là giao dịch, không phải destructive). Hero kể đúng cơ chế: tấm vé (+N Job, răng cưa ticket) → mũi tên đứt match-dash → khung QR mini + pill TTL "05:00" + đồng xu ₫ (match-float/pulse, motion-safe). Bảng chi phí hairline 3 dòng (Số Job thêm · Thanh toán giá + neo mua-lẻ/chip −N% ADR-312 · Đơn giá đã gồm VAT — mono tabular) + meta box emerald "Chưa trừ tiền — chuyển khoản QR tự xác nhận ~1 phút, đơn được giữ 5 phút" (kỳ vọng đúng ADR-230). Footer "Quay lại" + "Tiếp tục thanh toán" (primary solid, spinner "Đang tạo đơn…" khi POST, khóa cả 2 nút khi busy; lỗi hiển thị trong dialog). Title "Mua gói N Job?" (strip tiền tố "Gói"), nút h-11 (tap 44px). POST /api/orders giữ nguyên — chỉ thêm bước xác nhận client-side; mua lại reuse đơn pending (ADR-230) không đổi.

**Hệ quả:** Thêm 1 chạm trước thanh toán nhưng chặn đơn tạo nhầm và user đọc đủ chi phí trước trang chuyển khoản (TTL 5 phút vẫn chạy từ ý định thật — giờ ý định được xác nhận tường minh). Không API/schema/dependency mới (AlertDialog + lucide đã có trong optimizeDeps). 2 test đỏ sẵn trên main từ ADR-329 (session PWA chưa cập nhật manifest test) — không liên quan thay đổi này. FDD 9.4 + US-59 cập nhật. Đánh số: 325–330 đã thuộc các session song song trong ngày, lấy 331.

## ADR-332 — 2026-11-22 — accepted — Chi tiết sự kiện thành popover hover (thay Dialog modal)

**Bối cảnh:** Dialog chi tiết sự kiện mở khi click, che giữa màn. Owner muốn redesign + đổi tương tác: "khi hover vào sự kiện thì mới hiện ra cái này".

**Quyết định:** Thay Radix Dialog bằng popover neo (anchored popover) trong ScheduleCalendar: HOVER chip sự kiện (ô lịch tháng) / khối time-grid tuần / hàng sự kiện panel ngày → popover hiện cạnh phần tử neo sau ~thao tác (không delay vào, delay đóng 220ms khi rời — kịp rê chuột vào popover bấm nút); CLICK → ghim (pinned) để thao tác bấm nút ổn định; X / Escape / bấm ngoài → đóng; hover-mode tự đóng khi cuộn. Vị trí: ưu tiên phải neo, tràn sang trái, mobile căn giữa (detailPopoverPos kẹp viewport, caret hình thoi chỉ hướng neo — bỏ trên mobile). Redesign: dải màu kind trên đỉnh + icon box solid + title + pill kind + X; thân rows giờ/vị trí/ghi chú (notes line-clamp-4); footer muted giữ link lộ trình + Google Calendar + nút Hoàn thành / Xóa 2 bước (giữ ADR cũ). Chip tháng thêm cursor-pointer + stopPropagation (click chip ghim popover thay vì mở panel ngày). Animation event-pop 180ms, tôn trọng prefers-reduced-motion. Day-view khối drag chỉ ghim bằng click (không hover — tránh đè time-grid khi kéo).

**Vòng 2 cùng ngày (owner xem lại):** (a) popover phải hiện KẾ chip chứ không góc xa — bỏ ước lượng chiều cao, đo card thật bằng useLayoutEffect (frame đầu render tạm ẩn), đỉnh popup ngang đỉnh neo + caret bám tâm neo; (b) BỎ ghim — click và hover như nhau, rời chuột (220ms) là đóng; (c) click chip KHÔNG stopPropagation → bubble lên ô ngày mở aside chi tiết ngày: "click xong di chuyển ra chỗ khác thì popup mất, chỉ chừa aside". Mouseleave "giả" do layout-shift (mở aside làm lịch co, chip dịch chỗ dù chuột đứng yên) xử lý bằng grace keepUntilMove: sau click chỉ đóng khi chuột di chuyển thật > 3px. Phát hiện bug containing block: ancestor .js-reveal giữ `translate: 0 0` (property translate ≠ none) làm fixed neo sai viewport (lệch ~sidebar 272px) — popover render qua createPortal ra document.body (portalReady sau mount tránh hydration mismatch).

**Vòng 3 cùng ngày (owner chốt lại):** popover là HOVER-ONLY cho việc xem nhanh trên lịch — bỏ toàn bộ click-trigger: click chip bubble lên ô ngày chỉ mở aside; aside không còn mở popover (bỏ hover + click trên hàng sự kiện, bỏ "Xem chi tiết" ở thẻ đầu); khối tuần/ngày thêm hover (kéo/chạm khối đóng preview ngay); dọn grace keepUntilMove. Task card sự kiện đầu ngày trong aside REDESIGN: thanh màu kind mép trái + card viền, chip kind uppercase + giờ mono (hoặc badge "Đã hoàn thành" xanh khi done), title đậm (done gạch ngang), việc kèm icon briefcase, ghi chú line-clamp-2; hàng "sự kiện khác" thành list tĩnh (dot kind + giờ + kind). Trade-off: mobile/touch không hover → chỉ xem qua aside (hành động done/xóa nằm trong popover hover).

**Vòng 4 (owner: "design lại UIUX của cái form này chưa" — chỉ popover xem nhanh):** nới nhịp (px-5, header pt-4, body gap-3.5), icon box size-10 rounded-xl, title text-base, chip kind uppercase tracking-wide, giờ xuống dòng riêng mono semibold, footer tách 2 hàng (links / actions) — "Hoàn thành" đổi sang SOLID primary (đỏ khi chưa done → tím app), "Xóa" giữ ghost đỏ; bỏ divider giữa body (thoáng hơn). Vision review 8.5/10.

**Vòng 5 (owner):** hover vào **Ô NGÀY** (không cần đúng chip) → popover GỌN liệt kê mọi sự kiện của ngày (dot kind + giờ mono + title truncate, tối đa 5 + "+N sự kiện khác", footer hint "Bấm vào ngày để xem chi tiết và hành động", X đóng) — nhiều sự kiện mà hiện đầy đủ sẽ rối. Chi tiết + HÀNH ĐỘNG dồn hết về aside: task card đầu ngày thêm hàng hành động (Hoàn thành solid/outline + Xóa 2 bước + link lộ trình + Google Calendar ADR-324). Bỏ hover chip/khối tuần/ngày; ô trống hover không mở; mobile agenda tuần bấm → chuyển view Ngày. State popover đổi từ event sang day-key (detailDay). Lưu ý data: startsAt qua UI luôn ISO "T" (gcal parse được); test SQL chèn khoảng trắng làm link ẩn — không phải bug.

**Vòng 6 (owner: "aside tab tuần bị kéo dài UX tệ"):** time-grid tuần rất cao (~24 hàng giờ) khiến aside hug-content treo trên đỉnh cột phải, dưới trống trải dài. renderDayDetails nhận tham số fill — week truyền fill=true: aside cao bằng grid (wrapper đổi `hidden md:flex flex-col`), thân `flex-1 justify-center` căn giữa dọc empty-state/task card; tháng giữ self-start hug content như owner đã duyệt.

**Hệ quả:** Xem chi tiết nhanh không rời ngôn ngữ con trỏ; bớt 1 lớp modal. Popover là div role=dialog không trap focus (hover tooltip pattern) — pinned mới có Escape/outside-close; keyboard user vẫn mở được qua click/Enter trên chip/khối (chip là span trong button — focus đi qua button ô ngày). Verify playwright 4/4: hover hiện / rời đóng / click ghim / bấm ngoài đóng; build + 725 tests pass. FDD 3.6 cập nhật.

## ADR-333 — 2026-11-22 — accepted — Bỏ nút "Tìm việc mới" trùng ở header section Quyết định ứng tuyển

**Bối cảnh:** Owner pick nút "Tìm việc mới" trên /dashboard (hàng header cạnh chip "Nạp Job") và yêu cầu xóa — trang đang có nút này Ở HEADER lẫn Ở BODY (empty-state), trùng lặp CTA.

**Quyết định:** Xóa nút `.run-match-btn` trong hàng header của section Quyết định ứng tuyển (giữ nguyên chip "Nạp Job"); CTA "Tìm việc mới" chỉ còn ở các empty-state trong body — nhánh "Chưa có kết quả đối chiếu" và nhánh "Bạn đã xem xét hết các vị trí" (hai nhánh loại trừ nhau, mọi lúc chỉ 1 nút hiển thị). Script chạy matching gắn theo class `querySelectorAll('.run-match-btn')` nên không đổi hành vi; dialog xác nhận ADR-280/auto-run giữ nguyên.

**Hệ quả:** Bớt 1 CTA trùng ở vùng header; lưu ý đánh đổi: khi danh sách ĐANG CÓ việc chờ duyệt (nhánh list), trang /dashboard không còn nút chủ động chạy đối chiếu mới nào — user xử lý hết list thì nút body xuất hiện lại (hoặc chạy từ nơi khác). Không đổi script/API. FDD 3.1 cập nhật. Đánh số: 332 của session song song (popover lịch), lấy 333.

## ADR-334 — 2026-11-22 — accepted — Skeleton primitive port motion.dev — bone khớp hình học content thật + handoff wipe/stagger

**Bối cảnh:** App chưa có Skeleton component nào (loading toàn spinner trong nút + illustration #match-loading); owner yêu cầu skeleton "exact match layout" theo https://motion.dev/ui/components/skeleton — điểm cốt lõi của Motion Skeleton: children được render TÀNG HÌNH để bone đo ĐÚNG hình học content thật (zero layout shift), kèm shimmer sweep compositor-only và handoff (wipe 1 khối / stagger nhiều hàng). Bản gốc nằm sau paywall Motion+ nên port theo public API spec, dựng bằng `motion/react` (^14 đã có trong repo).

**Quyết định:** Thêm `src/components/ui/skeleton.tsx` (React, dùng được trong island lẫn .astro) port đủ 4 component + 2 hook của motion.dev: (1) `<Skeleton animate className style children>` — wrapper `relative overflow-hidden rounded-md bg-muted`; có children thì render `invisible` (visibility:hidden giữ layout) để bone khớp content, không children thì size qua className như shadcn; sweep = dải `w-1/3` gradient `via-background/70` chéo 12° quét trái→phải bằng keyframe `skeleton-sweep` (translateX −100%→400% + skewX, linear 1.5s, thêm vào global.css cạnh coach-loading-line) — thuần CSS nên chạy ngay ở SSR không hydrate; hook `useSkeletonSweep({ref, active})` gate: IntersectionObserver rootMargin 72px (pause khi bone ngoài viewport), prop animate, prefers-reduced-motion (lớp `motion-safe:`). (2) `useSkeletonResolve({index, loading, stagger})` → {loaded, motionAllowed, transition (delay = index×stagger), content/skeleton opacity}. (3) `<SkeletonReveal loading skeleton children name>` — overlay absolute inset-0 animate clipPath inset(0→100% bên trái) = wipe trái→phải lộ content bên dưới, unmount overlay qua onAnimationComplete, remount nếu loading quay lại true; style `viewTransitionName: name` (parity motion.dev — app chưa gọi View Transitions API, đặt name riêng nếu 2 reveal cùng trang). (4) `<SkeletonResolveList loading stagger>` (context, không render DOM) + `<SkeletonResolveRow index content skeleton>` — content nằm trong flow (opacity 0 khi loading) + overlay skeleton absolute → zero CLS; crossfade stagger mặc định 60ms/row, ease [0.22,1,0.36,1] + content dịch y 4px→0; reduced-motion → duration 0 đổi tức thì.

**Hệ quả:** Không dependency mới, không đổi optimizeDeps (motion/react + react đã có trong include; component CHƯA wire vào island/trang nào — khi wire không cần thêm gì trừ khi thêm import bare mới). Mỗi chỗ dùng tự đảm bảo skeleton node khớp hình học content — cách chắc nhất `<Skeleton>{content}</Skeleton>`. Tailwind đã sinh utility `motion-safe:animate-[skeleton-sweep_1.5s_linear_infinite]` + keyframe trong CSS bundle (verify dist). Đổi duration sweep phải sửa đồng bộ 2 chỗ: class trong skeleton.tsx + hằng số SWEEP_DURATION_S. Đánh số: 332 (popover lịch) + 333 (bỏ nút trùng) của các session song song cùng ngày — lấy 334 sau khi check tail. FDD 6.17 + US-60.

## ADR-335 — 2026-11-22 — accepted — Đổi icon badge header board sang SquareKanban (tránh na icon menu 3 gạch)

**Bối cảnh:** Owner pick badge icon kanban (3 cột sọc dọc trần trụi, KanbanIcon) trên header "Tiến độ ứng tuyển" /dashboard/board — dễ nhầm với icon menu 3 gạch ở sidebar/mobile cùng góc trái màn hình.

**Quyết định:** Header badge + empty-state của /dashboard/board đổi sang SquareKanbanIcon (kanban nằm trong khung vuông bo góc — hình học phân biệt rõ với menu 3 gạch, giữ đúng ngữ nghĩa board). overview.astro giữ KanbanIcon — ở đó icon nằm cạnh nhãn text trong hàng (ngữ cảnh đủ, không đứng một mình như badge).

**Hệ quả:** Không đổi gì khác; overview dùng KanbanIcon trong ngữ cảnh hàng có nhãn, không đổi (đồng bộ chỉ áp dụng cho icon badge độc lập). FDD 3.6 không cần sửa (không phải quyết định kiến trúc). Đánh số: 334 của session song song (skeleton), lấy 335.

## ADR-336 — 2026-11-22 — accepted — Lỗi coach không bao giờ hiện chuỗi tiếng Anh của browser + panel lỗi có dòng trấn an hoàn Job

**Bối cảnh:** Owner pick panel lỗi "Chiến lược phỏng vấn chưa tạo được" trên /dashboard/board/[id] — message hiện nguyên văn "Load failed" (TypeError message tiếng Anh của fetch khi mạng đứt) lọt thẳng vào UI; panel lỗi trơn, không nói điều user quan tâm nhất (Job có mất không).

**Quyết định:** (1) `generateCoach` catch dùng helper `friendlyCoachError()` — TypeError hoặc message khớp "Load failed/Failed to fetch/NetworkError" → map về "Mất kết nối khi tạo chiến lược — kiểm tra mạng rồi thử lại."; message tiếng Việt từ server (apiError envelope) giữ nguyên; (2) panel lỗi full-pane thêm dòng meta ShieldCheck emerald "Lỗi tạm thời — Job của lần chạy hỏng đã được hoàn lại, thử lại không tốn thêm Job" (đúng bảo đảm hoàn một-lần ADR-308; retry 202 reuse job đang chạy không trừ thêm).

**Hệ quả:** Không còn chuỗi tiếng Anh rò vào UI; user đọc được điều cần làm + bảo đảm tài chính ngay trong panel lỗi. Helper áp dụng điểm catch duy nhất gán raw err.message (generateCoach); các nhánh failFromJob/abandoned đã dùng constant tiếng Việt từ trước. FDD 3.11 không cần sửa (chi tiết trình bày). Đánh số: 335 của session icon board, lấy 336.

## ADR-337 — 2026-11-22 — accepted — Panel lỗi coach: hero minh họa animation thay khối text trơn + nút center mobile (supersedes phần trình bày của ADR-336)

**Bối cảnh:** Owner xem screenshot panel lỗi sau ADR-336 — vẫn "xấu quá": 3 dòng text đơn giản trong pane trống lửng, yêu cầu thêm visual graphic/animation; mobile đưa nút ra center.

**Quyết định:** Panel lỗi full-pane thêm HERO minh họa theo đúng ngôn ngữ dialog family ADR-281/292 (nền gradient amber→white→indigo + 2 blob blur, viewBox 520×150): tài liệu playbook dở dang (3 dòng đã viết + dòng cuối match-dash đứt quãng + con trỏ nháy match-pulse) → bút sky với vòng retry nét đứt animate-spin 7s quanh bút → warning bubble amber pulse → 2 sparkle 4 cánh + trang trí rải (dots/cộng/vòng/tam giác); toàn bộ motion-safe. Cột nội dung max-w-xl: hero → icon+title+message+meta (giữ nguyên ADR-336) → hàng nút riêng "Thử lại" justify-center sm:justify-end (mobile CENTER theo yêu cầu owner, desktop phải).

**Hệ quả:** Panel lỗi có sự sống, kể đúng nghĩa "viết dở — thử lại" thay vì text khô; nút mobile center. Không đổi logic/message (mapping friendlyCoachError giữ nguyên). Ảnh verify: audits/cv-match/calendar-check-2026-11-22/5..6-*.png. Đánh số: 336 của session lỗi coach (cùng session, lấy 337 sau khi check tail).

## ADR-338 — 2026-11-22 — accepted — Chuyển trang PWA mobile: idle-prefetch HTML vào micro-cache SW + thanh progress + skeleton tab Settings

**Bối cảnh:** Owner test PWA trên mobile (cài từ màn hình chính): bấm chuyển tab/nav là trang cũ ĐỨNG IM mấy giây rồi mới sang — đo staging TTFB 0.25–1.1s (cáp), 4G VN cộng RTT/TLS/CSS là 2–4s mỗi navigation. Nguyên nhân gốc: app MPA — HTML trang mới chỉ bắt đầu tải KHI bấm; HTML SSR không có Cache-Control/ETag nên browser không tái sử dụng được; SW cố ý không cache HTML (ADR-320). Skeleton KHÔNG giải được gap này (bone nằm trong HTML trang mới — nó chưa về). Owner chọn phương án prefetch + progress bar (bác ClientRouter view transitions vì rủi ro biến MPA thành fetch+swap).

**Quyết định:** 3 mảnh: (1) **Idle-prefetch** — script trong Base.astro (define:vars `prefetchPaths` = allNavHrefs trừ trang hiện tại, bỏ trang private khi chưa đăng nhập): requestIdleCallback timeout 3.5s, chỉ khi tab visible + online + không `navigator.connection.saveData`, trải 350ms/đường dẫn, fetch gắn header `x-cvm-prefetch: 1` (credentials same-origin). (2) **Micro-cache SW** — ngoại lệ CÓ KIỂM SOÁT của ADR-320 trong sw.js: nhánh prefetch (phải nằm TRƯỚC nhánh HTML navigation vì fetch() mặc định accept `*/*`) → fetch + lưu vào cache `VERSION + '-prefetch-html'` CHỈ khi 200 và `!res.redirected` (302 login không bao giờ được lưu làm HTML của trang), đóng dấu `x-cvm-prefetch-ms`; navigation → match trong cache: entry tươi (< TTL 45s) phục vụ NGAY + `revalidatePrefetch` nền (fetch lại đè entry cho lần sau), cũ thì xóa + network-first như cũ; POST /api/auth/logout thành công → xóa sạch cache (HTML session cũ không thể phục vụ session kế tiếp). VERSION `cvm-v3` → `cvm-v4` (rule ADR-320: đổi sw.js phải bump — activate cũng tự dọn micro-cache của VERSION cũ vì tên ghép VERSION). (3) **Feedback + skeleton** — thanh progress mỏng 3px indigo trên đầu hiện khi bấm link nội bộ (capture click, delay 150ms để navigation được phục vụ từ micro-cache không flash bar; WAAPI animate — không phụ thuộc CSS load; reduced-motion = bar tĩnh; pagehide/pageshow dọn) + áp Skeleton ADR-334 vào SettingsDialog: `PanelSkeleton` (5 hàng icon tròn + 2 dòng) thay 4 chỗ chữ "Đang tải…" (2 Suspense fallback chunk lazy + secLoading + integLoading, data fetch dùng 3 hàng).

**Hệ quả:** Bấm nav sau khi prefetch xong (~vài giây idle) → navigation tức thì từ micro-cache (bar không kịp hiện); prefetch chưa xong → thanh bar phản hồi ngay thay vì đứng im. Stale window ≤ 45s chỉ ảnh hưởng số hiển thị tĩnh (badge nav/số dư) và được revalidate nền cho lần sau; query string (?new=…) không match cache → đi mạng như thường. Tốn thêm ~N-1 request HTML mỗi lần vào trang (N = số mục nav, ~7) + D1 read tương ứng — chấp nhận để đổi UX app-like. Test: tests/pwa/nav-prefetch.test.ts (7 assert source-level: VERSION bump, nhánh prefetch trước navigation, guard redirect, logout clear, marker Base). Đánh số: 336/337 của session coach lỗi — lấy 338 sau khi check tail. FDD 6.18 + US-61.

## ADR-339 — 2026-11-22 — accepted — Panel lỗi coach: nền gradient = TOÀN THÂN pane, text nằm trong visual (supersedes phần bố cục của ADR-337)

**Bối cảnh:** Owner xem screenshot ADR-337 — visual chỉ là 1 container nhỏ nổi trên nền trắng, yêu cầu "kéo full cái body" và bỏ các dòng text VÀO TRONG visual (cùng quỹ đạo ADR-322→323 checkout: từ hero banner nhỏ → visual là panel).

**Quyết định:** Bỏ wrapper padding + hero nhỏ; container lỗi là `relative flex flex-1 flex-col overflow-hidden bg-gradient-to-br from-amber-50 via-white to-indigo-50` phủ TOÀN pane (desktop bo theo panel, mobile flush HC#12), 3 blob blur lớn ở 3 góc; SVG minh họa + khối icon/title/message/meta + hàng nút nằm cùng trong đó (max-w-xl justify-center, py-10). Giữ nguyên: friendlyCoachError (ADR-336), animation match-*/spin (ADR-337), nút justify-center sm:justify-end, thẻ icon bg-white/80 nổi trên gradient.

**Hệ quả:** Pane lỗi nhìn như một "sân khấu" liền khối thay vì card nổi; không đổi logic. Ảnh verify: audits/.../7..8-coach-error-fullbody-*.png. tsc + build pass. Đánh số: 337 của session này; 338 bị session song song lấy giữa chừng (PWA micro-cache) — RENUMBER 338→339 sau khi commit 904803a cuội entry (gotcha lần 2: check tail và append KHÔNG atomic).

## ADR-340 — 2026-11-22 — accepted — Confirm xóa sự kiện là chế độ riêng: ẩn "Hoàn thành", thêm nút Hủy

**Bối cảnh:** Owner pick nút Xóa trong aside "Chi tiết ngày" (/dashboard/calendar): bấm Xóa chuyển nút thành "Xác nhận xóa" nhưng "Hoàn thành" vẫn nằm cạnh — trông như delete chưa ăn ("dễ nhầm").

**Quyết định:** Khi `confirmDelete` true: ẨN hẳn nút "Hoàn thành", hàng nút đổi thành [Hủy] [Xác nhận xóa] (confirm là chế độ riêng — không trộn hành động done/delete trên cùng một hàng); Hủy thoát confirm quay lại [Hoàn thành] [Xóa]. Chỉ đổi JSX của khối nút trong aside (hunk duy nhất, removeEvent/toggleEventDone giữ nguyên).

**Hệ quả:** Không còn trạng thái lẫn giữa 2 hành động; có lối thoát tường minh khỏi confirm (trước đây chỉ Esc/đóng panel). tsc + build pass. Đánh số nguyên tử theo rule AGENTS.md (338/339 của các session song song + session này).

## ADR-341 — 2026-11-22 — accepted — Xóa CV tối ưu khỏi ví /wallet?tab=cv: icon xóa từng dòng + native dialog bộc lộ chi phí tạo lại

**Bối cảnh:** Owner pick danh sách CV tối ưu trên /wallet (tab CV) — chỉ có "Xem & xuất PDF", không cách nào xóa CV cũ. Danh sách đóng khi tạo nhiều CV test/thử.

**Quyết định:** (1) Service `deleteWalletTailoredCv(db, userId, id)` trong wallet.ts — DELETE tailored_cvs theo ownership (profile_id IN profiles của user), trả meta.changes>0; (2) API `DELETE /api/wallet/cv/:id` — route RIÊNG theo convention đặt tên (/api/cv/* là bảng profiles — AGENTS.md naming trap), requireUser + assertSameOrigin (ADR-037) + 404 khi không thuộc user; (3) UI dòng CV tách `<div>` bọc `<a>` flex-1 + nút icon thùng r destructive (aria-label, size-10), click mở NATIVE DIALOG `.astro thuần` (family ADR-280/317, m-auto chống Tailwind preflight, mobile flush HC#12): title CV + dòng trung thực "xóa vĩnh viễn — lộ trình/Job giữ nguyên; tạo lại tốn 1 Job AI"; [Hủy] [Xóa CV] destructive. Module script (không is:inline) import toast sonner: DELETE ok → toast + reload; lỗi → toast error. Không cascade đụng jobs/matches/application.

**Hệ quả:** User tự dọn ví CV; dữ liệu đếm cho đối soát (score/created_at) mất theo row — chấp nhận (CV đã xóa không cần stats). E2E: B xóa CV A → 404; origin sai → 403; A xóa CV mình → 200 + idempotent 404; jobs còn nguyên. Unit suite 725 pass. FDD 8.5/ví cập nhật. Đánh số nguyên tử ADR-340 kế tiếp theo rule AGENTS.md.

## ADR-342 — 2026-11-22 — accepted — Empty state tab CV tối ưu: minh họa nhiều màu "CV trước/sau tailor" có animation

**Bối cảnh:** Owner pick empty state "Chưa có CV tối ưu nào" trên /wallet?tab=cv — icon xám FileText trơn + 2 dòng text, yêu cầu thêm visual màu mè.

**Quyết định:** Thay icon badge bằng minh họa thuần CSS/SVG-free (span stack, size-28) kể đúng nghĩa "CV thô → CV tối ưu": nền blob gradient violet→sky→amber + ring violet (cùng ngôn ngữ emptyCalendarArt ADR-282), CV xám nghiêng sau (trước khi tailor), CV trắng TRƯỚC trôi match-float với header gradient violet→sky + chip điểm "72/100" emerald, 2 chip kỹ năng nổi (React sky / Go violet), sparkle amber pulse + check emerald, vòng orbit nét đứt animate-spin 12s; toàn bộ motion-safe. Text + CTA "Mở đối chiếu việc làm" giữ nguyên vị trí dưới minh họa (prose căn trái HC#12b).

**Hệ quả:** Empty state có sự sống đồng bộ với các empty-state minh họa khác của app; không JS mới, không island, không keyframe mới (dùng match-float/pulse + spin có sẵn). tsc + build pass. Đánh số nguyên tử (341 kế tiếp).

## ADR-343 — 2026-11-23 — accepted — Bảng Theo dõi trống: Kanban giữ nguyên vị trí, MỌI cột trống có empty state minh họa theo màu cột

**Bối cảnh:** `/dashboard/board` chèn một panel empty-state riêng phía trên island Kanban (`board.astro`) nên khi chưa có vị trí cả bảng bị đẩy xuống. Chủ project yêu cầu giữ khung Kanban ở đúng chỗ và làm trạng thái trống đẹp, hiện đại hơn; bản đầu mới minh họa ở cột đầu đã bị gạt ("sao mấy cột kia không có").

**Quyết định:**
1. Bỏ panel empty-state đứng riêng ở `board.astro`: header và Kanban luôn bắt đầu ở cùng vị trí bất kể board có dữ liệu hay không.
2. MỌI cột trống trong `ApplicationBoard.tsx` có empty state riêng thay cho placeholder "Trống / Kéo thẻ vào đây": khung nền tint + viền nét đứt theo màu accent cột (`COLUMN_ACCENTS` thêm trường `tint`), badge icon màu header cột, icon chọn theo nghĩa tên cột (`emptyColumnIcon`: quan tâm → cặp hồ sơ, lịch → lịch, nộp → hồ sơ, phỏng vấn → sparkle, thư mời → cúp, đóng → lưu trữ; cột tự đặt không khớp → icon chấm), nhãn ngắn nói đúng bước đang chờ (`emptyColumnTitle`: "Chưa nộp hồ sơ", "Chưa có phỏng vấn"…). Icon nổi nhẹ bằng keyframe `match-float` có sẵn (ADR-342), lệch pha theo cột, motion-safe.
3. Cột đầu, khi cả bảng trống, có thêm dòng hướng dẫn và CTA "Vào Việc làm" → `/dashboard`. Mobile không hiện gợi ý "kéo thẻ" (ADR-122/157: touch không kéo thả).
4. Không đổi logic cột/thẻ/DnD; không thêm asset hay dependency.

**Phương án đã loại:** minh họa SVG pipeline chỉ ở cột đầu (các cột kia trông bỏ hoang, không đồng bộ); min-height cho cột trống (ADR-092 đã loại).

**Hệ quả:** Cột trống cao hơn bản placeholder chữ (đo desktop 1440: cột đầu 279px, các cột khác 203px) — chấp nhận vì đây là trạng thái cần dẫn đường; cột có thẻ vẫn co theo nội dung như ADR-092. Xác minh: `tsc` 0 lỗi, ảnh desktop 1440 + mobile 390 tại `~/audits/cv-match/board-empty-2026-11-23/`. FDD 3.6 và US-32 cập nhật cùng commit.

## ADR-344 — 2026-11-23 — accepted — Nội dung công khai đúng sự thật sau audit pháp lý 23/11 (phần 1): /pricing khớp mô hình 1 Job = 1 lần chạy AI; /terms §10 bỏ coi "tiếp tục sử dụng" là đồng ý (điều chỉnh ADR-316, ADR-207)

**Bối cảnh:** Audit pháp lý theo `.vn-law-check` ngày 23/11/2026 (owner duyệt "làm đi" cho 5 mục 🔴 của báo cáo) bắt 2 chỗ nội dung công khai không khớp code/luật. (1) `/pricing` viết "Quét và gợi ý việc phù hợp luôn miễn phí" (FAQ + đầu trang) và "Mỗi việc là một trọn bộ…" — mô hình vé việc ADR-197/224 đã bị ADR-285 thay: `consumeMatchCreditOrFirstRun` (`src/lib/credits.ts`) trừ 1 Job mỗi lần quét thành công, chỉ lần đầu miễn phí, hết Job thì `/api/match` trả 429 `credits_exhausted`; cùng trang còn dòng "Mỗi lần chạy AI tốn 1 Job" nên tự mâu thuẫn (Điều 21 Luật BVNTĐ 19/2023 — cung cấp thông tin trung thực về dịch vụ, giá; `/pricing` là trang ads đổ traffic về). (2) `/terms` §10 viết "Việc bạn tiếp tục sử dụng dịch vụ sau thời điểm áp dụng đồng nghĩa với việc chấp nhận bản mới" — mẫu "coi im lặng là đồng ý" (Điều 9 khoản 4 điểm d Luật 91/2025); `/privacy` §10 thì đã viết đúng (xin lại đồng ý khi đổi mục đích dữ liệu).

**Quyết định:**
- `/pricing`: bỏ mọi câu "luôn miễn phí". Đầu trang + FAQ mô tả đúng mô hình hiện hành: tạo tài khoản được 3 Job miễn phí (ADR-326), mỗi lần chạy AI (quét việc hoặc tạo kết quả mới) tốn 1 Job (ADR-285), dùng hết thì mua gói; meta/og description bỏ "mỗi việc là trọn bộ"; mục "Tất cả gói đều bao gồm" đổi thành "Mỗi Job dùng được cho mọi tính năng AI" (Job miễn phí cũng dùng được). H1 tagline ADR-316 giữ nguyên.
- `/terms` bản 1.2 · 23/11/2026, mục 10: bỏ câu "tiếp tục sử dụng = chấp nhận". Nội dung mới: bản mới áp dụng từ thời điểm nêu ở đầu trang, thay đổi lớn được thông báo trước ít nhất 07 ngày; không đồng ý thì chấm dứt sử dụng và xoá tài khoản (mục 9); thay đổi mục đích/loại dữ liệu cá nhân thì xin lại đồng ý theo `/privacy` — việc tiếp tục sử dụng KHÔNG được coi là đồng ý. Không hứa cơ chế "xin xác nhận lại điều khoản" vì app chưa có.

**Hệ quả:** Thông tin giá trên `/pricing` một nguồn với `/terms` §3 và `/upgrade`; người đọc trang Giá không còn kỳ vọng quét việc miễn phí vô thời hạn. Điều khoản mới áp dụng cho cả user cũ, không cần đồng ý lại (chỉ đổi cách thông báo thay đổi). Còn mở — đã có card backlog: lưu bằng chứng đồng ý phía server (hệ quả ADR-201), nêu nhóm dữ liệu nhạy cảm ở `/privacy`, rà câu "cam kết 100% dữ liệu thật" trên landing, link /privacy + /terms trong app.

**Kiểm chứng:** `curl` dev server: `/pricing` 200 — không còn "luôn miễn phí"/"trọn bộ", hiện "Mỗi Job dùng được cho mọi tính năng AI"; `/terms` 200 — "Phiên bản 1.2 · 23/11/2026", §10 có câu "không được coi là đồng ý".

## ADR-345 — 2026-11-23 — accepted — /upgrade + dialog mua gói: bỏ giá gạch "mua lẻ tương đương" và chip −N% cạnh giá (supersedes phần giá gạch/chip của ADR-312, điều chỉnh ADR-315)

**Bối cảnh:** ADR-312 cho Gói 25 Job một số gạch 247.500đ (= 25 × đơn giá Gói 10) + chip đỏ "−20%" cạnh giá, giải thích phép so sánh bằng thuộc tính `title`. Audit pháp lý 23/11/2026 xếp 🔴: số gạch là giá quy đổi, CHƯA TỪNG là giá bán thật của gói (checklist TMĐT mục H: giá gạch phải là giá thật đã từng bán; Điều 10 khoản 1 điểm a Luật BVNTĐ 19/2023 — gây nhầm lẫn bằng thông tin sai lệch); tooltip không hiện trên mobile nên người mua chỉ thấy "giá cũ gạch − giá mới". Owner duyệt hướng "bỏ số gạch + chip %, giữ câu so sánh đơn giá đã có trong checklist thẻ".

**Quyết định:**
- Bỏ `strikePriceNumber` + `discountPct` khỏi `TopupPackCard` (`src/components/topup/PackCards.tsx`) và phần render tương ứng; `/upgrade` (`src/pages/upgrade.astro`) không còn tính `strikeVnd`. Card gói chỉ hiện MỘT số tiền: giá bán thật + "một lần · đã gồm VAT".
- Số liệu so sánh không mất: dòng "Giá chỉ Xđ/Job — tiết kiệm Yđ mỗi Job so với Gói 10 Job" trong checklist thẻ là câu so sánh đơn giá thật, nhìn thấy được trên mobile; badge "Tiết kiệm"/"Mua lẻ" và ring gói featured giữ nguyên (ADR-311/315).
- Dialog xác nhận mua (`PurchaseConfirmDialog`, ADR-331) cũng bỏ cặp giá gạch + chip — bảng chi phí chỉ còn giá bán thật.
- Tiện thể (dòng liền kề): "+N credit" → "+N Job" theo ADR-328.

**Hệ quả:** Supersedes phần "neo gạch ngang + chip −20%" của ADR-312 và mệnh đề "số liệu giảm giá … neo + chip" trong hệ quả ADR-315. Gói featured bớt một tín hiệu "sale" trực quan — đổi lại không còn rủi ro bị đọc là giá gốc giả. `featured` (savingsPct ≥ 5) vẫn tính từ đơn giá để quyết định badge/ring. Tách commit riêng so với ADR-344 để revert được nếu owner muốn thử lại tín hiệu giảm giá khác.

## ADR-346 — 2026-11-23 — accepted — Xoá tài khoản: khử nhận dạng `orders.meta_json` ngay trong batch xoá (supersedes mệnh đề "orders giữ nguyên, không PII" của ADR-206)

**Bối cảnh:** ADR-206 giữ bảng `orders` sau khi user tự xoá tài khoản với giả định "chỉ UUID + số tiền + trạng thái, không PII". Từ migration 0028 có cột `meta_json`, và `markPaid` (`src/lib/billing/orders.ts`) ghi vào đó NGUYÊN BẢN TIN webhook SePay của đơn được đối soát tự động — nội dung chuyển khoản + tên người chuyển theo ngân hàng ghi, đúng nhóm `/privacy` mục 2 gọi là dữ liệu cá nhân. Audit pháp lý 23/11/2026 xếp 🔴: `/terms` §9 và `/privacy` mục 8 hứa "chứng từ kế toán không kèm thông tin định danh" / "xoá vĩnh viễn" nhưng code để lại bản ghi đó vô thời hạn (Điều 14 khoản 1 điểm b Luật 91/2025 — xoá/khử nhận dạng khi hết mục đích). `admin_audit_logs` không cần đụng: chỉ action + actor + target UUID + reason (ADR-153, không ghi email/tên user).

**Quyết định:**
- `DELETE /api/account`: thêm vào CÙNG `db.batch` một statement `UPDATE orders SET meta_json = <marker> WHERE user_id = ?`, đặt TRƯỚC `DELETE FROM users` để cùng transaction. Marker: `{"scrubbed":"account_deleted","scrubbedAt":<ISO>}`. Các cột chứng từ (code, pack_id, credits, amount_vnd, status, sepay_txn_id, paid_amount_vnd, paid_at) giữ nguyên phục vụ kế toán/đối soát; đơn của user khác không bị đụng (`WHERE user_id`).
- Marker thay vì NULL để người đọc sổ hiểu vì sao thiếu meta; duyệt tay/hoàn tiền sau đó vẫn ghi đè meta riêng của thao tác đó như cũ.
- Không đổi gì với `sepay_transactions` (sổ biến động số dư — `/privacy` mục 6 đã nêu giữ phục vụ kế toán, giao dịch không khớp tự xoá sau 90 ngày) và `admin_audit_logs`.
- Chọn sửa code thay vì sửa câu cam kết: chứng từ tối thiểu vẫn đủ kế toán, và đúng lời đã hứa với người dùng.

**Hệ quả:** Câu "chứng từ kế toán không kèm thông tin định danh" ở `/terms` §9 giờ khớp code. Không có UI nào đọc `orders.meta_json` (admin xem payload ở sổ `sepay_transactions`, ADR-242) nên không đổi giao diện. Còn mở — card backlog `[Verify]` bảng cũ `sepay_events` (migration 0023, không còn code dùng, không nằm trong lịch dọn).

**Kiểm chứng:** `src/pages/api/account.test.ts` thêm case ADR-346: 2 user mỗi người 1 đơn `paid` có `meta_json` = payload SePay → xoá user 1 → đơn của user 1 còn đủ cột chứng từ, `meta_json` = marker, không còn tên/SĐT/mã memo; đơn user 2 nguyên vẹn. 3/3 pass.

## ADR-347 — 2026-11-23 — accepted — Đăng nhập Google/GitHub lần đầu: màn đồng ý /consent trước khi tạo tài khoản — hồ sơ OAuth giữ trong cookie ký tạm (mở rộng ADR-201 sang nhánh OAuth)

**Bối cảnh:** ADR-201 đặt ô đồng ý cho form đăng ký email nhưng bỏ trống nhánh OAuth: callback (`/api/auth/callback`, `/api/auth/github/callback`) gọi `resolveOAuthUser` tạo thẳng dòng `users` + `auth_identities` + `user_emails` cho hồ sơ hoàn toàn mới — email/tên được thu mà không có bước đồng ý nào. Audit pháp lý 23/11/2026 xếp 🔴 (Điều 9 Luật 91/2025 — xin đồng ý trước khi xử lý). Ràng buộc giữ nguyên từ ADR-201: màn Đăng nhập không thêm dòng chính sách (owner gỡ), chỉ chặn ở lúc tạo tài khoản; user cũ không bị ảnh hưởng.

**Quyết định:**
- Tách `resolveOAuthUser` thành `signInOAuth(db, identity, consentGranted)` (`src/lib/auth/identity.ts`) — điểm vào duy nhất của callback lẫn màn đồng ý: identity đã gắn → đăng nhập; email trùng tài khoản đã có (OTP/OAuth khác) → gắn; legacy → `conflict`; hoàn toàn mới → chỉ tạo user khi `consentGranted`, nếu không trả `needs_consent` và KHÔNG ghi gì vào DB.
- Callback gọi với `consentGranted=false`; nhận `needs_consent` → giữ hồ sơ + đích đến trong cookie `cvm_oauth_pending` (`src/lib/auth/oauth-consent.ts`): payload base64url + HMAC-SHA256 theo AUTH_SECRET với tiền tố miền `oauth-pending.v1` (ADR-204), httpOnly, sameSite lax, secure theo môi trường, hạn 10 phút; chuyển `/consent`. Chọn cookie ký thay vì bảng D1 chờ: trước khi đồng ý không có dữ liệu nào của người dùng rời khỏi trình duyệt của họ.
- Trang `/consent` (standalone, noindex, không pixel, mobile flush — HC#12) + `POST /api/auth/consent` (`src/pages/api/auth/consent.ts`): `{accept:true}` → `signInOAuth(…, true)` rồi `establishSession` (helper dùng chung cho cả callback); `{accept:false}` → về `/`, không tạo gì. Cookie tạm đọc xong xoá ngay (dùng một lần); route same-origin + JSON (ADR-037), rate limit 20/15 phút theo IP như callback.
- Bằng chứng đồng ý phía server cho nhánh OAuth: dòng `users` của tài khoản OAuth chỉ tồn tại vì người dùng đã bấm đồng ý — `users.created_at` là thời điểm đồng ý (đóng một phần hệ quả còn nợ của ADR-201; nhánh email vẫn chỉ chặn UI — còn card backlog).

**Hệ quả:** Người mới đăng nhập Google/GitHub thấy thêm đúng một màn (một tick) trước lần dùng đầu tiên; lần sau không thấy nữa. Hai lần chấp nhận cùng lúc an toàn: batch INSERT chạm UNIQUE(provider, subject) → đọc lại và đăng nhập tiếp, không tạo user thứ 2. `redirect` trong cookie tạm qua `sanitizeRedirect` ở cả callback lẫn endpoint. Không cần migration.

**Kiểm chứng:** vitest 24 test mới/viết lại (`identity.test.ts` 9, `oauth-consent.test.ts` 7, `api/auth/consent.test.ts` 8): chưa đồng ý → 0 dòng ghi; chữ ký sai/hết hạn/token loại khác/payload sai kiểu → null; từ chối, thiếu cookie, Origin lạ, dùng lại cookie, email vừa có tài khoản. E2E trình duyệt trên dev server (cookie tạm dựng cùng thuật toán): `/consent` desktop 1440 + mobile 390 — nút khóa cho tới khi tick, không tràn ngang; đồng ý → `/wallet?next=%2Fupgrade` + cookie `cvm_session` httpOnly; từ chối → `/` không cookie; `GET /consent` không cookie/sai chữ ký/hết hạn → 302 `/login?error=state_invalid`. Ảnh: `~/audits/cv-match/legal-audit-2026-11-23/`.

## ADR-348 — 2026-11-23 — accepted — Bảng Theo dõi trống v2: Kanban giữ vị trí, hero minh họa nhiều màu + CTA căn giữa dưới hàng cột, cột trống bỏ khung lồng (điều chỉnh ADR-343)

**Bối cảnh:** Sau ADR-343, chủ project pick empty state cột đầu: nút primary "Vào Việc làm" nằm lồng trong cột 280px làm UI/UX xấu, yêu cầu thiết kế lại (chỉ định skill impeccable + design-taste-frontend). Bản thử đưa nút lên header (góc phải) tiếp tục bị gạt: "chuyển cái button này ra giữa và làm thêm cái visual, graphic màu mè". Đối chiếu `.impeccable.md` (calm/precise/honest; anti-reference: card lồng card, icon tròn to trên mỗi heading; thang chữ 11/13/15/22): bản ADR-343 vi phạm cả ba — khung tint có viền lồng trong cột trắng, badge icon 44px ở 6 cột, chữ 12/12.5/11.5px ngoài thang, cột đầu khác cấu trúc với 5 cột còn lại.

**Quyết định:**
1. **Hero căn giữa DƯỚI hàng cột** (`EmptyBoardHero` trong `ApplicationBoard.tsx`, chỉ render khi `appState` rỗng): khi bảng trống rail co theo nội dung (`shrink-0` thay `flex-1`), hero chiếm phần thân còn lại và căn giữa theo cả hai chiều. Kanban vẫn bắt đầu ở đúng vị trí như khi có dữ liệu (đo: cột top 149px desktop / 120px mobile). `board.astro` giữ nguyên header (tiêu đề + chip "N vị trí") như ADR-343.
2. **Minh họa "thẻ việc đi dọc pipeline tới thư mời"** (span + 1 SVG path, `aria-hidden`): blob gradient violet→sky→amber, đường nét đứt chạy (`match-dash`), hai vòng màu đúng cột Quan tâm/Đã nộp + cúp emerald có nhãn "Thư mời", thẻ việc trắng nghiêng trôi (`match-float`), hai sparkle (`match-pulse`). Sân khấu cố định 300×118, co bằng CSS `zoom` 0.92 dưới 340px để không cắt bên phải. Xoay nằm ở lớp ngoài, float ở lớp trong (float ghi đè transform).
3. **CTA duy nhất căn giữa**: nút primary "Vào Việc làm" → `/dashboard` dưới tiêu đề 15px "Chọn việc và bắt đầu theo dõi" + một dòng 13px. Mobile tràn chiều rộng vùng hero (cao 44px chuẩn chạm). Trong cột và ở header không còn nút nào.
4. **Cột trống bỏ khung lồng**: cột tự nhận nền `accent.tint` + viền nét đứt, bên trong MỘT icon tile 36px + nhãn 13px + hint 11px `color-mix(ink 82%, tint)`. Sáu cột hoàn toàn đồng nhất (desktop 192px, mobile 168px).
5. **Motion một lần thay vòng lặp**: vào bằng `match-pop` 520ms ease-out, lệch pha (icon 60ms/cột; hero 0/90/150/210ms), `motion-safe`, CSS-only; bỏ `match-float` vô hạn ở icon cột.
6. Mobile ẩn dòng "Vuốt ngang để đổi cột…" khi bảng trống. Không đổi logic cột/thẻ/DnD, API; không thêm dependency.

**Phương án đã loại:** giữ nút trong cột (hành động của trang bị nhốt trong một cột); nút ở header (bản thử, chủ project gạt: muốn căn giữa + có visual); panel/hero phía TRÊN Kanban (đẩy Kanban xuống, lý do ADR-343 ra đời); bỏ icon hẳn ở cột (chủ project đã yêu cầu visual ở các cột ở ADR-343).

**Hệ quả:** Cột TRỐNG mang màu tint thay trắng — điều chỉnh phạm vi "cột luôn trắng" của ADR-095 (ADR-095 sinh cho dark mode, đã gỡ ở ADR-223); cột có thẻ vẫn trắng. Xác minh: `tsc` 0 lỗi; ảnh + số đo 1440×900 / 390×844 / 360×640 / 320×568 tại `~/audits/cv-match/board-empty-2026-11-23/v3/` (6 cột, minh họa + nút đúng tâm và không tràn ở mọi cỡ, 0 lỗi JS). Chưa kiểm ảnh trạng thái CÓ thẻ vì tài khoản local không có ứng tuyển — nhánh có thẻ không đổi logic so với trước (rail vẫn `flex-1`). FDD 3.6 + US-32 cập nhật cùng commit.


## ADR-349 — 2026-11-23 — accepted — Hàng việc làm ở trang Việc làm: thiết kế lại thứ tự đọc — điểm có thang, meta có icon, kết luận theo dải điểm, thước khớp n/N

**Bối cảnh:** Chủ project pick một hàng trong danh sách "Việc làm dành cho bạn" (`/dashboard`), yêu cầu thiết kế lại cho đẹp và chuyên nghiệp hơn, dùng icon, làm nổi bật thông tin quan trọng. Soi ảnh gốc (`~/audits/cv-match/job-row-2026-11-23/0-baseline-*`): mọi dữ kiện của hàng (công ty, lương, địa điểm, loại hình, % khớp, kỹ năng thiếu) cùng cỡ 10–12px và cùng màu xám nên mắt không có thứ tự đọc — nguyên nhân gốc khiến hàng trông "chưa xong". Cụ thể: ô điểm chỉ là con số không thang; lương — dữ kiện quyết định nhất với người tìm việc freelance — chìm ở 12px trong dòng meta và bị cắt "3.500 US$ – 5.00…" trên mobile; nhãn "Đủ điều kiện nộp / Cần bổ sung" mà US-32 quy định không còn hiển thị (chỉ còn link "Xem lộ trình"); chip "Thiếu: Android" không cho biết còn thiếu bao nhiêu; kỹ năng ĐÃ khớp không hiện; nhãn kỹ năng viết hoa sai ("Api", "Ios", "Crm", ".Net").

**Quyết định:**
1. **Giữ nguyên** dữ kiện, hành động, hook JS (`data-todo-item`, `data-search`, `data-batch-row`/`data-ready`/`data-job-id`/`data-title`/`data-apply-url`, `.decide-btn`, `.tailor-btn`), idiom điểm ADR-061 (≥ 70 nền đen, 60–69 zinc, < 60 viền nét đứt) và ngưỡng 70 (ADR-044). Chỉ đổi trình bày.
2. **Ô điểm có thang**: 48px (dưới 640px: 40px), số 15px đậm + nhãn "/100" 11px; sr-only đọc "Điểm phù hợp N trên 100". "/100" chỉ làm mờ 70% trên ô nền đen (8.58:1); ô xám và ô nét đứt giữ đủ đậm (4.96:1 / 5.43:1) — làm mờ 70% trên nền xám chỉ đạt ~2.8:1, dưới chuẩn 4.5:1 của WCAG AA với chữ nhỏ.
3. **Nhãn kết luận theo dải điểm**, cùng ngưỡng với ô điểm và trùng chữ với trạng thái ở `/jobs/[id]`: ≥ 70 "Đủ điều kiện ứng tuyển" (viền/nền emerald nhạt, emerald-700, icon ✓) · 60–69 "Khớp khá" (trung tính) · < 60 "Cần bổ sung kỹ năng" (viền/nền amber nhạt, amber-800, icon ⚠). Hằng `SCORE_TIERS` trong `dashboard/index.astro` là nguồn duy nhất cho class pill, tooltip và nhãn.
4. **Dòng meta có icon, tách phân đoạn**: công ty (Building2Icon, medium) · lương (BanknoteIcon màu primary, semibold — dữ kiện được nhấn) · địa điểm (MapPinIcon, muted). Mỗi phân đoạn là một flex item tự ngắt dòng nên lương không còn bị cắt theo địa điểm dài. Chip loại hình việc (ADR-181) chuyển từ ô viền 10px cạnh tên việc sang chip nền `bg-muted` 11px kèm BriefcaseIcon. Ghi chú "N tin trùng tên từ nhiều nguồn" (ADR-180) giữ nguyên vị trí dữ kiện trong dòng meta, thêm LayersIcon.
5. **Dòng bằng chứng khớp**: thước 10 vạch (idiom `/jobs/[id]`: emerald khi ≥ 70, amber khi thấp hơn; `role="img"` + aria-label "Đáp ứng N% yêu cầu kỹ năng (a/b)") + đếm "matched/total kỹ năng khớp" thay cho "Khớp N% kỹ năng" — % làm tròn che mất quy mô (0/6 và 0/33 đều hiện "0%"). Chip "Khớp" (nền emerald-50) và "Thiếu" (nền muted) tối đa 2 kỹ năng mỗi nhóm, kèm "+N" là số còn lại. Thước vạch ẩn dưới 640px (đếm và nhãn đã đủ, tiết kiệm bề ngang).
6. **Hành động**: "Xem lộ trình" (chỉ việc < 70) từ link chữ chìm giữa dòng chip thành link có RouteIcon màu primary, đẩy về mép phải vùng nội dung — nằm cạnh cụm nút; "Sẽ ứng tuyển" thêm PlusIcon, "Bỏ qua" thêm XIcon. Thứ tự, variant và handler của nút không đổi.
7. **Ngưỡng bố cục dời từ `sm` lên `xl`**: xếp dọc (nút xuống dưới) tới 1279px, xếp ngang (nội dung | nút) từ 1280px. Với ngưỡng cũ, bản thử ở 768px cho cụm nút 44px (CSS toàn cục chuẩn chạm dưới 1024px) lơ lửng giữa hàng cao ~300px và link lộ trình rơi xuống góc dưới; đổi ngưỡng xong hàng còn 160–186px. Mobile: nút chính `flex-1`, "Tạo CV" (việc ≥ 70) tràn hàng riêng; tablet: nút kích thước tự nhiên.
8. **`SelectCheckbox` tự vẽ** bằng Radix `Checkbox` trực tiếp: ô vuông 16px + button vùng chạm 44px trong suốt. Lỗi có sẵn từ trước: CSS toàn cục ép mọi `<button>` ≥ 44px dưới 1024px, nên viền/nền nằm trên button của `ui/checkbox` bị kéo thành ô vuông 44px trống cạnh nút chính. Không sửa rules toàn cục lẫn `ui/checkbox` (Lộ trình cần ô to để bấm, các form khác nằm trong `<label>`).
9. **`formatSkillLabel` tra bảng từ viết tắt** (API, iOS, CRM, CSS, REST, .NET…): từ thuần lowercase mới tra; từ có dấu chấm đầu tra không phân biệt hoa/thường vì dữ liệu JD thực lưu ".Net". Chỉ là lớp hiển thị — `matches` JSON không đổi (ADR-180).
10. Không thêm dependency; mọi phép tính nằm ở frontmatter, template chỉ map (HC#13).

**Phương án đã loại:** (a) cột bằng chứng cố định giữa tên việc và cụm nút để thước khớp thẳng hàng giữa các dòng — tính tay ở 1280px tên việc chỉ còn khoảng 240px, sẽ bị cắt; (b) tô màu ô điểm theo dải (xanh/amber) — phá idiom điểm dùng chung ở dashboard, board, lộ trình (và gần giống ở `/jobs/[id]`), màu nghĩa chuyển sang nhãn kết luận; (c) chip kỹ năng thiếu nền amber — cùng dòng đã có vạch amber và nhãn amber, ba đốm amber một dòng là ồn; (d) hạ cấp nút "Sẽ ứng tuyển" (ghost thay primary) cho việc điểm thấp — đổi thứ tự ưu tiên hành động, ngoài phạm vi "đẹp/chuyên nghiệp hơn"; ghi thẻ backlog [Decide] cho chủ project.

**Hệ quả:** Hàng cao 104px ở 1440 (trước 110) dù nhiều dữ kiện hơn; mobile 390px cao 204–248px (trước 178–204) — phần tăng chủ yếu do lương và địa điểm không còn bị cắt. `SelectCheckbox` không còn import `ui/checkbox`. Cách viết hoa nhãn kỹ năng đổi ở 4 trang dùng `formatSkillLabel` (overview, profiles, dashboard, `/jobs/[id]`); `data-skill` gửi vào ví từ `/jobs/[id]` nhận nhãn mới. Thẻ backlog: [Decide] độ nổi của nút "Sẽ ứng tuyển" theo điểm; [Decide] điểm AI lệch % kỹ năng khớp và chip "Phù hợp nhất" khi việc cao nhất vẫn thấp. FDD 3.6 + US-32 cập nhật cùng commit.

**Kiểm chứng:** `tsc` 0 lỗi; `npm run build` exit 0 (worktree tạm, không đụng cache dev server); vitest 756/757 — 1 fail có sẵn ở HEAD (`tests/pwa/nav-prefetch.test.ts`, đã có thẻ backlog P2 của nhánh PWA), `labels.test.ts` thêm 6 test. Ảnh + số đo tại `~/audits/cv-match/job-row-2026-11-23/`: `0-baseline` (trước) và `8-final` (sau) chụp bằng chính tài khoản local 9 việc điểm thấp; `4-v3`/`7-sweep` cho 3 dải điểm 85/64/48 dựng bằng cách tạm nâng điểm một tài khoản debug local rồi hoàn nguyên. Tám độ rộng 320/360/390/640/768/1024/1280/1440: 0 tràn ngang, 0 lỗi JS. Tương phản đo trên màu đã render: thấp nhất là nhãn "Đủ điều kiện ứng tuyển" 5.09:1 và chữ muted 5.36–5.43:1, đều ≥ 4.5:1. **Chưa kiểm:** thiết bị thật, trình đọc màn hình, tab bàn phím; nhánh `dupCount` (tin trùng nhiều nguồn) không có dữ liệu local để chụp — nhánh đó giữ nguyên dữ kiện, chỉ thêm icon.

## ADR-350 — 2026-11-23 — accepted — Xác nhận trước khi ứng tuyển: nút "Ứng tuyển" (tên cũ "Sẽ ứng tuyển") mở dialog hero nhiều màu, bộc lộ 0 Job

**Bối cảnh:** Owner (23-11) pick nút "Sẽ ứng tuyển" ở hàng việc trang Việc làm `/dashboard`: đổi tên thành "Ứng tuyển" và thêm confirmation "dùng UIUX nhiều visual màu sắc". Trước đây bấm nút là POST `/api/applications` ngay rồi sang board — không có bước nào nêu rõ việc này KHÔNG tốn Job (dễ nhầm với các hành động AI trừ credit — ADR-285/309), và bấm nhầm thì phải vào board xoá thẻ.

**Quyết định:**
- **Tên nút:** "Sẽ ứng tuyển" → **"Ứng tuyển"** ở hàng việc `/dashboard`; đồng bộ tên ở CTA trang chi tiết `/jobs/[id]` và câu gợi ý empty-state bảng ở `/overview`. Chỉ đổi chữ.
- **`/dashboard`: bấm "Ứng tuyển" không POST ngay** — mở `ShortlistConfirmDialog` (`src/components/matching/ShortlistConfirmDialog.tsx`), cùng gia đình với dialog "Tìm việc mới" (ADR-281) / LogoutConfirm (ADR-292) / Xác nhận mua gói (ADR-330): AlertDialog Radix + hero SVG nhiều màu (keyframes `match-*`) kể đúng hành động — thẻ việc rời danh sách, chạy theo mũi tên đứt vào cột đầu bảng "Theo dõi", pill "0 Job" — + eyebrow chip + bảng thông tin hairline + meta an toàn. CTA là pill gradient (ngôn ngữ nút empty state bảng — ADR-348), nút phụ "Để sau".
- **Nội dung dialog bộc lộ đủ trước khi chốt (RESUFORGE honest):** việc + công ty, điểm phù hợp THẬT + "n/N kỹ năng khớp", kết luận theo dải điểm (nhãn của chính hàng việc — ADR-349), chi phí **0 Job — miễn phí**, và việc nằm ở cột đầu bảng Theo dõi (kéo thẻ / thêm hạn / xoá sau). Số liệu trong hero cũng là số thật của việc (điểm, 2 kỹ năng khớp).
- **Kiến trúc:** dialog là React island MỘT instance (`client:load`, chỉ mount khi danh sách có hàng việc), nhận dữ liệu việc qua sự kiện `cvm:shortlist-confirm` do script trang phát — dữ liệu nằm ở `data-*` của nút (điểm, n/N, nhãn kết luận, kỹ năng khớp). Click phát ra trước khi island hydrate được giữ ở `window.__cvmShortlistPending` rồi lấy lại lúc mount (không mất click). Xác nhận → `submitShortlist` POST (cùng contract cũ) → `/dashboard/board?new=<jobId>` (ADR-158); lỗi hiện ngay trong dialog, nút hoạt động lại. Script trang KHÔNG import module React (tránh hai bản React — ADR-192). `useShortlistConfirm` + `ShortlistConfirmDialog` là thành phần điều khiển được, dùng lại nguyên vẹn khi trang chuyển sang island (ADR shell-first lazy data).
- **Thiết kế lại nút (owner: "Design lại button cho đẹp luôn", cùng ngày):** nút "Ứng tuyển" ở hàng việc đổi từ nút phẳng `rounded-md bg-primary` + dấu "+" sang **pill gradient tím→chàm, mũi tên trong chấm tròn trắng trượt 2px khi hover, vệt sáng quét qua, bóng đổ nhuộm màu** — cùng ngôn ngữ với CTA bảng trống (ADR-348) và với nút xác nhận trong dialog, thu gọn cho hàng việc: cao 44px mobile / 34px từ xl (bằng nút "Bỏ qua"), chữ 13px semibold, chấm trắng 28px / 24px.
- **Màn thấp:** chân dialog ghim dưới — nội dung cuộn nhưng nút hành động luôn trong tầm nhìn.
- **Giữ nguyên hành vi cũ:** "Bỏ qua" và "Hoàn tác" (nhóm Đã bỏ qua) vẫn POST thẳng; trang chi tiết `/jobs/[id]` chỉ đổi tên nút, KHÔNG qua dialog (owner chỉ pick nút ở `/dashboard`) — mở rộng sau nếu owner muốn.

**Hệ quả:** Thêm đúng một bước xác nhận trước khi vào board, đổi lại không bấm nhầm và người dùng biết hành động này miễn phí. `/dashboard` có thêm một island nhỏ. Khi `/dashboard` chuyển sang island theo ADR shell-first, dialog dùng lại nguyên component — chỉ đổi cách gọi (gọi thẳng thay vì qua sự kiện window).

**Kiểm chứng:** playwright trên dev server với `POST /api/applications` bị chặn trả kết quả giả (không đổi dữ liệu): 1440×900 / 390×844 / 320×568 — nhãn "Ứng tuyển", không còn "Sẽ ứng tuyển"; dialog mở đúng tiêu đề "Ứng tuyển vào việc này?" và nằm gọn trong viewport; 0 POST trước khi xác nhận, đúng 1 POST `{jobId, action:"shortlist"}` sau; trạng thái bận "Đang lưu…" có spinner; điều hướng `/dashboard/board?new=<id>`; server 500 → dialog giữ nguyên + câu lỗi; 0 lỗi console. Nút: pill (`border-radius` ≥ nửa chiều cao), `linear-gradient`, cao 34/44px cân đúng cạnh nút "Bỏ qua", chấm trắng cách mép 5px/8px, không tràn ngang, bấm vẫn mở dialog. Unit test `submitShortlist` (`tests/matching/shortlist-confirm.test.ts`). Ảnh: `~/audits/cv-match/shortlist-confirm-2026-11-23/`.


## ADR-351 — 2026-11-23 — accepted — Shell-first lazy data + skeleton cho trang private: kit LazyData/Bone và nav badges qua API

**Bối cảnh:** Trang private chờ nhiều truy vấn D1 trước khi trả HTML; `Base.astro` còn truy vấn badge làm chậm mọi trang đã đăng nhập. Cần hiện shell và skeleton ngay, sau đó tải dữ liệu.

**Quyết định:** Thêm bộ dùng chung `src/components/skeletons/` gồm `LazyData`/`useLazyJson`, `Bone`/`BoneList` và `PreloadData`. Áp dụng theo từng trang private nặng dữ liệu; endpoint JSON GET dùng session + ownership theo ADR-037. Chuyển truy vấn badge khỏi `Base.astro` sang `GET /api/nav-badges`, fetch một lần phía client. Trang `/credits` giữ SSR theo ADR-353 để bảo toàn biểu đồ theo kỳ và trình bày mới; các trang private khác áp dụng riêng theo backlog.

**Phương án đã loại:** tải lại danh sách private hoàn toàn bằng client như đề xuất cũ ADR-035; skeleton viết riêng song song với view (dễ lệch layout). Trang public và `/admin` ngoài phạm vi.

**Hệ quả:** Shell các trang áp dụng chỉ chờ auth; nội dung phụ thuộc JavaScript và thêm một GET sau hydrate. Skeleton dùng cùng view thật với placeholder để giữ layout; `Base.astro` không còn query badge. `/credits` chưa shell-first; không áp dụng kết quả đo TTFB của nhánh gốc lên trang SSR sau merge.

## ADR-352 — 2026-11-23 — accepted — Hàng việc làm trên điện thoại: hàng gọn 2 dòng + hàng nút, chi tiết thu gọn mở bằng nút phủ tiêu đề (điều chỉnh phần bố cục điện thoại của ADR-349)

**Bối cảnh:** Sau ADR-349, chủ project pick một hàng việc ở viewport điện thoại (hàng rộng 305px, cao 292px): "không gian ở mobile khá hạn chế nên design sao cho gọn nhất có thể, muốn hiển thị thêm thì có thể dùng drop list hay gì đó". Nguyên nhân: hàng ADR-349 dồn trọn khối đầy đủ (ô điểm, 3 dòng chữ, chip) vào 254–326px bề ngang — mỗi hàng cao 204–248px, 8–9 việc kéo dài ~1.900px, phải cuộn mới tới nút; "Xem lộ trình" rơi xuống dòng riêng. Máy tính bảng (xếp dọc, 160–186px) và desktop (hàng ngang, 104px) không có vấn đề chỗ.

**Quyết định:**
1. **Phạm vi: chỉ điện thoại (< 640px).** Máy tính bảng (640–1279px: khối đầy đủ xếp dọc) và desktop (≥ 1280px: hàng ngang) giữ nguyên ADR-349; nút "Ứng tuyển" và dialog xác nhận giữ nguyên ADR-350 (khối nút được chép nguyên văn, chỉ thêm một class ẩn vòng mũi tên ở màn rất hẹp).
2. **Hàng gọn = 2 dòng + 1 hàng nút (123px):**
   - Dòng 1: ô điểm 28px (idiom ADR-061, chỉ số — "/100" nằm trong khối chi tiết, chữ đọc sr-only giữ nguyên) + tên việc 14px semibold, tối đa 2 dòng. Huy hiệu "Phù hợp nhất" là icon 12px ở đầu dòng chữ; chữ đọc cho trình đọc màn hình nằm ngoài link để không dính vào text tên việc.
   - Dòng 2: công ty (muted, medium) + lương (semibold). Một dòng khi đủ chỗ; hẹp quá thì lương tự xuống dòng dưới — không cắt cụt công ty hay lương (bản thử cắt bằng dấu ba chấm cho "Fluence Intern…", "Coalition Te…").
   - Hàng nút: [nhãn kết luận gọn][Ứng tuyển — pill gradient ADR-350, chiếm phần còn lại][✕ Bỏ qua 44px chỉ icon, `aria-label` "Bỏ qua việc {tên}"]. Việc ≥ 70 điểm có thêm ô chọn bộ CV hàng loạt trong hàng nút; "Tạo CV" tràn hàng riêng bên dưới như cũ.
3. **Nhãn kết luận gọn đứng cạnh nút** (tablet/desktop vẫn ở dòng bằng chứng): "Đủ điều kiện" / "Khớp khá" / "Cần bổ sung" (`SCORE_TIERS.short`). Tự co theo bề ngang, ngưỡng đo thật: dưới 390px hàng ≥ 70 điểm chỉ giữ icon nhãn (thiếu chỗ vì có ô chọn); dưới 350px nhãn bỏ viền/nền và nút "Ứng tuyển" ẩn vòng mũi tên.
4. **Khối chi tiết thu gọn** dưới hàng nút, tách bằng hairline: chip "Phù hợp nhất", chip loại hình việc, địa điểm, thước 10 vạch + "n/N kỹ năng khớp", câu điểm ("Điểm phù hợp 10/100 — khớp thấp — xem kỹ năng cần bù"), chip Khớp/Thiếu "+N", ghi chú tin trùng nhiều nguồn (ADR-180), nút viền "Xem lộ trình" (việc < 70).
5. **Cơ chế mở:** cả phần tiêu đề 2 dòng là một `<button>` phủ trong suốt (`data-job-toggle`, `aria-expanded`, `aria-controls` trỏ id khối chi tiết). Tên việc là link nằm TRÊN nút phủ nên chạm tên việc vẫn sang trang chi tiết; mũi tên góc phải lật 180° qua `peer-aria-expanded:`. Script trang (10 dòng) đổi `aria-expanded` và class `hidden`. Mỗi hàng độc lập, không nhớ trạng thái.
6. **Không dùng `<details>`/`<summary>`:** desktop luôn phải hiện khối đầy đủ mà nội dung `<details>` đóng không mở lại được bằng CSS; nút hành động không được nằm trong `<summary>` (nút lồng nút).
7. **Chip kỹ năng tách component** `JobSkillChips.astro`, dùng chung cho dòng bằng chứng (khối đầy đủ) và khối chi tiết (điện thoại). Hai khối cùng tồn tại trong DOM, một ẩn theo breakpoint.
8. Không đổi dữ liệu, API, handler nút (`data-*` cho dialog ADR-350 giữ nguyên) và tìm kiếm client-side.

**Phương án đã loại:** (a) nhãn kết luận luôn xuống dòng 3 riêng — cao thêm 20px ở mọi cỡ, trong khi từ 360px trở lên đứng cạnh nút vừa (đo: nhãn 104 + nút 130 + ✕ 44); (b) "Bỏ qua" giữ chữ trên điện thoại — ba thành phần không vừa bề ngang ở 360px trở xuống; (c) `<details>` native — xem mục 6; (d) thu gọn cả ở tablet — tablet có chỗ, giấu thông tin vô ích; (e) dialog/dropdown nổi — rời khỏi ngữ cảnh danh sách, nhiều lần chạm hơn.

**Hệ quả:** Điện thoại: từ 390px 123px/hàng (trước 204–248px); 375px 123–135px; 320–360px 123–139px — không cắt cụt chữ (tên dài 2 dòng, lương xuống dòng). Việc ≥ 70 điểm: 175px. Tên nút "Ứng tuyển" (ADR-350) giúp nút chính chỉ cần 114px bề ngang tối thiểu. Trên điện thoại "Xem lộ trình" cần 2 lần chạm (mở chi tiết rồi bấm). Mỗi hàng render hai khối nên HTML dài hơn — đo trên dev server 23-11 (HTML dev kèm attribute nguồn của Astro nên to hơn bản production): danh sách 9 hàng ≈ 145 KB, nén gzip ≈ 6,3 KB; chưa đo bản production. FDD 3.6 + US-32 cập nhật cùng commit.

**Kiểm chứng:** `npm run build` exit 0 (worktree tách, file trùng khớp cây chính); `tsc` 0 lỗi; vitest 760/761 — 1 fail có sẵn ở HEAD (`tests/pwa/nav-prefetch.test.ts`, đã có thẻ backlog). 8 độ rộng 320/340/360/375/390/430/768/1440: 0 tràn ngang, 0 lỗi JS trên dev server cây chính. Smoke chức năng trên điện thoại 390 và tablet 768: 23/23 — chạm công ty mở rồi đóng, Enter/Space, tên việc vẫn là link, `aria-controls` đúng id khối, "Bỏ qua" có nhãn đọc, "Ứng tuyển" vẫn mở dialog ADR-350 nêu đúng việc, hai hàng độc lập, tìm kiếm, 0 request ghi. Ba dải điểm 85/64/48 dựng trên bản chụp DB local của worktree (tạm nâng điểm tài khoản debug rồi hoàn nguyên). Ảnh + script: `~/audits/cv-match/job-row-mobile-2026-11-23/` (`final-main-*`), script ở `work/`. **Chưa kiểm:** máy thật (iOS Safari, Android Chrome), trình đọc màn hình, dữ liệu có tin trùng nhiều nguồn.

**Ghi chú đánh số:** Bỏ trống số 351 — nhánh `feat/shell-first-lazy` (chưa merge) đã dùng ADR-351 cho "Shell-first lazy data + skeleton toàn app" và đã phải đánh lại số một lần (345 → 351, commit `c59bd2b` trên nhánh). Main nhường 351 để nhánh không phải đánh lại lần nữa khi merge; ADR-352 là số kế tiếp trên main.
## ADR-353 — 2026-11-26 — accepted — Trang /credits v2 theo phong cách business SaaS: card Tổng quan + lượt dùng theo ngày (giờ Việt Nam) + bảng giao dịch (thay phần trình bày của ADR-296)

**Bối cảnh:** Chủ project yêu cầu thiết kế lại trang `/credits` ngay trên canvas pen.dev qua MCP (23→25-11). Bản nháp đầu (pill gradient, "vé Job" nhiều màu, hero gradient + blob, nhãn IN HOA) bị gạt lại bằng một câu: "Tôi thích phong cách business SaaS hãy search các style đó và áp dụng cho trang /credits". Tra tham chiếu (Vercel Usage: chỉ báo mức dùng trong kỳ + bảng breakdown; Stripe customer portal: bảng hóa đơn có trạng thái + hành động từng dòng; saasui.design: "show a meter next to the plan", cảnh báo rõ kèm hành động ngay) và bộ kỹ năng impeccable / hallmark / ui-ux-pro-max → bản v2 dựng trên canvas (6 frame). 26-11 chủ project chốt: triển khai trong worktree riêng để review và fallback được; giữ pill gradient cho nút "Nạp Job" để đồng bộ với ADR-348/350; trình bày trạng thái tài khoản mới giao agent quyết.

**Quyết định:**
1. **Phạm vi:** viết lại `src/pages/credits.astro`; thêm hàm đọc trong `src/lib/llm/usage.ts` (`usageByDay`, `usageByTaskInWindow`) và composition trong `src/lib/credits-stats.ts` (`resolveUsagePeriod`, `getUsagePeriodStats`, `estimateDaysLeft`). KHÔNG đổi DB, migration, `getCreditsOverview` hay `GET /api/credits/overview`. Code nằm trên nhánh `feat/credits-v2` (worktree `~/.cache/cvm-worktrees/credits-v2`), chưa merge.
2. **Bố cục (≥ 1024px):** header (H1 "Số dư Job" + một câu + đúng một nút chính) → card Tổng quan (12/12) → hàng [Lượt dùng 8/12 | Gói nạp Job · Thanh toán · Cách tính Job 4/12] → Lịch sử giao dịch (12/12). Dưới 1024px xếp dọc một cột.
3. **Ngôn ngữ hình ảnh:** phẳng — card trắng viền 1px `border` bo `rounded-lg` (8px), không bóng đổ, không gradient nền, không blob; một màu nhấn (primary); dữ liệu phụ dùng `indigo-300`/`indigo-500`; thang chữ 5 cỡ 12/14/16/20/28; chữ thứ cấp `text-slate-600`, nhãn `text-slate-500` (≥ 4,5:1); tiêu đề mục viết câu thường (bỏ micro-label IN HOA của ADR-296); số dùng `tabular-nums`. Bỏ H1 "Số dư & lượt dùng", dùng "Số dư Job" trùng nhãn điều hướng.
4. **Card Tổng quan:**
   - *Dải cảnh báo* nguyên chiều ngang phía trên card (không sọc viền trái): còn ≤ `MATCH_CREDITS_DEFAULT` (3) Job → amber; 0 Job → đỏ; kèm nút viền "Nạp Job ngay". CHỈ hiện với tài khoản đã bắt đầu dùng (có lượt chạy trong tháng hoặc có đơn) — tài khoản mới có đúng 3 Job miễn phí nên không bị báo "sắp hết" ngay khi vừa đăng ký.
   - *Số dư + meter:* mỗi Job một vạch (tối đa 50 vạch): miễn phí `indigo-300`, đã nạp `primary`; 0 Job = 10 vạch xám; trên 50 Job chuyển thanh tỉ lệ hai đoạn. `role="img"` + nhãn đọc.
   - *Ba ô chỉ số:* "Đã dùng tháng này" (kèm nhịp ≈ x Job mỗi ngày) · "Dự kiến còn đủ" (~N ngày, đến khoảng dd/mm) · "Đơn chờ thanh toán" (có link "Tiếp tục thanh toán →" `/upgrade?code=…`).
5. **Ước tính "còn đủ":** `estimateDaysLeft` = Job còn lại ÷ (lượt chạy thành công trong tháng ÷ số ngày đã qua của tháng). 0 Job → 0; chưa có lượt chạy → "—" + "Chưa đủ dữ liệu để ước tính" (không bịa số); dưới 1 ngày → "dưới 1 ngày". Đây là ước tính thô: lượt chạy gồm cả lượt miễn phí/được hoàn, không phải số Job bị trừ.
6. **Lượt dùng theo ngày:** chọn kỳ bằng link `?ky=7d|30d` (mặc định "Tháng này") — KHÔNG có client JS. Biểu đồ cột CSS thuần: trục dọc 3 mốc (mốc lớn nhất làm tròn lên số chẵn), cột của hôm nay màu primary, ngày 0 lượt là gạch 2%; tooltip là pseudo-element `after:content-[attr(data-tip)]`, chỉ hiện với `hover:` (Tailwind v4 bọc trong `@media (hover: hover)`); dữ liệu từng ngày có `<ul class="sr-only">` cho trình đọc màn hình. Bảng theo tính năng chỉ liệt kê tính năng có lượt chạy. Kỳ chưa có lượt chạy → empty state (icon, một câu, nút viền "Tìm việc ngay" → `/dashboard`).
7. **Ngày/tháng theo giờ Việt Nam (UTC+7)** cho lượt dùng theo ngày trên trang: `date(created_at, '+7 hours')` — `created_at` đang lưu UTC, cắt theo UTC sẽ đẩy lượt chạy 00:00–07:00 sang cột hôm trước. `monthUsageByTask` (UTC) giữ nguyên cho API; ngày trên bảng giao dịch cũng đổi sang giờ Việt Nam.
8. **Nút:** "Nạp Job" ở header giữ **pill gradient** (quyết định của chủ project 26-11, cùng ngôn ngữ ADR-348/350); mọi nút phụ là nút viền. Một nút chính mỗi trang. Khi `BILLING_ENABLED` tắt: ẩn nút và hai mục "Gói nạp Job", "Thanh toán".
9. **Card Gói/Thanh toán/Cách tính:** giá lấy từ `listPacks` + `perCreditVnd` (không ghi cứng); badge "Rẻ hơn N%" tính từ đơn giá hai gói (hiện 20%); hai dòng thanh toán (QR ngân hàng; `ORDER_TTL_MINUTES` = 5 phút); ba luật tính Job (giữ nội dung ADR-285/296).
10. **Lịch sử giao dịch:** cột Nội dung (gói + mã mono + đơn giá mỗi Job) | Ngày | Số tiền | Trạng thái | Thao tác. Badge: "Chờ thanh toán" (amber), "Đã thanh toán" (`text-green-700` để ≥ 4,5:1 trên nền green-50), huỷ/hết hạn (trung tính), hoàn tiền (đỏ). Đơn chờ có link "Thanh toán" → `/upgrade?code=…`. Một DOM cho desktop và mobile (`sm:contents` + `sm:order-*` như ADR-296).
11. **Khác thiết kế trên canvas:** CTA là pill gradient (mục 8) thay nút đặc; trên mobile ba ô chỉ số xếp cột thay vì hàng có nhãn bên trái, giá bên phải.

**Phương án đã loại:** (a) bản nháp v1 — chủ project chọn business SaaS; cũng là anti-reference trong `.impeccable.md`; (b) tooltip bằng island React — thêm bundle cho một trang tĩnh; (c) đổi kỳ bằng fetch client-side — cần island + skeleton, việc đó thuộc nhánh `feat/shell-first-lazy` (ADR-351); (d) cho từng cột biểu đồ nhận Tab — 26–30 điểm dừng Tab giữa trang, thay bằng bản chữ sr-only; (e) báo "sắp hết" cho mọi tài khoản ≤ 3 Job như ADR-296 — tài khoản mới bị báo ngay lúc đăng ký; (f) `astro check` — công cụ đòi cài gói bằng pnpm (ADR-192 cấm), dùng `tsc` + build + đo trên dev server thay thế.

**Hệ quả:** (1) số "Đã dùng tháng này" trên trang (giờ Việt Nam) và `monthUsage` của API (UTC) có thể lệch nhau trong 7 giờ đầu tháng. (2) Nhánh `feat/shell-first-lazy` cũng viết lại `/credits` (shell-first + skeleton) — nhánh merge SAU phải rebase/port lên nhánh trước. (3) Thêm 2–4 query nhỏ vào `llm_usage` mỗi lần tải trang — chưa đo TTFB bản production. (4) Chưa có tài khoản local nào trên 50 Job nên chưa xem ảnh meter dạng thanh tỉ lệ; chưa xem ảnh khi `BILLING_ENABLED` tắt. (5) Chưa deploy: chờ chủ project review.

**Kiểm chứng:** `tsc --noEmit` 0 lỗi; vitest 764/765 — 1 fail có sẵn ở HEAD (`tests/pwa/nav-prefetch.test.ts`, của nhánh PWA); `npm run build` exit 0 (trong worktree). Playwright + Chrome trên dev server của worktree (`:4399`, bản chụp D1): 1440/1024/390/320 — HTTP 200, 0 tràn ngang (`scrollWidth == clientWidth`), 0 phần tử ẩn, 0 lỗi JS; `?ky=7d|30d` ra 7/30 cột, mặc định 26 cột; tâm nhãn trục dọc trùng tâm đường lưới (lệch ≤ 0,5px), mọi cột đứng trên đường nền; tooltip hover hiện "dd/mm: n lượt". Ba trạng thái dựng trên bản chụp DB rồi hoàn nguyên: còn 2 Job + 1 đơn chờ (dải amber, badge "Chờ thanh toán", "Thanh toán →", "Tiếp tục thanh toán →"); 0 Job (dải đỏ); tài khoản mới (3 Job, không lượt dùng, không đơn → empty state, không cảnh báo). Ảnh + script: `~/audits/cv-match/credits-v2-2026-11-25/` (`shots-r3/`, `shots-states/`, `work/`). Thiết kế gốc: pen.dev `ViecNhanhAI.pen` (frame `gghWX`, `x8KRWH`, `RCDEQ`, `yDoko`, `kvWwp`, `N84x9j`); ảnh `~/audits/cv-match/pencil-credits/out/v2-*`.

**Ghi chú đánh số:** 353 là số kế tiếp trên main sau ADR-352; 351 dành cho nhánh `feat/shell-first-lazy`. FDD 8.5 + US-55 cập nhật cùng commit.

## ADR-354 — 2026-11-26 — accepted — Trang /upgrade v2 theo phong cách business SaaS: dải tình hình + hai gói phẳng + dialog xác nhận phẳng (thay phần trình bày của ADR-258/311→315/331)

**Bối cảnh:** Sau `/credits` v2 (ADR-353), chủ project yêu cầu thiết kế lại UI/UX của trang `/upgrade` bằng cùng bộ kỹ năng (impeccable, hallmark, ui-ux-pro-max) và pen.dev. Canvas pen.dev chỉ kịp dựng một frame thì tài khoản bị chặn vì vượt hạn mức ngày dùng MCP của gói free — KHÔNG tìm cách vượt qua; bản mẫu chuyển sang một file HTML độc lập dựng bằng chrome/CSS/font thật của app (`~/audits/cv-match/upgrade-v2-2026-11-26/nang-cap-goi-v2.html`, có ảnh 5 độ rộng + 3 trạng thái + dialog). Chủ project duyệt mẫu ("LÀm đi") với ba điểm tôi đề xuất: giữ dialog là dialog (chỉ làm phẳng), thay chip số dư bằng dải tình hình, giữ pill gradient cho nút gói tiết kiệm.

**Quyết định:**
1. **Phạm vi:** viết lại `src/pages/upgrade.astro`, `src/components/topup/PackCards.tsx`, `src/components/topup/PurchaseConfirmDialog.tsx`. Phần tính tách ra module chung `src/lib/credit-pace.ts` (`estimateJobs`, `dayMonth`, `vnDate`, `formatCount`) để `/credits` và `/upgrade` dùng cùng một phép ước tính; thêm `hasSuccessfulUsage` (`src/lib/llm/usage.ts`) và `hasAccountActivity` (`src/lib/credits-stats.ts`). KHÔNG đổi DB, migration, API, `listPacks`, `perCreditVnd` hay luồng 2 bước ADR-229/230. Cùng nhánh `feat/credits-v2` với ADR-353, chưa merge.
2. **Bố cục (một cột, dùng rộng ≤ 1600px — HC#12b):** header gọn (H1 20px "Nâng cấp gói" + một câu + link "Xem số dư & lượt dùng" → `/credits`, thay H1 32 + dòng ngữ cảnh của ADR-258) → **dải tình hình** → hai card gói → chú thích ước tính → ba cam kết thanh toán (giữ ADR-258). Dưới 1024px header xếp dọc; dải vẫn là MỘT hàng ba ô (bỏ dòng chân, nhãn "Còn lại", đơn vị "Job/ngày").
3. **Dải tình hình** (thay chip/dòng "còn N việc · M/3 Job"): card viền một hàng ba ô chia bằng hairline dọc — *Job còn lại* (chân: "N Job miễn phí · M đã nạp"; 0 Job → "Nạp Job để dùng tiếp các công cụ AI") · *≈ còn đủ* ("~N ngày", chân "đến khoảng dd/mm") · *Nhịp dùng* ("≈ x Job mỗi ngày", chân "n lượt trong d ngày"). Phía trên dải là dải cảnh báo NGUYỀN chiều ngang (không sọc trái): 0 Job → đỏ "Đã hết Job…", ≤ 3 Job → amber "Sắp hết Job: còn N Job…"; chỉ hiện với tài khoản đã bắt đầu dùng (mục 5). Quy tắc màu/câu chữ giống ADR-353.
4. **Ước tính dùng chung:** "≈ còn đủ" và "≈ đủ thêm ~N ngày" cạnh giá mỗi gói đều là `estimateJobs` = số Job ÷ (lượt chạy thành công tháng này ÷ số ngày đã qua của tháng, giờ Việt Nam) — cùng công thức với ADR-353 mục 5. Chưa có lượt chạy → dải hiện "—" + "Chưa đủ dữ liệu để ước tính", card không có dòng "≈ đủ thêm" (không bịa số); dưới 1 ngày → "dưới 1 ngày". Có chú thích dưới card: "≈ ngày" là ước tính theo nhịp dùng trung bình mỗi ngày của tháng này.
5. **"Đã bắt đầu dùng" dùng chung hai trang:** `hasAccountActivity` = có lượt chạy AI thành công (không phải cache, không lỗi) ở BẤT KỲ tháng nào, hoặc đã có đơn. Rộng hơn "có lượt chạy trong tháng" ghi ở ADR-353 mục 4: tài khoản chạy AI tháng trước, sang tháng mới còn 3 Job vẫn phải được báo sắp hết. `/credits` đổi sang dùng hàm này (giao diện không đổi).
6. **Card gói** (thay ADR-311→315): phẳng — viền 1px, bo 8px, không bóng đổ tím, không nền tint. Gói tiết kiệm viền `indigo-300` + badge "Tiết kiệm" nền primary/10; gói cơ bản badge "Mua lẻ" viền. Hai badge cao đúng 24px (gói có viền bớt 1px padding dọc) — lệch 2px là nút và giá hai gói không thẳng hàng. Thứ tự trong card: tên + badge → headline "Dành cho…" (ADR-314) + câu tả → nút "Mua Gói N Job" → giá 32px + "một lần · đã gồm VAT" + "+N Job · đơn giá mỗi Job", cạnh giá "≈ đủ thêm" → danh sách lợi ích. Giữ: nút đứng TRƯỚC giá (ADR-311), chỉ một số tiền là giá bán thật (ADR-345), `?pack=` highlight card.
7. **Nút:** gói tiết kiệm = **pill gradient** violet-600 → indigo-700 + chip mũi tên trắng (cùng ADR-348/350; chủ project chọn giữ 26-11); gói cơ bản = nút viền tròn. Trước đây: nút đặc primary + nút secondary.
8. **Dialog xác nhận** (làm lại hình thức ADR-331, hành vi giữ nguyên): bỏ hero gradient nhiều màu, eyebrow chip và animation; minh họa PHẲNG "tấm vé +N Job → mũi tên đứt → khung QR + pill 05:00"; tiêu đề "Mua gói N Job?"; bảng chi phí viền hairline: Số Job thêm · Thanh toán · Đơn giá · thêm dòng "Dự kiến đủ thêm ~N ngày" khi có dữ liệu; hộp "Chưa trừ tiền lúc này — QR ~1 phút · đơn giữ 5 phút"; nút "Quay lại" viền + "Tiếp tục thanh toán" pill gradient. `POST /api/orders` chỉ chạy khi bấm "Tiếp tục thanh toán"; Esc/"Quay lại" không tạo đơn; lỗi hiện trong dialog.
9. **Focus khi đóng dialog:** trả về nút "Mua…" đã mở dialog (`onCloseAutoFocus` + ref nút). Trước đây focus rơi về thân trang vì dialog điều khiển bằng `open`, không có `AlertDialogTrigger` để Radix tự trả về. Lúc mở vẫn focus vào hộp thoại (ADR-289).
10. **`BILLING_ENABLED` tắt:** giữ header + dải tình hình + một dòng "Mua gói đang được hoàn tất…" (không có card, không island).

**Phương án đã loại:** (a) dialog hero nhiều màu theo confirmation family (ADR-281/292/350) — lệch với ngôn ngữ phẳng của mẫu; (b) giữ chip "còn N việc" cạnh H1, chỉ làm lại card — chủ project chọn dải tình hình để cảnh báo và ước tính nằm cùng chỗ; (c) hiện "≈ N ngày" cho tài khoản chưa chạy AI bằng một hằng số — bịa số, thay bằng "—"; (d) sửa luôn cảnh báo hydration ở `/checkout` phát hiện khi đo — ngoài phạm vi, ghi thẻ backlog.

**Hệ quả:** (1) `/credits` phụ thuộc `credit-pace.ts`: đổi phép ước tính thì hai trang đổi cùng lúc. (2) `/upgrade` và `/credits` thêm 1–2 query `EXISTS` nhỏ (`llm_usage`, `orders`) mỗi lần tải — chưa đo TTFB bản production. (3) Ước tính theo nhịp là thô (lượt chạy gồm cả lượt miễn phí/hoàn) — đã ghi chú dưới card. (4) Phát hiện lỗi có sẵn, không sửa ở đây: `/checkout` cảnh báo hydration ở thanh đếm ngược (`scaleX` tính từ `Date.now()` khác nhau giữa server và client). (5) Chưa deploy — chờ chủ project review trên worktree.

**Kiểm chứng:** `tsc --noEmit` 0 lỗi; vitest 769/770 — 1 fail có sẵn ở HEAD (`tests/pwa/nav-prefetch.test.ts`); `npm run build` exit 0; rà HC#13 bằng script: template `upgrade.astro` và `credits.astro` 0 template literal / 0 ternary / 0 `<>`. Playwright + Chrome trên dev server của worktree (`:4399`, bản chụp D1): 1440/1024/768/390/320 — HTTP 200, 0 tràn ngang, 0 lỗi JS, island hydrate; từ 768px nút và giá hai gói thẳng hàng (tọa độ đỉnh bằng nhau ở cả ba độ rộng). Trạng thái (dựng rồi hoàn nguyên trên bản chụp): 2 Job → dải amber; 0 Job → dải đỏ; tài khoản mới (user mới thật: 3 Job, không lượt chạy, không đơn) → không cảnh báo, hai ô "—", không có "≈ đủ thêm". Dialog 1440 + 390: Esc và "Quay lại" đóng, focus trả về đúng nút đã bấm. Luồng tạo đơn thật: Mua Gói 10 Job → dialog → Tiếp tục thanh toán → `/checkout/VNH…`, đơn pending `pack_10`. Nhánh `BILLING_ENABLED=false` (tạm thêm var vào `.dev.vars` rồi xoá): header + dải + một dòng, 0 island, 0 lỗi. Ảnh + script: `~/audits/cv-match/upgrade-v2-2026-11-26/` (`impl-final/`, `impl-r2/disabled-*.png`). Lưu ý khi đo: chạy `npm run build` trong lúc dev server của worktree đang chạy làm Vite tối ưu lại deps → island lỗi `jsxDEV is not a function`; khởi động lại dev server và xoá `node_modules/.vite/deps` của worktree là hết.

**Ghi chú đánh số:** 354 là số kế tiếp trên nhánh `feat/credits-v2` sau ADR-353 (main ở 352; 351 dành cho nhánh `feat/shell-first-lazy`). FDD 9.4 + US-52/US-59 cập nhật cùng commit.

## ADR-355 — 2026-11-26 — accepted — /upgrade chỉ tập trung thông tin gói, bỏ dải tình hình và ước tính nhịp dùng (điều chỉnh ADR-354)

**Bối cảnh:** Sau khi xem bản triển khai /upgrade v2, chủ project yêu cầu bỏ toàn bộ dải thông tin tình hình và các dòng ước tính số ngày vì gây rối; trang cần tập trung vào lựa chọn gói.

**Quyết định:** `/upgrade` chỉ còn tiêu đề + mô tả ngắn, hai card gói và ba cam kết thanh toán. Không truy vấn số dư/lượt dùng; bỏ link sang `/credits`, cảnh báo số dư, nhịp dùng và mọi ước tính “≈ đủ thêm N ngày” trên card và dialog. Trong card, trình bày giá bên trái và số Job + đơn giá bên phải trên cùng hàng ở màn đủ rộng, xếp dọc ở màn hẹp. Dùng `credit-pace.ts` tiếp tục cho `/credits`; bỏ thuộc tính ước tính chỉ phục vụ `/upgrade`.

**Phương án đã loại:** giữ dải tình hình và ước tính của ADR-354 (tăng nhiễu trên trang chọn gói); để ước tính trong dialog nhưng bỏ khỏi card (thông tin không nhất quán).

**Hệ quả:** `/upgrade` nhẹ hơn một số truy vấn D1 và chỉ trình bày thông tin mua hàng; `/credits` vẫn giữ thống kê và ước tính nhịp dùng. ADR-355 supersedes phần bố cục/dải tình hình/ước tính của ADR-354; các quyết định còn lại về card, dialog, focus và luồng thanh toán vẫn giữ nguyên.

## ADR-356 — 2026-11-28 — accepted — /checkout: gửi kèm HTML mốc thời gian của server để hết lỗi hydration ở thanh đếm ngược

**Bối cảnh:** Trên `/checkout/:code`, `CheckoutPanel` khởi tạo `now = Date.now()` trong `useState`. Server render HTML ở một thời điểm, trình duyệt hydrate trễ hơn vài trăm ms đến vài giây → chữ đếm ngược (vd "04:59" ↔ "04:58"), `aria-valuenow` và `transform: scaleX(…)` của thanh tiến trình lệch nhau. React báo "A tree hydrated but some attributes… didn't match" (gần như mỗi lần) và khi lệch sang giây khác thì ném lỗi "Hydration failed because the server rendered text didn't match the client" → vẽ lại cả khối thanh toán ở client (nhấp nháy QR/tiến trình một nhịp). Phát sinh khi đo luồng mua gói 26–28/11 (5/8 lần trên `main` 5e5d3cb); lỗi có sẵn từ ADR-229, không do ADR-354/355 gây ra. Thẻ backlog `[Do]` P1.

**Quyết định:**
1. Trang `src/pages/checkout/[code].astro` tính `serverNow = Date.now()` ở frontmatter và truyền xuống island. `CheckoutPanel` dùng `useState(serverNow)`: lần render đầu — trên server VÀ lúc hydrate — là hàm thuần của props, ra cùng một chữ đếm ngược, mức thanh, nút hủy. Đồng hồ thật chỉ bắt đầu chạy sau khi mount: `useEffect` gọi `setNow(Date.now())` ngay rồi tick mỗi giây (chỉ khi đơn còn pending). Đây là cách React khuyến nghị cho dữ liệu thay đổi theo thời gian: gửi snapshot kèm HTML.
2. Không đổi giao diện, không đổi luồng: poll 4 giây, countdown về 0 thì ẩn QR + chuyển expired (ADR-230/323), nút hủy chỉ hiện khi còn hạn (ADR-232) — giữ nguyên.
3. Test hồi quy `tests/topup/checkout-panel.test.ts` (node + `renderToString`): chữ đếm ngược, `aria-valuenow`, `scaleX` tính từ `serverNow`; render lúc T0 và render khi đồng hồ máy là T0 + 100 giây phải ra cùng HTML; đơn quá hạn theo mốc server không có QR/nút hủy; đơn đã trả tiền không có đếm ngược.

**Phương án đã loại:** (a) khởi tạo `now = 0` rồi mới lấy `Date.now()` trong effect — lần render của server vẫn dùng `Date.now()`, vẫn lệch; (b) chỉ render đếm ngược sau khi mount (`mounted` flag) — server phải render placeholder, mất con số trong HTML và gây nhảy layout; (c) `suppressHydrationWarning` — che cảnh báo, React vẫn tính lại; (d) truyền sẵn "số giây còn lại" tĩnh — không có đồng hồ chạy sau mount.

**Hệ quả:** (1) Chữ đếm ngược trong HTML theo đồng hồ SERVER lúc render; trình duyệt hydrate trễ bao nhiêu giây thì sau mount con số nhảy đúng bấy nhiêu một lần rồi chạy bình thường — đổi lại không còn vẽ lại cả khối. (2) Nếu HTML bị cache ở giữa thì mốc `serverNow` cũ bằng tuổi của bản cache — `/checkout` hiện không nằm trong danh sách prefetch. (3) `CheckoutPanel` có prop mới bắt buộc `serverNow`; nơi gọi phải truyền (hiện chỉ `[code].astro`).

**Kiểm chứng:** `tsc --noEmit` 0 lỗi; vitest 777/777 (87 file, gồm 4 test mới — trên code cũ 2/4 đỏ); `npm run build` exit 0. Playwright + Chrome trên dev server của worktree (`:4399`, bản chụp D1): luồng mua → thanh toán 6/6 lần sạch (0 warning, 0 lỗi hydration) — 3 lần thường (chữ trong HTML server = chữ sau hydrate, tick mỗi giây) + 3 lần hydrate trễ ~5 giây (giữ riêng module của panel 5 giây: HTML server "04:40" → sau hydrate "04:35" rồi tick); cùng script trên code cũ: 2/2 lần báo "Hydration failed…". Đơn quá hạn theo mốc server: HTTP 200, không QR, không nút hủy, h1 "Đơn đã hết hạn". Đơn đã trả tiền (desktop + mobile): 0 lỗi, chữ "Thời điểm" (`Intl.DateTimeFormat` vi-VN) giống nhau giữa HTML server và sau hydrate. Ảnh + script: `~/audits/cv-match/upgrade-v2-2026-11-26/checkout-fix/`, `work/probe-checkout-fix.mjs`, `work/probe-checkout-paid.mjs`. **Chưa kiểm trên staging/production** — nằm ở nhánh `fix/checkout-hydration`, chưa merge.

**Ghi chú đánh số:** 356 là số kế tiếp sau ADR-355 trên `main` và `origin/main` (28-11). FDD 9.4 + US-50 cập nhật cùng commit.
