# CV-Match — Functional Decomposition Diagram (FDD)

> Sơ đồ phân rã chức năng. Mỗi **nút lá** (in đậm trong bảng cuối) map sang một hoặc nhiều user story trong `docs/user-stories.md`.
> Quy tắc: khi scope thay đổi phải cập nhật sơ đồ này trong cùng commit với code (xem `AGENTS.md`).

## 1. Sơ đồ Mermaid

```mermaid
graph TD
    ROOT[CV-Match]

    ROOT --> F1[1. CV Ingestion]
    ROOT --> F2[2. Job Ingestion]
    ROOT --> F3[3. Matching]
    ROOT --> F4[4. Gap Analysis & Roadmap]
    ROOT --> F5[5. CV Tailoring & Export]
    ROOT --> F6[6. Nền tảng]

    F1 --> F11[1.1 API nhập CV → R2<br/>(bỏ UI upload — ADR-028)]
    F1 --> F12[1.2 Parse text<br/>unpdf/mammoth]
    F1 --> F13[1.3 LLM extract<br/>structured profile → D1]
    F1 --> F14[1.4 Quản lý profile<br/>xem/sửa/xóa]
    F1 --> F15[1.5 Onboarding wallet-first tại /wallet<br/>(ADR-041, thay wizard ADR-015)]
    F1 --> F16[1.6 /profile → redirect /wallet<br/>(ADR-041, thay ADR-029)]
    F1 --> F17[1.7 Ví hồ sơ wallet<br/>wallet_items + projection (ADR-041)]
    F1 --> F18[1.8 Nhập CV file → tách thành giấy tờ ví<br/>chỉ điền phần trống (ADR-049)]

    F2 --> F21[2.1 Adapter Freelancer.com API]
    F2 --> F22[2.2 Adapter vLance crawler]
    F2 --> F23[2.3 Adapter RemoteOK/Remotive]
    F2 --> F24[2.4 Manual import<br/>JSON/CSV]
    F2 --> F25[2.5 Chuẩn hóa + dedupe → D1]
    F2 --> F26[2.6 Cron sync<br/>ingest worker]

    F3 --> F31[3.1 Prefilter SQL<br/>skills/keywords]
    F3 --> F32[3.2 LLM scoring<br/>0–100 + lý do]
    F3 --> F33[3.3 UI kết quả match<br/>rail + featured + ledger, band 70 (ADR-044, layout ADR-074)]
    F3 --> F34[3.4 Batch tailor: chọn nhiều vị trí →<br/>bộ CV + link nộp, cap 8 (ADR-044)]
    F3 --> F35[3.5 MCP server cv-match-mcp<br/>7 tools + PAT token (ADR-064/099)]
    F3 --> F36[3.6 Hành trình ứng tuyển: board_columns + job_applications<br/>+ application_events — board + lịch tháng/tuần/ngày (ADR-080/254/267)<br/>Calendar month 70/30 upcoming rail, click ngày mở detail panel; week grid + panel ngày (ADR-280)]
    F3 --> F37[3.7 Dialog Chi tiết ứng tuyển trên thẻ trang Theo dõi:<br/>match AI + CV tailored render trong panel + in A4 (ADR-087)]
    F3 --> F38[3.8 MCP OAuth 2.1: AS trên app origin<br/>DCR + PKCE + refresh rotation (ADR-089)<br/>one-click deep link từng nền tảng (ADR-164)]
    F3 --> F39[3.9 Lộ trình ứng tuyển AI: application_steps stepper<br/>apply→phỏng vấn→Đậu/Rớt, trang full-page /dashboard/board/[id]<br/>+ link Board↔Lịch (ADR-094→096)]
    F3 --> F310[3.10 MCP tool ghi ví hồ sơ: scope wallet:write<br/>add_wallet_item (chỉ THÊM) + get_wallet (ADR-099)]
    F3 --> F311[3.11 Chiến lược phỏng vấn AI<br/>interview coach cache 7 ngày (ADR-163)]
    F3 --> F312[3.12 Đặt lịch từ vòng coach +<br/>link Google Calendar template (ADR-324)]

    F4 --> F41[4.1 Phân tích kỹ năng thiếu]
    F4 --> F42[4.2 LLM sinh lộ trình học]
    F4 --> F43[4.3 UI roadmap]

    F5 --> F51[5.1 LLM viết lại CV theo JD]
    F5 --> F52[5.2 Template render + preview]
    F5 --> F53[5.3 Export PDF]

    F6 --> F61[6.1 IaC wrangler<br/>staging/prod]
    F6 --> F62[6.2 D1 migrations<br/>+ R2 bindings]
    F6 --> F63[6.3 Secrets & cấu hình LLM]
    F6 --> F64[6.4 CI/CD deploy]
    F6 --> F65[6.5 Google, GitHub, email auth & session<br/>(UI redesign chia đôi aside giá trị + form, tab pill đen — ADR-154; passwordless: đăng nhập & đăng ký email đều bằng mã OTP 6 số, không còn mật khẩu — ADR-293)]
    F6 --> F66[6.6 Design system Zinc trung tính<br/>Geist Sans/Mono, hairline 1px (ADR-043, supersedes ADR-042)]
    F6 --> F67[6.7 Feature flag env-level<br/>src/lib/flags.ts (ADR-053)]
    F6 --> F68[6.8 Trang Bảo mật riêng /security<br/>panel dùng chung modal (ADR-062/115/117)]
    F6 --> F69[6.9 /settings + app-shell navbar<br/>tìm nhanh, Ctrl+B (ADR-065)]
    F6 --> F610[6.10 Studio Velocity redesign toàn diện<br/>sidebar + dashboard 3 trang (ADR-080/241)]
    F6 --> F612[6.12 Marketing pixels GA4/Meta/OpenAI<br/>consent-gated (ADR-203)]
    F6 --> F616[6.16 PWA installable + SW offline<br/>manifest + icons + apple-touch (ADR-320)]

    ROOT --> F7[7. Quản trị]
    ROOT --> F8[8. Gói việc & Thanh toán]
    F7 --> F71[7.1 Console /admin tổng quan<br/>đăng nhập riêng /admin/login (ADR-045/046/047; block AI + audit + flags — ADR-153)]
    F7 --> F72[7.2 /admin/users — danh sách + chi tiết người dùng<br/>trạng thái/khóa/mở/thu hồi phiên (ADR-153)]
    F7 --> F73[7.3 /admin/jobs — kho việc làm theo nguồn<br/>lọc nguồn/hạn/remote/match + phân trang (ADR-045)]
    F7 --> F74[7.4 /admin/matches — lượt đối chiếu toàn hệ thống<br/>điểm + provider (ADR-045)]
    F7 --> F75[7.5 /admin/sync — lịch sử đồng bộ nguồn<br/>trạng thái + thời lượng (ADR-045)]
    F7 --> F76[7.6 Đăng nhập quản trị /admin/login<br/>email OTP ADMIN_EMAIL + cookie HMAC (ADR-300)]
    F7 --> F77[7.7 /admin/sources — sức khỏe nguồn việc làm<br/>tỷ trọng, mới 24h/7d, sync cuối (ADR-050)]
    F7 --> F78[7.8 /admin/jobs/[id] — gợi ý ứng viên heuristic<br/>overlap kỹ năng, không LLM (ADR-050)]
    F7 --> F79[7.9 /admin/ai-usage — AI & Chi phí<br/>llm_usage aggregates + ngân sách ước tính (ADR-153)]
    F7 --> F710[7.10 /admin/audit — nhật ký quản trị<br/>admin_audit_logs backend-write (ADR-153)]
    F7 --> F711[7.11 /admin/payments — sổ giao dịch SePay<br/>đối soát + payload nguyên văn (ADR-198/242)<br/>chip "Giả lập (test)" cho STK sandbox (ADR-297)]
    F8 --> F81[8.1 Vé việc followup_tickets<br/>xe theo job (ADR-197)]
    F8 --> F82[8.2 Thanh toán SePay webhook<br/>+ QR VietQR (ADR-198/242)]
    F8 --> F83[8.3 /pricing public outcome-first<br/>CTA = link /upgrade (ADR-225)]
    F8 --> F84[8.4 /upgrade subscription 2 gói<br/>+ /checkout/:code riêng (ADR-229/256)]
    F8 --> F85[8.5 /credits tổng quan số dư<br/>vé + đơn + usage (ADR-224/227)]
```

## 2. Bản tree text

```
CV-Match
├── 1. CV Ingestion
│   ├── 1.1 API nhập CV → R2 (bỏ UI upload — ADR-028)
│   ├── 1.2 Parse text (unpdf/mammoth)
│   ├── 1.3 LLM trích xuất structured profile → D1
│   ├── 1.4 Quản lý profile /profiles (xem/đặt active/xóa — ADR-253 redesign Modern Minimal SaaS, bỏ card đen đảo màu, thống kê match/score từng CV)
│   ├── 1.5 Onboarding wallet-first: /wallet điền Hồ sơ cơ bản, thay wizard 4 bước (ADR-041; US-15 → US-17; ADR-188: tinh gọn 1 màn 4 field — họ tên/vai trò/kỹ năng ≥1/năm KN + chips loại hình việc (basic_info.yearsExperience + jobInterest, basic_info merge có chủ đích), bỏ block giáo dục, /wallet onboarding mode ẩn accordion + cột phụ)
│   ├── 1.6 /profile redirect sang /wallet (ADR-041; US-16 → US-17)
│   ├── 1.7 Ví hồ sơ (wallet): CRUD wallet_items + chiếu sang active profile (US-17, ADR-041; UI tab theo chức năng ?tab=ho-so|cv|tai-lieu ADR-119; tab Hồ sơ = ACCORDION 7 nhóm + cột tiến độ phụ ADR-121, supersedes compact-list ADR-120 & mockup ADR-067; form nhập 1 cột + lỗi sau blur ADR-254; [slug]/cv/documents là redirect shim)
│   ├── 1.8 Nhập CV file vào ví: LLM extract → planWalletImport điền phần trống (US-23, ADR-049; rate limit wallet-import 5/15p/user riêng với cv-upload — ADR-054/056)
│   ├── 1.9 Ví tài liệu gốc: documents + document_versions + audit_logs — upload MIME-sniff 10MB, versioning, soft-delete/purge kèm xóa R2, tải xuống URL HMAC 5 phút, backfill CV gốc từ profiles.file_key (US-24, ADR-056; UI = tab ?tab=tai-lieu ADR-119)
│   ├── 1.10 Xác nhận kỹ năng: skill items mở rộng level/years/evidence_refs/source — extracted chờ user xác nhận; cảnh báo chứng chỉ sắp hết hạn 60 ngày (US-25, ADR-056)
│   └── 1.11 Quản lý CV tối ưu = tab ?tab=cv của /wallet: tìm kiếm ?q= + sắp xếp ?sort=date|score SSR, list gọn điểm match + xem/xuất PDF /cv/[id], không xóa (chưa có API) (US-17, ADR-118→119)
├── 2. Job Ingestion
│   ├── 2.1 Adapter Freelancer.com API
│   ├── 2.2 Adapter vLance crawler
│   ├── 2.3 Adapter RemoteOK/Remotive (parse lương hiểu separator EU/US, bỏ token năm — ADR-054)
│   ├── 2.4 Manual import (JSON/CSV)
│   ├── 2.5 Chuẩn hóa + dedupe → D1 (làm giàu skills bằng từ điển — ADR-051; url chỉ nhận http(s) — ADR-054; phân loại employment_type + category — ADR-181: remotive map thẳng job_type/category, remoteok đoán từ title/tags, freelancer/vlance = freelance, manual mặc định full_time; upsert COALESCE không ghi đè backfill bằng NULL; sửa text hỏng feed RemoteOK tại adapter qua text-repair.ts — literal \n + mojibake UTF-8→Latin-1 + HTML entity, endpoint dọn data cũ POST /api/admin/jobs/repair — ADR-191)
│   └── 2.6 Cron sync (ingest worker) + purge session/token auth hết hạn + quét llm_jobs chết chốt failed + hoàn credit (ADR-308)
├── 3. Matching
│   ├── 3.1 Prefilter: SQL lấy pool job mới + chấm overlap (JS) chọn top-N (lọc pool theo loại hình việc user quan tâm basic_info.jobInterest → employment_type, ADR-188; dashboard redesign section Quyết định ứng tuyển thành bố cục hồ sơ → chỉ số → vùng hành động matching (ADR-266); nút "Tìm việc mới" + loading pane minh họa thay danh sách trong lúc chạy — ADR-226/261/263; bấm chủ động mở dialog xác nhận minh họa (chi phí/thời gian/hoàn lượt) trước khi chạy, auto-run bỏ qua — ADR-281; ADR-333 bỏ nút header trùng cạnh "Nạp Job" — CTA chỉ còn ở empty-state body)
│   ├── 3.2 LLM scoring 0–100 + skills khớp/thiếu + lý do (tái sử dụng match khi còn TTL 7 ngày VÀ profile chưa đổi — ADR-054; ADR-188: prompt chấm hồ sơ sơ lược theo vai trò + tỷ lệ khớp ~55–70; ADR-189: pool 3 đơn vị/tài khoản (ADR-326 hạ từ 20; hiển thị "Job" từ ADR-328), lần đầu miễn phí, web + MCP chung pool, trừ sau chạy thành công; ADR-307: cả batch ≤10 job chấm MỘT lượt song song CHUNK=10, thời gian run ≈ call chậm nhất thay vì 3 lượt nối tiếp)
│   ├── 3.3 UI kết quả match (readiness gate + tabs band 70 — ADR-044; layout rail + featured + ledger + motion — ADR-074; ADR-180 audit UX: budget ≤0 hiển thị như không có, skill chip chuẩn hoá formatSkillLabel, gộp hiển thị tin trùng company+title giữ bản điểm cao + chú thích; trang /jobs KHO VIỆC LÀM trở lại — SSR 100 tin mới nhất + lối vào link cạnh đếm queue, supersedes redirect ADR-044; /jobs/[id] có CTA Sẽ ứng tuyển → board (cụm CTA LUÔN hiển thị kể cả việc chưa match + sticky action bar mobile — ADR-259 mở rộng ADR-180), đã ứng tuyển → link lộ trình, ADR-180; ADR-181: /jobs 2 tab Freelance | Full-time theo employment_type (mặc định fulltime, nhận cả NULL) + chips ngành category đếm 1 GROUP BY, chip employment trên queue/overview/job detail, matching vẫn quét cả 2 loại)
│      └── /jobs/[id]: hồ sơ và mô tả việc dùng toàn chiều ngang; trạng thái ứng tuyển là dải gọn; phân tích AI có thể mở rộng, lộ trình nằm dưới nội dung việc (ADR-273); nút "Tạo CV riêng" mở dialog xác nhận bộc lộ chi phí trước khi gọi AI — 1 credit · còn N (GET /api/credits/overview) + chỉ dùng thông tin hồ sơ (ADR-005) + hoàn khi lỗi + ~30s, native dialog 0 hydration family ADR-280/309 (ADR-317 — hoàn tất nợ ADR-309: coach dialog có sẵn từ ADR-308, rescore chưa có UI gọi)
│   ├── 3.4 Batch tailor: chọn nhiều vị trí → bộ CV + link nộp, cap 8 (ADR-054; /api/tailor rate limit llm-tailor 10/15p/user)
│   ├── 3.5 MCP server worker cv-match-mcp: JSON-RPC Streamable HTTP stateless + PAT mcp_tokens (hash SHA-256, scope tách bậc, mặc định chỉ đọc) + tools list_jobs/get_job/list_matches/get_profile/get_wallet/add_wallet_item/run_match (ADR-099 thêm 2 tool wallet) — chạy đúng chuỗi 3.1→3.2, quota kiểm soát bằng 3 Job/user (ADR-326/328) + ngân sách LLM, không có rate limit 15 phút (ADR-264); UI /mcp theo mockup chủ project nhưng FULL-WIDTH (ADR-112+113: bỏ max-w-1080 mx-auto): 1 card lớn trải toàn khung main — header icon-badge + pill "n đang hoạt động" + 3 tile lựa chọn (SSR ?tab=) + divider + section; Kết nối nhanh = grid card provider responsive 1/2/3/4 cột, logo tròn (Claude vòng brand #D97757, còn lại vòng trắng) + nút pill — card provider logo THẬT qua ProviderLogo (Simple Icons; OpenAI dùng "OpenAI logo 2025 (symbol).svg" từ Wikimedia Commons đóng gói local — ADR-110/111; bản trắng dark đã gỡ theo ADR-223), hover card trung tính + nút Kết nối secondary (ADR-111), nền app bỏ lưới toàn trang (ADR-111 supersedes ADR-073), icon ? hướng dẫn, nút Kết nối trỏ thẳng trang connector + copy endpoint (ADR-103/104), đã kết nối badge dot xanh + nút "Quản lý token" (ADR-110); Custom endpoint tab riêng (ADR-105); tab Quyền & phạm vi đã xóa (ADR-108); popup Cài đặt desktop ADR-184 không có nút SSR đó → TokenManager tự dò #mcp-create-token, vắng thì tự render nút Tạo token trong toolbar (ADR-218); ADR-219: hàng chết có "Xóa vĩnh viễn…" + nút "Xóa hết hạn (n)" dọn loạt (DELETE ?purge=1 + POST cleanup-expired)
│   ├── 3.6 Hành trình ứng tuyển — 3 trang /dashboard (Việc làm — tên cũ Quyết định, todo) + /dashboard/board (kanban custom cột, seed 6 cột chuẩn, restyle macOS System Settings: nền #f5f5f7 + panel trắng hairline + token --mac-* scope (bản dark đã gỡ — ADR-223) — ADR-090, thay gradient ADR-088; ADR-091: header cột pastel màu riêng theo hash id; ADR-092: cột co theo nội dung, cap bằng khung + cuộn ngầm; ADR-093: nền container đậm 1 bậc #ebecf0 cho cột nổi; ADR-095: cột + thẻ luôn trắng + ink cố định; ADR-122→162: chạm thẻ vào Lộ trình luôn (bỏ peek ADR-133); chuyển cột: desktop kéo-thả HTML5 DnD — nút "⇄" của ADR-162 đã gỡ (ADR-165, chủ project gỡ lần 2 — không đặt lại nút chuyển cột trên thân thẻ; chuyển cột thủ công bằng kéo-thả trên desktop; mục chọn cột trên trang chi tiết đã gỡ theo ADR-270, kết quả offer/reject vẫn tự chuyển cột; API GET tiếp tục trả columnId + columns để tương thích) — mobile từng dùng pill + MỘT cột full-width, ADR-132 bỏ chế độ đó: MỌI viewport dùng chung kanban ngang 280px cuộn ngang như desktop (ADR-310 tái khẳng định sau thời gian mobile xếp dọc theo ADR-254 — mobile vuốt ngang giữa các cột, cột cap khung + cuộn ngầm, hint mobile "Vuốt ngang để đổi cột"); ADR-157 bỏ nút "Chuyển" hiển thị trên thẻ theo yêu cầu chủ project — touch chuyển cột qua overlay phóng to thẻ → nút "Chuyển cột") + /dashboard/calendar (lịch tháng/tuần/ngày, tháng có sự kiện sắp tới; tuần có time-grid desktop và agenda mobile; ngày giữ mini-month + time-grid 24h; chung event/date state, detail dialog, drag chỉ ở ngày; không có duration/all-day trong schema — ADR-155/156/267): month calendar chia lịch + MỘT aside duy nhất "Chi tiết ngày" (ADR-330 bỏ rail "Sự kiện sắp tới" của ADR-282-287, supersedes syncing ADR-327): click ô ngày → aside mở cạnh lịch bằng transition max-height/opacity + grid-template 300ms (tôn trọng reduced-motion), bấm X thu gọn hẳn để lịch chiếm toàn chiều ngang KHÔNG quay về panel khác; header 1 dòng compact (icon + ngày + pill N sự kiện + X), empty state minh họa calendar màu "Chưa có sự kiện nào" (thuật ngữ thống nhất chữ "sự kiện"); week có time-grid desktop + panel ngày, mobile dùng agenda; day giữ mini-month sidebar + time-grid 24h với khối sự kiện 1 giờ xếp cột khi chồng lấn, vạch "bây giờ" đỏ khi xem hôm nay, auto-cuộn tới sự kiện đầu (ADR-280); hover/click chip-khối sự kiện → POPOVER chi tiết neo cạnh phần tử (hover hiện – rời đóng 220ms, click ghim, X/Escape/bấm ngoài đóng, caret chỉ neo, dải màu kind — ADR-332) + hoàn thành PATCH done / xóa 2 bước; ADR-156: kéo khối sự kiện dọc time-grid để đổi giờ — pointer events, touch long-press ~260ms để nhấc, snap 5 phút, tự cuộn khi gần mép, optimistic PATCH startsAt — thay month + agenda panel phải của ADR-080/084; sự kiện hạn nộp/phỏng vấn/follow-up/lưu ý): board_columns + job_applications (UNIQUE user+job) + application_events + API applications/board-columns/events theo envelope ADR-037 + badge cần chú ý nav SSR trong Base: việc chờ quyết định + sự kiện 7 ngày, bỏ số lượng tổng/giá trị tĩnh (US-32, ADR-080/241; ADR-158: "Sẽ ứng tuyển" ở /dashboard điều hướng sang board + highlight thẻ mới theo ?new=<jobId> 5s; ADR-160: thẻ hiện "Đã thêm <tương đối>" tự refresh 30s; ADR-161: nút thùng rác xóa thẻ ngay trên card — AlertDialog xác nhận)
│   ├── 3.7 Dialog Chi tiết ứng tuyển — click thân thẻ kanban mở dialog 2 cột: chuẩn bị theo match AI (chips đã đáp ứng/cần bổ sung, % kỹ năng, nhận xét AI) + CV tailored render trang A4 ngay trong panel (CvDocument.tsx song hành /cv/[id].astro) + nút In (body.cv-printing cô lập vùng in, @page A4 scoped theo mount); GET /api/applications/:id trả application+match+tailoredCv (US-33, ADR-087)
│   ├── 3.8 MCP OAuth 2.1 connector — Authorization Server trên app origin (issuer = app): well-known RFC 8414 + DCR /api/oauth/register + consent /mcp/connect (scope mặc định chỉ đọc, tick match:run) + /api/oauth/token PKCE S256 (code 60s single-use, access cvmpt_ TTL 60p, refresh 30 ngày rotation bắt buộc, reuse → thu hồi chuỗi); worker MCP thêm protected-resource RFC 9728 + WWW-Authenticate resource_metadata qua var MCP_APP_URL — well-known trả CẢ root lẫn path-suffixed /mcp variant (ADR-150, fix ChatGPT connector reject) (US-34, ADR-089; PAT thủ công ADR-064 giữ nguyên; step-up passkey khi sinh token — ADR-097); panel Kết nối nhanh ONE-CLICK theo mức nền tảng hỗ trợ (ADR-164, US-41): Claude = install link `claude.ai/customize/connectors?modal=add-custom-connector&connectorName&connectorUrl` điền sẵn, Cursor = deep link `cursor://anysphere.cursor-deeplink/mcp/install?name&config=<base64>` (cơ chế chính thức từng docs nền tảng — module connect-links.ts test chốt ký tự), ChatGPT = mở chatgpt.com/plugins + copy endpoint (OpenAI chưa hỗ trợ pre-fill), Gemini CLI/Claude Code = guide + copy lệnh; trạng thái "đã kết nối" CHỈ từ mcp_tokens via=oauth còn sống — attempt one-click là state client (localStorage TTL 15p per user+platform, connect-attempts.ts), poll /api/mcp/tokens 5s + on focus tự nhận thành công / báo hết hạn, không bảng DB mới
│   ├── 3.9 Lộ trình ứng tuyển AI — application_steps (migration 0012): dialog thẻ hiển thị stepper apply→phỏng vấn→Kết quả cuối; AI sinh 4–6 vòng lần đầu (focus neo JD + prep + timeline TƯƠNG ĐỐI, chống bịa interviewPlanViolations: cấm URL/ngày tuyệt đối); tick/thêm/sửa/xóa bước; outcome offer/reject → tự chuyển cột Thư mời/Đã đóng + stamp ĐẬU/RỚT trên thẻ (progress n/total SSR + refetch GET /api/applications); đặt lịch từ bước (kind gợi ý) + agenda Lịch mở ngược dialog (ApplyBriefDialog nhận applicationId dùng chung 2 trang) — giờ là TRANG FULL-PAGE /dashboard/board/[id] thay dialog (ADR-096); ADR-166: CV riêng tách hẳn sang /cv/[id] — nút header "Xem/Tạo CV riêng", tạo xong điều hướng thẳng; ADR-172 (pattern c-stepper-19 của Reui, supersedes segmented ADR-167 + stepper dọc ADR-168): MỘT framed stepper bar NGANG các vòng trên pane (tile 34px: emerald Đậu / red Rớt / primary xong / đen đang chọn / dashed-ring chưa tới + số mono, nối MoveRight, label @max-xl:sr-only khi pane < 36rem) + PANEL round-centric chỉ nội dung vòng đang chọn ("Vòng này kiểm tra" trải ngang + HAI CỘT ADR-173: trái "Việc cần làm" prep ĐÁNH SỐ từng bước + hành động (ADR-175: Hoàn thành = CTA solid emerald, đã xong = chip xanh "✓ Đã xong" + Hoàn tác riêng, Đậu solid emerald), phải "Dự đoán của AI" tiêu chí thắng + câu hỏi STAR + note nguồn dự đoán; "VÒNG x/N" mono GỘP baseline cùng tiêu đề + nút ‹ › icon cạnh tiêu đề (ADR-174 — bỏ hàng nav dưới panel; score pill dồn vào hàng chips dưới tên việc), focus handoff, keyboard ←/→, role tablist/tab/tabpanel; motion ADR-174 (motion/react + MotionConfig reducedMotion): panel slide-x+fade 160ms theo HƯỚNG chuyển vòng (AnimatePresence wait), tile chọn pop 240ms (keyframes round-pop), arrow connector đậm dần theo tiến độ — motion-safe) + khu phụ hairline (đối chiếu, CoachReferences, thêm vòng, lịch đã đặt); khung toàn trang co giãn đến hết phần thân còn lại, panel vòng giãn theo khung và dải tóm tắt neo phía dưới (ADR-269); header gọn một hàng desktop; tên việc và metadata liên kết trực tiếp tới /jobs/[id], tin gốc là text-link không nút; bỏ chọn cột ở trang chi tiết; trạng thái thiếu vé có minh họa nhiều màu và motion tôn trọng reduced-motion (ADR-270); lỗi cần vé việc dẫn thẳng tới tạo CV riêng, tóm tắt lỗi không lặp khi chưa có vòng (ADR-268); loading coach = pane full-height ở phần nội dung còn lại, illustration JD/CV với quỹ đạo + scan line, status + indeterminate line (ADR-251 supersedes phần trình bày ADR-250, giữ status theo pha); thang chữ 4 nấc 11/13/15/22, header bỏ kicker (US-35/US-42, ADR-094→096→166→167→172→174→250→251); nút "Tạo lại lộ trình" mở dialog xác nhận bộc lộ chi phí trước khi gọi plan — 1 credit · còn N (GET /api/credits/overview) + thay toàn bộ vòng hiện tại + 15–40s, family ADR-280 (ADR-309)
│   ├── 3.10 MCP tool ghi ví hồ sơ (ADR-099) — scope mới `wallet:write` opt-in bằng checkbox riêng ở cả tạo PAT /mcp lẫn consent OAuth /mcp/connect; tool `add_wallet_item` {kind,data} gọi đúng saveWalletItem của service layer (zod walletKindSchemas + ownership + write-through rebuildActiveProfile ADR-041 + seed-vì-từ-profile ADR-054), CHỈ THÊM (không update/delete qua MCP), guard riêng cho kênh AI: basic_info merge trường được gửi (không làm mất trường sẵn có), skill trùng tên không tạo bản sao, skill AI thêm luôn source 'extracted' (không tự phong user_confirmed), payload cap 8KB; rate limit mcp-wallet-write 30/15p/user; tool `get_wallet` (scope profile:read) trả ví đầy đủ kèm id từng mục (US-36, ADR-099)
│   └── 3.11 Chiến lược phỏng vấn AI (interview coach, ADR-163) — playbook thắng TỪNG VÒNG theo quy trình công ty đích: JD nêu rõ vòng → chép đúng (schema 1–8 vòng, không ép khung 4–6), không → dự kiến theo chuẩn vị trí (processOverview gõ nhãn rõ); mỗi vòng goal/winStrategy (tiêu chí thắng)/prep/1–3 câu hỏi kèm mẫu STAR minh họa (badge Kỹ thuật/Hành vi/Câu bẫy + tip hóa giải) + blueprint 3 USP (evidenceSkills chỉ từ kỹ năng thật — interviewCoachViolations: cấm URL, cấm ngày tuyệt đối ở timelineHint) + 3 câu hỏi phản phỏng vấn vòng cuối; task LLM `coach` tier bulk (LLM_MODEL_COACH), TỰ SINH khi mở thẻ /dashboard/board/[id] (mobile tab "Phỏng vấn", desktop trên lộ trình, no-print), trình bày STEPPER DỌC theo vòng (ADR-168, supersedes chip-chọn-vòng của refine cùng ngày: node tròn + connector đồng bộ stepper Lộ trình, một vòng mở tại một thời điểm, nút "Vòng sau" dẫn tay; blueprint + phản phỏng vấn thu gọn, collapsed hiện sẵn nhãn 3 USP); trạng thái chờ sinh = status text đổi mỗi 9s + một indeterminate line bên dưới (ADR-250 supersedes skeleton loading ADR-169/170), cache 7 ngày theo input-hash (bảng interview_coach migration 0019 kèm rebuild llm_usage CHECK thêm 'coach'); lần đầu seed luôn application_steps từ các vòng (list lại sau call LLM tránh seed đúp); API POST /api/applications/:id/coach — session + same-origin + rate limit llm-coach 10/15p + guardLlmBudget (US-40); ADR-308: lần sinh chạy trong job llm_jobs (migration 0031, tim đập 5s/lần) — tải lại trang giữa chừng mở lại là THẤY TIẾP màn "Đang tạo…" qua `coachJob` trong GET brief + poll GET /coach (2.5s) tới khi xong/lỗi, POST khi job còn sống trả 202 pending KHÔNG trừ credit lần 2, job chết (tim ngưng >20s) được client chốt+hoàn qua POST {release:true} (hoặc cron/POST kế tiếp), kết quả chỉ lưu khi job còn running, hoàn credit đúng một lần qua batch tương quan (refunded_at)
│      └── Chưa có vé: CTA mở xác nhận chi phí 1 vé/30 ngày trước khi gọi coach; hủy không tạo yêu cầu (ADR-274)
│      └── Hết vé coach: minh họa nhất quán, gọi tên job, dùng đỏ cảnh báo tương phản cao cho badge/câu hết vé; CTA nạp `/upgrade` + link `/pricing` (ADR-275→277)
│      └── Stepper ứng tuyển luôn hiện đầy đủ tên vòng, wrap dòng; chỉ cuộn ngang khi số vòng vượt chiều rộng (ADR-278)
│   └── 3.12 Đặt lịch từ vòng phỏng vấn + link Google Calendar — mở rộng nút "Đặt lịch" của /dashboard/board/[id] cho vòng CHỈ do AI coach dự đoán (không có application_step): prefill kind interview + tên "vòng · việc" + ghi chú Mục tiêu/Chiến thuật/Chuẩn bị nguyên văn playbook (truncate giới hạn schema), timelineHint chỉ hiển thị text gợi ý KHÔNG parse thành ngày (ADR-005); dialog lưu xong chuyển trạng thái thành công kèm link "Mở trong Google Calendar" (URL template chính thức, ctz Asia/Ho_Chi_Minh, deadline → all-day, còn lại slot 30 phút — helper thuần src/lib/gcal.ts); dialog chi tiết sự kiện /dashboard/calendar cũng có link này cho MỌI sự kiện; bản Google là bản sao rời do user tự lưu, không OAuth/đồng bộ (đồng bộ thật chờ audit Calendar v3 F.1–F.7) (US-58, ADR-324)
├── 4. Gap Analysis & Roadmap
│   ├── 4.1 Phân tích kỹ năng thiếu theo job
│   ├── 4.2 LLM sinh lộ trình học (bước, tài nguyên, thời gian ước tính)
│   └── 4.3 UI roadmap
├── 5. CV Tailoring & Export
│   ├── 5.1 LLM viết lại CV theo JD (đúng sự thật, nhấn mạnh điểm liên quan)
│   ├── 5.2 Template render + preview
│   └── 5.3 Export PDF
└── 6. Nền tảng
    ├── 6.1 IaC wrangler (staging/prod)
    ├── 6.2 D1 migrations + R2 bindings
    ├── 6.3 Secrets & cấu hình LLM
    ├── 6.4 CI/CD deploy
    ├── 6.5 Google, GitHub, email auth & session management (US-12, ADR-016/017; passwordless email OTP — ADR-293 supersedes ADR-030/034/200/208 + phần forgot/reset của ADR-186: đăng nhập & đăng ký đều nhập email → nhận mã OTP 6 số → verify-otp tạo session, DROP users.password_hash ở migration 0027, XOÁ forgot/check-otp/reset + đổi mật khẩu, thêm POST /api/auth/logout-others thay năng lực thu hồi phiên; rate limit IP mọi luồng + khóa email 5 lần sai mã + OAuth start/callback — ADR-058; passkey WebAuthn usernameless + quản lý ở Bảo mật — ADR-059)
    ├── 6.6 Design System — Studio Velocity indigo/emerald sáng (Tailwind v4 + shadcn/ui; Be Vietnam Pro + JetBrains Mono; supersedes Zinc ADR-043 & folio-stamp ADR-061 — ADR-066)
    ├── 6.7 Feature flag env-level qua wrangler vars — src/lib/flags.ts, wallet bật mặc định, 4 phase sau tắt (ADR-053)
    ├── 6.8 Trang Bảo mật riêng /security — tab SSR, vỏ minimal security-settings: 1 header mọi viewport + segmented tabs + panels showHeader=false, phụ chú details (US-27, ADR-062→130; panel chi tiết = component dùng chung src/components/security/* với modal Cài đặt + dữ liệu client qua GET /api/security — ADR-115, US-37; Passkey redesign Modern Minimal SaaS — ADR-117, US-38; menu user bỏ mục Bảo mật — ADR-125; bỏ tab Mật khẩu còn Passkey + Phiên, nút "Đăng xuất mọi thiết bị khác" — ADR-293)
    ├── 6.9 Trang /settings + app-shell navbar/palette ⌘K (US-29, ADR-065; shell navbar — ADR-066; popup Cài đặt 2 cột từ menu user — ADR-071, trang giữ làm deep-link; modal có điều hướng cấp 2 Bảo mật trong panel phải, không còn link ra trang — ADR-115, US-37; mobile < md full-screen thay modal nhỏ — ADR-117, US-38; mobile navigation drawer — ADR-127/241; ADR-127: mobile BỎ modal + nav chip — menu user mobile dẫn /settings dạng danh sách dọc 4 mục + trang con ?tab= có back, /security & /mcp có back mobile về /settings, desktop giữ modal + nav cột; ADR-128: header 4 trang con dùng chung SettingsSubpageShell — back + tiêu đề + pill + subtitle NGOÀI card, mobile /security & /mcp bỏ card trắng toàn trang; account panel + tab bar mobile dùng chung/derive 1 nguồn — ADR-129; sidebar Minimal Workspace: nền trắng, icon outline, active lavender, groups collapsible, account row gọn và badges chỉ cho việc chờ/sự kiện sắp tới (ADR-241); sidebar 4 nhóm theo label — Credits rời Hồ sơ nghề nghiệp sang nhóm GÓI & THANH TOÁN cuối thanh (kèm mục Nâng cấp /upgrade), desktop + drawer mobile đồng bộ (ADR-257); thứ tự nhóm đổi thành Tổng quan → ỨNG TUYỂN → HỒ SƠ NGHỀ NGHIỆP → GÓI & THANH TOÁN (ADR-294); breadcrumb topbar derive theo nhóm nav "Nhóm / Trang" + placeholder tìm nhanh rút ngắn "Tìm nhanh…" + title email dropdown user menu (ADR-258); menu tài khoản chỉ giữ Credits usage inline + Cài đặt + Đăng xuất, không lặp Kết nối MCP đã có trong Cài đặt (ADR-240); audit fix F-01: mốc layout hợp nhất theo điểm điều hướng lg — ff60f5a)
    ├── 6.10 Redesign toàn diện Studio Velocity theo Stitch asset (US-30, ADR-066)
    ├── 6.12 Marketing pixels GA4 + Meta Pixel + OpenAI Ads — consent-gated (banner 2 tầng kiểu shadcn card theo ADR-203: tầng 1 Đồng ý tất cả/Tùy chỉnh + link Từ chối tất cả parity, tầng 2 popover 2 nhóm Thống kê/Quảng cáo toggle mặc định TẮT; localStorage cvm_consent JSON theo nhóm + migrate legacy granted/denied, load-after-consent), env wrangler vars + flag MARKETING_PIXELS_ENABLED, inject 4 head (Base/Auth/index/privacy), CSP mở script/img/connect/frame cho 3 vendor, /privacy 1.1 (US-47, ADR-190); Google Tag Manager GTM-WFD4LSPK làm tầng tag chính (chỉ production, consent-gated theo nhóm Quảng cáo, dataLayer event sign_up, CSP thêm host Google Ads conversion — ADR-193); pixel cốt lõi GA4/Meta/OpenAI nạp trực tiếp từ code THEO NHÓM đã đồng ý (GA4 = Thống kê; Meta+OpenAI+GTM = Quảng cáo), GTM chỉ tag bổ sung, OpenAI page_viewed + registration_completed (ADR-194); GA4 giữ utm_* khi bỏ query (ADR-195); không chạy pixel trên trang có tham số redirect/token (ADR-196)
    └── 6.16 PWA installable mọi product surface + offline (ADR-320): manifest.webmanifest (start_url /boot — ADR-329, theme #f5f7fb) + PNG icons sinh từ favicon.svg qua sharp (192/512 any + 512 maskable mark 62% + apple-touch 180) + PwaHead.astro inject 7 head Base/Auth/index/pricing/terms/privacy/404 (admin bỏ như MarketingPixels); service worker保守 KHÔNG cache HTML navigation & /api/* (SSR có session) — chỉ /_astro/* + /fonts/* + /icons/* cache-first, offline fallback /offline.html precache; _headers Service-Worker-Allowed + no-cache sw.js; đăng ký SW bỏ localhost; đổi SW/manifest phải bump VERSION (US-57); boot splash graphic khi mở app đã cài (ADR-325): BootSplash.astro (style is:inline tự chứa) chèn sau `<body>` cùng 7 surface — nền trắng app #f5f7fb + quầng indigo nhẹ + ring hairline + katana bolt navy scale-in (nudge quang học) + wordmark, gate display-mode standalone + 1 lần/session (sessionStorage), fade out sau load +500ms (fail-safe 2,5s); boot page tĩnh /boot làm start_url (ADR-329): lấp khoảng trắng cold launch giữa splash OS và HTML SSR — static assets serve tức thì, cùng visual trắng, sessionStorage chặn splash kép rồi location.replace /overview, SW precache /boot + navigation /boot CACHE-FIRST (miss mới ra mạng) + VERSION cvm-v3
└── 7. Quản trị
    ├── 7.1 Console quản trị /admin — stat nền tảng, charts ingest, nguồn job, provider LLM, sync_runs + block AI/ngân sách + thao tác quản trị gần đây + feature flags read-only; đăng nhập quản trị riêng /admin/login; layout riêng AdminLayout (nav nhóm AI + Nhật ký, mobile drawer Sheet) không dùng chung Base, không hiển thị tài khoản user (US-18/US-39, ADR-045/046/047/057/153)
    ├── 7.2 /admin/users — danh sách (trạng thái active/locked + filter + tìm cả user_emails) + chi tiết /admin/users/[id]: METADATA ví (counts 7 loại + % hoàn thiện, không nội dung — privacy-by-default), matches, CV đã tạo, block Thao tác khóa/mở + thu hồi phiên (island UserActions, API guard + audit) (US-18/US-39, ADR-153)
    ├── 7.3 /admin/jobs — kho việc làm: badge màu + icon theo nguồn, trạng thái còn/hết hạn, chip kỹ năng (ADR-051) + ngân sách + remote, lượt match, ngày đăng/cào; lọc nguồn + trạng thái hạn + remote + đã/chưa match + employment_type + category (ADR-181) + tìm kiếm (US-18)
    ├── 7.4 /admin/matches — lượt đối chiếu toàn hệ thống: điểm, provider, người dùng (US-18)
    ├── 7.5 /admin/sync — lịch sử sync_runs: trạng thái, job mới/cào, thời lượng (US-18)
    ├── 7.6 Đăng nhập quản trị /admin/login — email OTP 2 bước (chỉ secret ADMIN_EMAIL nhận mã, email lạ chặn bước 1 — ADR-304; bảng admin_otp_tokens tách users; ADR-300) + passkey WebAuthn (ADR-306: bảng admin_passkeys riêng, nút island chỉ hiện khi có passkey, /admin/security quản lý), cookie cvm_admin HMAC TTL 30 ngày gia hạn trượt (ADR-305) ký tách miền khỏi OAuth state (ADR-204), rate-limit gửi/nhập 5/15p/IP + fail-lock email (US-18, ADR-300, ADR-204)
    ├── 7.7 /admin/sources — sức khỏe nguồn việc làm: tỷ trọng kho, mới 24h/7 ngày, còn hạn, TB kỹ năng/job, sync cuối (US-18, ADR-050)
    ├── 7.8 /admin/jobs/[id] — chi tiết việc làm + gợi ý ứng viên heuristic (overlap kỹ năng, không LLM) + matches AI sẵn có (US-18, ADR-050)
    ├── 7.9 /admin/ai-usage — AI & Chi phí: aggregates từ llm_usage (theo ngày/task/model/trạng thái, token thật vs estimated, top users, lỗi gần đây), ngân sách tháng + giới hạn quota read-only; mọi con số tiền nhãn "ước tính theo bảng giá nội bộ" (US-39, ADR-153)
    ├── 7.10 /admin/audit — nhật ký quản trị admin_audit_logs: lọc action/actor/result/target + phân trang; ghi tại backend cho lock/unlock/revoke-sessions/admin-login, UI chỉ đọc (US-39, ADR-153)
    └── 7.11 /admin/payments — một bảng đối soát gộp giao dịch SePay + đơn mua (ADR-248/249): thống kê; lọc loại giao dịch/trạng thái + tìm theo mã, nội dung, txn, người mua; dòng giao dịch hiện mô tả ngân hàng, tài khoản nhận, người mua app, tiền và thời gian giao dịch; dòng chỉ có đơn ghi rõ chưa có webhook, dùng giờ tạo đơn, chỉ hiện thông tin đơn (US-51, ADR-198/242/245/246/248/249)
└── 8. Gói việc & Thanh toán
    ├── 9.1 Credit AI — hiển thị đơn vị "Job" toàn app (ADR-328; pool chung, ADR-285 supersedes vé việc ADR-197/272): users.match_credits (default 3 — ADR-326; set tường minh ở 2 đường tạo user vì DDL 0021 còn DEFAULT 20 legacy, migration 0026 gộp dồn followup_credits + DROP followup_tickets) — MỌI tính năng AI trừ 1 credit/lần chạy: quét match (first-run free, F19) + mỗi lần sinh mới tailor/roadmap/plan/coach/rescore (consumeCredit atomic trước LLM, refundCredit khi LLM hỏng; tạo lại tốn thêm); cache reuse không tính; hết credit → 429 credits_exhausted + CTA nạp /upgrade (trang /upgrade redesign ADR-311 theo pricing ChatGPT: card action-first — tên gói + badge % tiết kiệm thật → headline → CTA TRÊN giá → giá 38 to "một lần · đã gồm VAT" + đơn giá credit → lợi ích per-feature icon; featured ring + halo tím; chip số dư SSR ở header (ADR-313: chip thay hẳn dòng ngữ cảnh ADR-258 — không trùng lặp, giải thích 1-credit-1-lần-chạy ở tooltip); ADR-312 cảm giác giảm giá quanh giá featured: neo mua-lẻ gạch ngang 247.500đ + chip −20% đỏ + badge tổng tiết kiệm 48.500đ — số động từ packs, không bịa giá gốc); MỌI consume/refund ghi 1 dòng credit_transactions (sổ cái append-only ADR-299 — hiện thực data contract ADR-243: delta/reason/task/related_tx_id liên kết refund-debit/balance_after, grant signup +3 (ADR-326) cùng transaction tạo user, backfill số dư tại migration 0028; ADR-308: đường sinh có job (coach) trừ+gắn debit+ghi sổ MỘT batch tương quan, hoàn qua releaseJob đúng một lần kể cả gọi lặp — không mất credit khi tải lại trang/xoá vị trí giữa chừng) (US-49, ADR-189/285/298/308)
    ├── 9.2 Thanh toán SePay webhook + QR VietQR: orders (mã memo VNH+5, TTL 5 phút ADR-230) + sepay_transactions sổ giao dịch ĐẦY ĐỦ in+out (ADR-199 thay sepay_events) dedup txn — POST /api/webhooks/sepay Apikey timing-safe, STK nhận = allowlist SEPAY_WEBHOOK_ACCOUNTS (thật BIDV + sandbox testmode VPBank 0000000001, ADR-297; fallback SEPAY_WEBHOOK_ACCOUNT ADR-234 → SEPAY_BANK_ACCOUNT, thiếu = fail-closed), đối soát 3 điều kiện (pending + đúng tiền + txn mới), markPaid batch 1 transaction cộng match_credits + ghi ledger topup (ADR-299); payload có status != 1 (không completed) → chỉ ghi sổ không xử lý (ADR-299); sai tiền → mismatch admin duyệt, không khớp mã → để admin; tiền vào STK thật mà không auto-pay → alert email admin ADMIN_ALERT_EMAIL best-effort + console.warn (ADR-299); đơn paid admin hoàn tiền được: POST /api/admin/orders/:id/refund → 'refunded' + trừ lại credit + ledger 'refund', không âm số dư (force = trừ tối đa phần còn lại), audit order_refund (ADR-299) (US-50/US-56, ADR-198/199/298)
    ├── 9.3 Trang /pricing public (outcome-first, MỘT đơn vị "việc", nút mua ẨN chờ duyệt giá BILLING_ENABLED) — CTA mua chỉ là LINK vào /upgrade (ADR-225; /nap-viec → /upgrade ADR-235); tagline bỏ khẩu ngữ marketing theo quy tắc copy ADR-314, 2 gói đối xứng /upgrade (ADR-316) (US-50, ADR-198)
    ├── 9.4 Trang /upgrade (đổi tên từ /nap-viec, ADR-235) chọn gói KIỂU SUBSCRIPTION (private, không ép onboarding, ADR-225→229→230): header tối giản "Nâng cấp gói" h1 32 + DÒNG NGỮ CẢNH số dư SSR từ session user (N việc + M/3 Job AI (ADR-328), đủ nhánh 0 việc/thiếu số liệu, link "Xem Credits" → /credits — ADR-258) + 2 card lớn tự chứa (huy hiệu vé có icon + số vị trí, gói tiết kiệm có badge; headline 20 semibold; giá 32 bold làm điểm nhấn lớn nhất + "đơn giá/việc · thanh toán một lần" + checklist MỘT check icon/màu + CTA "Mua gói" riêng neo đáy — giá trước CTA, gói tiết kiệm CTA filled primary duy nhất, gói cơ bản CTA secondary; đơn giá chính xác đến đồng (ADR-256/279); gói per-job rẻ hơn featured nền tint tím + badge Tiết kiệm %; footer cam kết 3 cột icon — không thuê bao/QR tự xác nhận "khoảng 1 phút"/hoàn tiền 7 ngày) — bấm CTA mở DIALOG XÁC NHẬN mua (ADR-331: PurchaseConfirmDialog — hero vé +N Job → QR + pill 05:00, bảng chi phí 3 dòng + meta "chưa trừ tiền · QR ~1 phút · đơn giữ 5 phút", POST chỉ chạy khi bấm "Tiếp tục thanh toán") rồi POST /api/orders → redirect TRANG CHECKOUT RIÊNG /checkout/:code (SSR getOrderForUser + CheckoutPanel responsive: bỏ header giới thiệu dư, QR là nội dung đầu tiên để dễ thấy; desktop chia vùng QR và chi tiết đơn, mobile xếp dọc flush; số tiền/gói/countdown + tiến trình TTL, thông tin ngân hàng và nút copy; aside min-w-0 giữ thông tin trong vùng đệm; hiệu ứng scan QR + entrance/status feedback, tôn trọng prefers-reduced-motion; nút hủy có dialog minh họa và giải thích rõ đơn hết hạn cần đối soát thủ công (ADR-321); nút "Hủy thanh toán" POST /api/orders/:code/cancel → /upgrade (ADR-232), đơn lạ → 302 /upgrade); poll CheckoutStatus vẫn 4s, giữ phân biệt pending/mismatch/expired/cancelled/refunded; countdown về 0 thì ẩn QR và chuyển ngay sang trạng thái expired, vẫn poll nền tới khi server chốt; state expired = MỘT container visual duy nhất KÉO FULL chiều cao body (flex-1 chain + content-center): nền gradient ấm chính là panel (minh họa đồng hồ kim dừng 5:00 + phiếu chuyển khoản trôi + đồng xu ₫ + sparkle bên trái; pill "QUÁ HẠN 05:00" + H1 + câu dẫn "bạn không mất gì:" + 3 cam kết icon Shield/Banknote/CalendarClock (không trừ tiền-credit · tiền đã chuyển TRƯỚC khi hết hạn vẫn đối soát — không hứa tiền chuyển sau hết hạn · tạo đơn mới bất cứ lúc nào) + hộp mã đơn nét đứt CÓ nút Copy + 2 hướng "Tạo đơn mới"/"Kiểm tra giao dịch" mailto tự điền mã đơn bên phải; mobile xếp dọc nút full-width, lg hai vùng — ADR-323 supersedes hiển thị ADR-322, giữ hành vi countdown→expired + poll nền); đơn `paid` có xác nhận hoàn tất + quyền lợi + biên nhận + CTA /credits, chỉ hiện sau backend xác nhận (ADR-247); TTL đơn 5 PHÚT (ADR-230), KHÔNG còn pending-list — mua lại tự reuse đơn pending cùng gói; ?pack= highlight card (intent /pricing), ?code= redirect 302 checkout; chip "việc" /dashboard click mọi lúc + nút "Nâng cấp" trong lỗi 429 hết vé (helper @/lib/topup, ADR-235) (US-50/US-52, ADR-229/230/247/318/319/321/322/323)
    ├── 9.5 Credit ledger + hoàn tiền + alert đối soát (ADR-299, hiện thực data contract ADR-243): bảng credit_transactions append-only (delta ≠ 0, reason backfill/grant_signup/topup/topup_manual/usage/usage_refund/refund/admin_adjustment, task, reference order, related_tx_id, balance_after, migration 0028 backfill số dư) — topup/topup_manual/refund ghi nguyên tử trong db.batch cùng balance mutation, consume là statement rời best-effort sau UPDATE...RETURNING (lệch phát hiện qua SUM(delta)); admin refund tool /admin/payments (RefundOrderButton lý do bắt buộc); checkout/credits hiển thị trạng thái refunded
    └── 8.5 Trang /credits quản lý credit: balance AI dạng quota visualization + balance vé riêng kiểu ticket; Usage Activity tổng hợp thành công theo task/tháng và cảnh báo rõ không phải debit log; không giả lập event/filter; vé đang mở giữ tiến độ; lịch sử mua là disclosure phụ; inline quota `Credits usage` vẫn ở menu tài khoản (ADR-238/239). Mobile một cột, AI chỉ dùng bar ngang, bỏ status/counter dư trên vé và eyebrow đánh số (ADR-244). `llm_usage` là attempt telemetry, không ánh xạ debit/refund; `followup_tickets` chỉ lưu trạng thái/counter hiện tại. Cần event ledger append-only để có lịch sử debit thật (ADR-243, US-55). Data layer/API giữ nguyên — KHÔNG đổi DB/API/business logic. Trình bày business dashboard (ADR-296, supersede trình bày ADR-227/236/243): số dư "N credit còn lại" + bar phần CÒN so với mức miễn phí (bỏ ring gauge + card tint), card "Cách tính credit" 5/12, usage bảng bar dày theo tính năng có % tổng, lịch sử giao dịch bảng luôn hiển thị (bỏ disclosure) cột phẳng + badge ngữ nghĩa + footer n/3 (ADR-326).
```

## 3. Bảng nút lá ↔ user story ↔ commit feature

| Nút lá | User story | Thuộc feature/commit |
|---|---|---|
| 1.1, 1.2, 1.3 | US-01, US-02 | F1 — CV Ingestion |
| 1.4 | US-03 | F1 — CV Ingestion: quản lý profile /profiles (xem/đặt active/xóa — ADR-253) |
| 1.5 | US-15 (→ US-17, ADR-041), US-45 | F1 — CV Ingestion (onboarding wallet-first; tinh gọn 4 field + auto-match — ADR-188) |
| 1.6 | US-16 (→ US-17, ADR-041) | F1 — CV Ingestion (redirect /profile → /wallet) |
| 1.7 | US-17 | F1 — CV Ingestion (ví hồ sơ, ADR-041) |
| 1.8 | US-23 | F1 — CV Ingestion (nhập CV vào ví, ADR-049) |
| 1.9 | US-24 | F1 — CV Ingestion (ví tài liệu gốc, ADR-056) |
| 1.10 | US-25 | F1 — CV Ingestion (xác nhận kỹ năng + cảnh báo hạn, ADR-056) |
| 2.1, 2.2, 2.3, 2.4 | US-04 (admin/ops) | F2 — Job Ingestion |
| 2.5, 2.6 | US-05, US-48 | F2 — Job Ingestion (sửa text RemoteOK + endpoint dọn data cũ — ADR-191) |
| 3.1, 3.2 | US-06, US-45, US-46 | F3 — Matching (prefilter theo loại hình + prompt hồ sơ sơ lược — ADR-188; credit miễn phí 3 lượt — ADR-189/326) |
| 3.3 | US-07, US-20 | F3 — Matching (band 70 + readiness gate ADR-044; layout ADR-074) |
| 3.4 | US-22 | F3 — Matching (batch tailor, ADR-044) |
| 3.5 | US-28 | F3 — Matching (MCP server, ADR-064) |
| 3.6 | US-32 | F3 — Matching (hành trình ứng tuyển: 3 trang Việc làm/Theo dõi/Lịch (đổi tên hiển thị 2026-10-31 từ Quyết định/Tiến độ) + badge nav, ADR-080) |
| 3.7 | US-33 | F3 — Matching (dialog Chi tiết ứng tuyển trên thẻ trang Theo dõi: chuẩn bị AI + CV in ngay, ADR-087) |
| 3.8 | US-34 | F3 — Matching (MCP OAuth 2.1 connector: AS trên app, DCR/PKCE/refresh, ADR-089; one-click deep link từng nền tảng + xác minh qua token OAuth — ADR-164, US-41) |
| 3.9 | US-35 | F3 — Matching (lộ trình ứng tuyển AI stepper + Đậu/Rớt + link Board↔Lịch; trang full-page ADR-096) |
| 3.10 | US-36 | F3 — Matching (MCP tool ghi ví: wallet:write chỉ THÊM + get_wallet có id, ADR-099) |
| 3.11 | US-40 | F3 — Matching (chiến lược phỏng vấn AI theo từng vòng của quy trình công ty đích, ADR-163) |
| 3.12 | US-58 | F3 — Matching (đặt lịch từ vòng coach + link Google Calendar template, ADR-324) |
| 4.1, 4.2 | US-08 | F4 — Gap & Roadmap |
| 4.3 | US-09 | F4 — Gap & Roadmap |
| 5.1, 5.2 | US-10 | F5 — Tailored CV & Export |
| 5.3 | US-11 | F5 — Tailored CV & Export |
| 7.1 | US-18 | F7 — Admin console (ADR-045) |
| 7.2, 7.3, 7.4, 7.5 | US-18 | F7 — Admin console: trang danh sách (ADR-045) |
| 7.6 | US-18 | F7 — Admin console: đăng nhập quản trị riêng (ADR-046) |
| 7.9, 7.10 | US-39 | F7 — Admin console v2: AI usage + audit log + khóa/mở user (ADR-153) |
| 7.11 | US-51 | F7 — Admin console: thanh toán & đối soát SePay (ADR-198) |
| 8.1 | US-49 | F8b — Gói việc & Thanh toán: vé việc (ADR-197) |
| 8.2, 8.3 | US-50 | F8b — Gói việc & Thanh toán: SePay + VietQR + /pricing (ADR-198) |
| 8.4 | US-50, US-52 | F8b — Gói việc & Thanh toán: /upgrade chọn gói subscription + /checkout/:code trang riêng (ADR-229; /nap-viec → /upgrade ADR-235) |
| 8.5 | US-55 | F8b — Gói việc & Thanh toán: /credits thống kê lượt dùng (ADR-224; trình bày business ADR-296) |
| 9.5 | US-56 | F9 — Credit ledger + hoàn tiền đơn + alert đối soát (ADR-299) |
| 6.1, 6.2, 6.3 | US-00 (nền tảng, không phải story user cuối) | Bước 1 — Scaffold |
| 6.5 | US-12 | Auth đa provider — ADR-016; passwordless email OTP — ADR-293 |
| 6.4 | US-13 (ops) | Bước 8 — CI/CD |
| 6.6 | US-14 | Bước 9 — Redesign UI/UX |
| 6.7 | US-26 | F6 — Nền tảng UI: restyle Stitch design system (ADR-061) |
| 6.8 | US-27, US-37, US-38 | F6 — Nền tảng UI: trang Bảo mật riêng /security (ADR-062; panel dùng chung với modal — ADR-115; Passkey redesign — ADR-117; vỏ mockup /mcp + bỏ mục menu user — ADR-125) |
| 6.9 | US-29, US-37, US-38 | F6 — Nền tảng UI: trang /settings + sidebar nhóm gập/mở, tìm nhanh, Ctrl+B (ADR-065; shell navbar supersede ADR-066; modal Cài đặt cấp 2 Bảo mật — ADR-115; mobile full-screen — ADR-117) |
| 6.10 | US-30 | F6 — Nền tảng UI: redesign toàn diện Studio Velocity — sidebar toàn chiều cao ADR-065 khôi phục (ADR-066/067/069), Minimal Workspace restyle (ADR-241), Be Vietnam Pro, indigo/emerald; font một-nhất Be Vietnam Pro toàn project bỏ mono/serif (ADR-221 supersedes quy tắc font ADR-066/067); dashboard tách 3 trang Ứng tuyển + badge nav (ADR-080 supersedes layout ADR-074/075, view-switcher ADR-079); /pipeline ĐÃ BỎ (ADR-080) |
| 6.11 | US-31 | F6 — Nền tảng UI: landing standalone tại "/" + Tổng quan /overview (ADR-072; UI dựng lại Modern Minimal SaaS 2 cột 60/40 + bỏ nền lưới toàn trang — ADR-116; landing EDITORIAL theo mockup Figma: kem #F4F1EC — ADR-177, supersedes composition dashboard ADR-152; font một-nhất Be Vietnam Pro — ADR-221; hero WORKFLOW-FIRST ADR-184: hành trình 5 chặng tin tuyển dụng → thư mời làm nhân vật chính — job card fit 87/100 → gap/lộ trình → tờ CV trắng thu nhỏ làm chặng phụ → phỏng vấn → tem thư mời, #quy-trinh lên vị trí 02 mở 5 bước, #mau-cv hạ 03; journey thành Interactive Journey Timeline ADR-187 — brand card "Việc Nhanh AI" làm hub trung tâm giữa 01 và 05 (mở thì ẩn brand, chỉ còn điều khiển thu gọn), bấm card unfold 02·03·04 stagger CSS thuần) |; Overview Career Mission Control ADR-255 (thay ADR-221): 4 KPI stat cards (Ví, Match, Kanban, Credits), featured job match #1 sâu + top 2-5 matches + pipeline funnel, checklist 7 nhóm giấy tờ, lịch phỏng vấn/deadline và recent activity |; Trang 404 POSTER tối giản (ADR-301, supersede chrome ADR-298): không header/footer/sidebar — số 404 khổng lồ, chữ số 0 là tờ CV đóng dấu "KHÔNG TÌM THẤY" (NotFoundScene HTML/CSS thuần + cqw), h1 "Không tìm thấy trang này" (ADR-302 bỏ chơi chữ "nghỉ việc") + 1 dòng + đúng 1 nút thích ứng session (ADR-303 bỏ link phụ) |
| 6.12 | US-47 | F6 — Nền tảng: marketing pixels GA4/Meta/OpenAI consent-gated + CSP mở rộng (ADR-190); GTM container làm tầng tag (ADR-193); banner 2 tầng + consent theo nhóm (ADR-203) |
| 6.13 | US-52 | F6 — Nền tảng: công bố kênh liên hệ pháp lý support@viecnhanhai.com — /privacy mục 1 + footer 3 trang công khai (ADR-205) |
| 6.14 | US-53 | F6 — Nền tảng: xoá tài khoản tự phục vụ DELETE /api/account + DeleteAccountSection (ADR-206) |
| 6.15 | US-54 | F6 — Nền tảng: trang Điều khoản sử dụng /terms + đồng ý 2 văn bản lúc đăng ký (ADR-207) |
| 6.16 | US-57 | F6 — Nền tảng: PWA installable + service worker offline保守, không cache HTML/API (ADR-320) + boot splash graphic standalone (ADR-325) |
| 6.17 | US-60 | F6 — Nền tảng UI: Skeleton primitive port motion.dev (ADR-334) — bone khớp hình học content (children tàng hình), shimmer sweep compositor-only, handoff SkeletonReveal (wipe) / SkeletonResolveList+Row (stagger, zero CLS) |

## F9 — Career Intelligence & Compensation (ADR-134→148)
> *(CODE-006, audit run-4: đánh lại số từ F8/8.x — tránh trùng nhánh 8 "Gói việc & Thanh toán" trong tree và mermaid)*

```
F9 Career Intelligence & Compensation Engine
├── 9.1 Taxonomy 1 bảng tự tham chiếu + skill catalog (ADR-135/136 — Phase 1 ✅)
├── 9.2 Evidence links + verification (ADR-137 — Phase 1 ✅)
├── 9.3 User occupation contexts (ADR-134 — Phase 1 ✅)
├── 9.4 Level-aware matching thin slice (ADR-148 — Phase 1.5 ✅)
├── 9.5 Assessment engine: runs + calculators (ADR-138/139 — Phase 2 ✅)
├── 9.6 Market intelligence: sources→observations→snapshots (ADR-140/141 — Phase 3)
└── 9.7 Compensation: employee + freelance (ADR-142/143 — Phase 4/5)
```
