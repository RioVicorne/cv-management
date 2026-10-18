# CV-Match — User Stories

> Suy ra từ các nút lá của `docs/fdd.md`. Format: *Là [ai], tôi muốn [làm gì], để [giá trị]* + acceptance criteria (AC).
> Hành vi LLM nhấn mạnh xuyên suốt: **không bịa thông tin** — chỉ dùng dữ liệu có trong CV/job.

## US-00 — Nền tảng (FDD 6.1, 6.2, 6.3)
**Là** maintainer, **tôi muốn** hạ tầng IaC 2 môi trường (staging/production) với D1 + R2 + secrets được cấu hình bằng wrangler, **để** deploy lặp lại được và tách biệt môi trường.

AC:
- [ ] `wrangler.jsonc` khai báo `env.staging` và `env.production`, mỗi env có worker name, D1 database, R2 bucket riêng.
- [ ] `wrangler.ingest.jsonc` khai báo cron worker với 2 env tương ứng.
- [ ] Migrations D1 nằm trong `migrations/`, apply được theo env.
- [ ] Secrets không bao giờ nằm trong repo; có file `.dev.vars.example` liệt kê tên secret.

## US-01 — Upload CV (FDD 1.1–1.3)
**Là** người tìm việc, **tôi muốn** tải lên CV của mình (PDF, DOCX hoặc dán văn bản), **để** hệ thống hiểu được kỹ năng và kinh nghiệm của tôi.

> ⚠️ **ADR-028:** UI upload tại `/upload` đã bị bỏ. Story này hiện chỉ còn đúng ở tầng API (`POST /api/cv`, parsers, R2); lối tạo hồ sơ chính trong UI là form onboarding (US-15).

AC:
- [ ] Chấp nhận file PDF/DOCX ≤ 10MB và văn bản dán trực tiếp.
- [ ] File gốc lưu vào R2; text parse từ PDF (unpdf) hoặc DOCX (mammoth).
- [ ] LLM trích xuất structured profile (họ tên, liên hệ, kỹ năng, kinh nghiệm, học vấn, dự án, chứng chỉ) bằng zod schema; lưu vào D1 khóa theo `user_id`.
- [ ] Trích xuất thất bại → hiện lỗi rõ ràng, cho phép sửa tay.

## US-02 — Kiểm tra & chỉnh profile sau trích xuất (FDD 1.3)
**Là** người tìm việc, **tôi muốn** xem lại thông tin hệ thống trích xuất từ CV, **để** đảm bảo không có sai sót trước khi matching.

AC:
- [ ] Hiển thị profile dạng form có thể chỉnh sửa, lưu lại vào D1.
- [ ] Raw text gốc xem được để đối chiếu.

## US-03 — Quản lý profile (FDD 1.4)
**Là** người tìm việc, **tôi muốn** có nhiều CV/profile và xóa profile không dùng, **để** ứng tuyển theo nhiều hướng khác nhau.

AC:
- [ ] Danh sách profile của user; chọn profile active cho matching.
- [ ] Xóa profile → xóa cả matches liên quan; file CV trong R2 cũng bị xóa.

## US-04 — Thu thập job từ nguồn public (FDD 2.1–2.4)
**Là** admin/ops, **tôi muốn** hệ thống tự động thu thập job từ Freelancer.com (API), vLance (crawler best-effort), RemoteOK/Remotive (API public) và import thủ công JSON/CSV, **để** dữ liệu việc làm luôn mới.

AC:
- [ ] Mỗi nguồn là 1 adapter cài interface chung `fetchJobs(): NormalizedJob[]`.
- [ ] Adapter lỗi (timeout/bị chặn) → ghi log, các nguồn khác vẫn chạy.
- [ ] vLance crawler tôn trọng robots.txt, có rate limit, backoff.
- [ ] Import thủ công nhận JSON/CSV đúng schema mẫu, báo lỗi dòng không hợp lệ.

## US-05 — Đồng bộ & làm sạch dữ liệu job (FDD 2.5–2.6)
**Là** admin/ops, **tôi muốn** job được chuẩn hóa (title, skills, budget, URL, nguồn, ngày đăng), khử trùng lặp và đồng bộ định kỳ bằng cron, **để** matching luôn chạy trên dữ liệu sạch.

AC:
- [ ] Dedupe theo `(source, external_id)`; job cũ hơn N ngày tự ẩn/hết hạn.
- [ ] Cron trigger chạy mỗi 6h per env; cũng có endpoint `POST /api/jobs/sync` (bảo vệ bằng `INGEST_TOKEN`) để chạy tay.
- [ ] Nút "Làm mới" trên `/jobs` chỉ reload danh sách từ D1 (view-refresh thuần, ADR-035 supersedes ADR-031) — user không thể kích hoạt fetch nguồn ngoài; ingest chỉ qua cron 6h hoặc `POST /api/jobs/sync` (`INGEST_TOKEN`, ops).
- [ ] Mô tả job lưu rút gọn (giới hạn an toàn cho D1 ~1MB/row).

## US-06 — Chạy matching (FDD 3.1–3.2)
**Là** người tìm việc, **tôi muốn** nhấn một nút để hệ thống đối chiếu profile của tôi với các job đang có, **để** biết mình phù hợp với vị trí nào nhất.

AC:
- [ ] Prefilter SQL chọn top-N job ứng viên (keyword/skills) trước khi gọi LLM.
- [ ] LLM chấm từng cặp: score 0–100, matched_skills, missing_skills, lý do ngắn — theo zod schema, lỗi parse thì retry 1 lần.
- [ ] Kết quả lưu bảng `matches`, có thời điểm tạo; chạy lại không tạo trùng cho cùng (profile, job) chưa cũ.
- [ ] Giới hạn số job mỗi lần chạy để kiểm soát chi phí LLM.

## US-07 — Xem kết quả match (FDD 3.3)
**Là** người tìm việc, **tôi muốn** xem danh sách job sắp theo độ phù hợp với điểm số và lý do, **để** ưu tiên ứng tuyển đúng chỗ.

AC:
- [ ] Dashboard hiển thị: điểm, tên job, nguồn, budget, matched/missing skills.
- [ ] Sắp theo score giảm dần; lọc theo nguồn và khoảng điểm.

## US-08 — Phân tích khoảng trống kỹ năng (FDD 4.1–4.2)
**Là** người tìm việc, **tôi muốn** biết chính xác mình thiếu gì so với một vị trí và cần học gì, **để** có kế hoạch nâng cấp bản thân.

AC:
- [ ] Từ match, LLM sinh lộ trình học: từng bước, kỹ năng mục tiêu, tài nguyên gợi ý (khóa/docs chính thức), thời gian ước tính.
- [ ] Lộ trình lưu bảng `roadmaps`, sinh lại được; phân biệt rõ kỹ năng "bắt buộc" vs "nên có" theo JD.

## US-09 — Xem lộ trình học (FDD 4.3)
**Là** người tìm việc, **tôi muốn** xem lộ trình học dạng checklist theo từng vị trí, **để** theo dõi tiến độ của mình.

AC:
- [ ] Hiển thị từng bước với thời gian ước tính và tổng thời gian.
- [ ] Tick hoàn thành từng bước (lưu local hoặc D1).

## US-10 — Tạo CV tối ưu theo vị trí (FDD 5.1–5.2)
**Là** người tìm việc, **tôi muốn** hệ thống viết lại CV của tôi nhấn mạnh kỹ năng/kinh nghiệm phù hợp với một vị trí cụ thể, **để** tăng cơ hội được chọn.

AC:
- [ ] CV viết lại chỉ dùng sự thật có trong profile (không thêm kỹ năng/kinh nghiệm bịa; thiếu gì hiển thị ở phần gap, không che giấu).
- [ ] Chèn từ khóa quan trọng của JD một cách tự nhiên.
- [ ] Render template A4 print-CSS, xem trước được, có ≥ 1 template lựa chọn.

## US-11 — Xuất CV ra PDF (FDD 5.3)
**Là** người tìm việc, **tôi muốn** tải CV đã tối ưu về máy dạng PDF, **để** gửi ứng tuyển.

AC:
- [ ] MVP: nút In/Lưu PDF dùng print dialog của trình duyệt (layout không vỡ khi in).
- [ ] Tiếng Việt hiển thị đúng dấu; không bị cắt trang.

## US-12 — Đăng nhập Google, GitHub hoặc email (FDD 6.5, ADR-016/017/030)
**Là** người dùng, **tôi muốn** chọn Google, GitHub hoặc email/password để đăng nhập, **để** truy cập hồ sơ và giữ dữ liệu giữa các phiên.

AC:
- [ ] `/login` mở thẳng form email/password; bên dưới có nút icon Google và GitHub. Callback OAuth kiểm tra state, lưu identity, tạo session D1 và cookie httpOnly. Trên mobile view: ẩn banner tiếp thị, không bọc trong card, chỉ hiển thị form đăng nhập gọn gàng.
- [ ] Email/password được hash bằng PBKDF2-HMAC-SHA256; tài khoản phải xác minh email trước đăng nhập.
- [ ] Email xác minh và đặt lại mật khẩu dùng token một lần, hết hạn, chỉ lưu hash; email gửi qua Resend.
- [ ] Provider chỉ tự liên kết với user có cùng email đã xác minh; không cho đăng nhập email chưa xác minh.
- [ ] Route private (dashboard, cv, profile, profiles) redirect về login nếu chưa đăng nhập; logout xóa session.
- [ ] Google và GitHub redirect URI cấu hình riêng cho staging và production.
- [ ] Người dùng có mật khẩu đổi được mật khẩu tại `/profile` (mục Bảo mật): bắt buộc mật khẩu hiện tại, mật khẩu mới 12–128 ký tự và khác mật khẩu cũ; thành công thì mọi session khác bị thu hồi, session hiện tại giữ nguyên (ADR-034). Tài khoản Google/GitHub không có mật khẩu không thấy form.

## US-13 — Deploy CI/CD (FDD 6.4)
**Là** maintainer, **tôi muốn** CI/CD tự build + test trên PR, deploy staging khi merge main và production khi được duyệt tay, **để** phát hành an toàn.

AC:
- [ ] GitHub Actions: PR → install + build + test.
- [ ] Merge main → deploy `--env staging` + apply D1 migrations staging.
- [ ] Production deploy cần duyệt tay (environment protection).

## US-14 — Redesign UI/UX toàn diện: Theme Đen Trắng kỹ thuật & Tối ưu hóa layout (FDD 6.6)
**Là** người tìm việc, **tôi muốn** giao diện hiện đại, chuyên nghiệp, phong cách đơn sắc đen/trắng kỹ thuật, loại bỏ AI Slop và tối ưu hóa bố cục, **để** tìm kiếm việc làm và theo dõi lộ trình kỹ năng tập trung, tiện lợi nhất.

AC:
- [ ] Bộ token OKLCH đơn sắc đen/trắng độ tương phản cao, typography Geist, dứt điểm loại bỏ mọi gradient chuyển màu tím/indigo, radial blur, ping animation thừa thãi.
- [ ] Nút `ThemeToggle` chuyển đổi Dark/Light mode tức thì, lưu `localStorage` và chống giật nhấp nháy trên SSR.
- [ ] Landing page (`/`) thiết kế theo phong cách technical precision, có bảng mô phỏng Terminal/Inspector luồng đối chiếu và ma trận sàn dữ liệu thời gian thực.
- [ ] Trang việc làm (`/jobs`) có tìm kiếm, lọc nguồn đơn sắc và danh sách tin responsive dạng card bo tròn; lương & kỹ năng dễ quét.
- [ ] Trang chi tiết việc làm (`/jobs/[id]`) tối ưu bố cục 2 cột trên desktop (`lg:grid-cols-12`): cột trái hiển thị JD đầy đủ, cột phải ghim cố định (sticky sidebar) hiển thị fit score, phân tích kỹ năng, nút tạo CV và checklist lộ trình học `Roadmap.tsx` (lưu tiến độ vào localStorage).
- [ ] Dashboard (`/dashboard`) hiển thị thẻ hồ sơ mặc định, 4 card chỉ số KPI dạng số mono khổ lớn, bộ lọc linh hoạt và thẻ việc làm phù hợp kèm điểm fit tương phản cao.
- [ ] Quản lý CV (`/profiles`) tinh gọn, nổi bật trạng thái CV chính; xem và in CV (`/cv/[id]`) giữ nguyên chuẩn in ấn A4.
- [ ] Menu responsive: desktop hiển thị inline các liên kết Home/việc làm/dashboard/CV của tôi ở giữa header, không nằm trong card nhóm; desktop và mobile/tablet dùng pill nền tương phản cho trang hiện tại; mobile/tablet đặt các liên kết trong thanh cố định dưới màn hình, chừa safe area và khoảng trống cho nội dung, đồng thời dành `MobileNav` dạng sheet drawer cho tải CV, thông tin tài khoản, icon đăng xuất màu đỏ và xác nhận trước khi thoát; desktop có nút đổi giao diện và dropdown tài khoản hiển thị tên/email, tải CV và đăng xuất.

## US-15 — Onboarding: điền hồ sơ thủ công khi tạo tài khoản (FDD 1.5) — SUPERSEDED bởi US-17 (ADR-041)

> **Superseded 2026-10-18 (ADR-041):** wizard 4 bước và `/onboarding` đã retire — onboarding giờ là wallet-first tại `/wallet` (điền Hồ sơ cơ bản, tối thiểu họ tên; các mục khác thêm dần). Nội dung dưới đây giữ làm lịch sử.
**Là** người tìm việc mới đăng ký, **tôi muốn** được hướng dẫn điền form thông tin cá nhân và nghề nghiệp (họ tên, ngày sinh, địa chỉ, GitHub, kinh nghiệm, kỹ năng...) ngay sau khi tạo tài khoản, **để** hệ thống có hồ sơ chạy matching/gợi ý lộ trình/tối ưu CV mà tôi không cần có sẵn file CV.

AC:
- [ ] User mới tạo tài khoản (Google, GitHub hoặc email) lần đầu (cờ `users.onboarded = 0`, migration 0003) bị redirect tới `/onboarding`; mọi trang riêng tư (`/dashboard`, `/cv/`, `/profile`, `/profiles`) đều bị middleware đẩy về `/onboarding?next=<path>` cho tới khi điền xong hoặc bấm "Bỏ qua".
- [ ] Form onboarding là wizard 4 bước: (1) Thông tin cá nhân — họ tên\*, ngày sinh, địa chỉ, SĐT, email (prefill từ Google), GitHub, website; (2) Nghề nghiệp — headline, giới thiệu, kỹ năng; (3) Kinh nghiệm làm việc + học vấn (thêm/xóa nhiều mục); (4) Dự án, chứng chỉ, ngoại ngữ. Đăng nhập bằng GitHub prefill thêm GitHub URL, website và địa chỉ từ metadata provider (ADR-040).
- [ ] Bấm "Hoàn tất" → POST `/api/onboarding` validate bằng `cvProfileSchema` (có thêm `dateOfBirth`, `githubUrl`) → tạo row `profiles` (`file_key` NULL, `file_name` = "Hồ sơ cá nhân — <Tên>", `raw_text` sinh từ `profileToText`) → thành `active_profile_id` + `onboarded = 1` trong một batch D1.
- [ ] Sau khi hoàn tất, user được về `/dashboard?welcome=1` — dashboard tự chạy matching đầu tiên (gỡ param trước khi click để tránh lặp); user bấm "Bỏ qua" thì về dashboard bình thường, không tự chạy matching.
- [ ] Hồ sơ onboarding được matching/roadmap/tailoring dùng trực tiếp (cả ba chỉ đọc `structured_json`); hiển thị đúng trên `/dashboard` và `/profiles` (không hiện nhãn "Văn bản dán trực tiếp").
- [ ] User đã onboarded vào lại `/onboarding` bị redirect về `/dashboard`; user cũ (backfill `onboarded = 1`) không bị hỏi onboarding.


## US-16 — Thông tin cá nhân: xem & sửa hồ sơ đã điền lúc onboarding (FDD 1.6) — SUPERSEDED bởi US-17 (ADR-041)

> **Superseded 2026-10-18 (ADR-041):** `/profile` giờ redirect sang `/wallet`; xem/sửa từng loại thông tin thực hiện tại Ví hồ sơ (`/wallet`, `/wallet/[slug]`). Phần Bảo mật (đổi mật khẩu) dời vào cuối trang `/wallet`. Nội dung dưới đây giữ làm lịch sử.
**Là** người dùng đã thiết lập tài khoản, **tôi muốn** mở mục "Thông tin cá nhân" trong menu tài khoản để xem lại toàn bộ thông tin đã điền lúc onboarding và chỉnh sửa tại chỗ, **để** matching/lộ trình/CV tối ưu luôn dùng dữ liệu cập nhật nhất mà tôi không cần tạo lại hồ sơ.

AC:
- [ ] Menu tài khoản (dropdown desktop `UserNav` + sheet mobile `MobileNav`) có mục "Thông tin cá nhân" → `/profile`; route được middleware bảo vệ (đăng nhập bắt buộc, chưa onboarding bị đẩy sang `/onboarding`).
- [ ] `/profile` hiển thị read-only 4 section: Cá nhân (họ tên, ngày sinh, địa chỉ, SĐT, email liên hệ, GitHub, website), Nghề nghiệp (headline, giới thiệu, kỹ năng dạng badge), Kinh nghiệm & Học vấn, Dự án · Chứng chỉ · Ngoại ngữ; giá trị trống hiển thị "—"; kèm timestamp "Cập nhật" và ghi chú email Google là do Google quản lý.
- [ ] Bấm "Chỉnh sửa" → mở lại wizard onboarding 4 bước ở `mode="edit"` điền sẵn từ active profile (`profileToDraft`); ở **mọi bước** đều có nút "Lưu thay đổi" + "Huỷ", bấm thẳng vào thanh bước để nhảy tới mục cần sửa.
- [ ] "Lưu thay đổi" → `PATCH /api/cv/[id]` validate `cvProfileSchema`, sinh lại cả `structured_json` lẫn `raw_text` (`profileToText`); `file_name` chỉ đổi khi `file_key` NULL và tên đang theo mẫu "Hồ sơ cá nhân — …". Thành công → toast + reload về view read-only.
- [ ] Họ tên bắt buộc: lưu khi rỗng → nhảy về bước 1 kèm thông báo lỗi; "Huỷ" không lưu gì và trở lại view.
- [ ] Chưa có hồ sơ (đã từng "Bỏ qua" onboarding): `/profile` hiển thị empty state với nút "Nhập thông tin thủ công" mở wizard create mode tại trang (`next="/profile"`); hoàn tất tạo profile mới, `active_profile_id` được trỏ (COALESCE) và trang reload hiển thị hồ sơ.
- [ ] Việc sửa chỉ ảnh hưởng profile active; các profile khác trong `/profiles` không bị đụng tới.

## US-17 — Ví hồ sơ: tích hợp từng loại thông tin như giấy tờ trong ví (FDD 1.7, ADR-041)
**Là** người tìm việc, **tôi muốn** một trang "Ví hồ sơ" nơi tôi thêm/sửa/xóa từng loại thông tin (thông tin cơ bản, kinh nghiệm, học vấn, chứng chỉ, kỹ năng, ngoại ngữ, dự án) như những tờ giấy tờ xếp chồng trong ví, **để** tôi tích hợp hồ sơ dần dần mà matching/lộ trình/CV tối ưu luôn dùng dữ liệu mới nhất.

AC:
- [ ] Bảng `wallet_items` (migration 0006) lưu từng mục theo `kind`; dữ liệu active profile hiện có được backfill thành các mục ví; `basic_info` là mục đơn (1 row/user).
- [ ] Sau mỗi thêm/sửa/xóa, service sinh lại `structured_json` + `raw_text` của active profile từ ví (write-through) — matching/roadmap/tailoring không đổi; user chưa có active profile lưu mục đầu tiên → tự tạo "Hồ sơ hiện hành" + `onboarded = 1`.
- [ ] `POST /api/wallet/items`, `PATCH/DELETE /api/wallet/items/[id]` theo envelope + Origin check của ADR-037; chỉ chủ sở hữu sửa/xóa được mục của mình; `basic_info` không xóa được.
- [ ] Trang `/wallet` layout một cột "xấp giấy tờ": các loại thông tin full-width phân tách bằng hairline, số thứ tự mono, KHÔNG grid, KHÔNG Card; header hiển thị mức hoàn thiện (n/7 loại đã có thông tin) và thời điểm cập nhật.
- [ ] Trang `/wallet/[kind]` liệt kê các mục của một loại, thêm/sửa bằng form inline ngay tại chỗ, xóa có xác nhận; kỹ năng thao tác dạng chip.
- [ ] Khu "Tài liệu" trong ví: danh sách CV tối ưu đã tạo (tên job + điểm match, link `/cv/[id]`) và CV gốc (tên file + ngày, nếu có file R2).
- [ ] Nav "CV của tôi" đổi thành "Ví hồ sơ" trỏ `/wallet`; `/profile` redirect sang `/wallet`.
- [ ] Onboarding (thay US-15): user mới vào `/wallet`, điền thẻ thông tin cơ bản (tối thiểu họ tên; prefill Google/GitHub theo ADR-040), các thẻ khác thêm dần tùy chọn — không còn wizard 4 bước.
