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
- [ ] Danh sách profile của user tại `/profiles` theo Modern Minimal SaaS (ADR-253, thay thế folio legacy): thẻ CV chính sáng viền tím + badge đang kích hoạt, hiển thị số việc đã match và điểm cao nhất, danh sách các bản khác có nút 1-click đặt làm CV chính.
- [ ] Xóa profile an toàn 2 bước → xóa cả matches liên quan; file CV trong R2 cũng bị xóa.

## US-04 — Thu thập job từ nguồn public (FDD 2.1–2.4) — ops-only từ ADR-044 (không còn UI user)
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
- [ ] ~~Nút "Làm mới" trên `/jobs` chỉ reload danh sách từ D1 (ADR-035 supersedes ADR-031)~~ — gỡ hẳn khỏi UI theo ADR-044; ingest chỉ qua cron 6h hoặc `POST /api/jobs/sync` (`INGEST_TOKEN`, ops).
- [ ] Mô tả job lưu rút gọn (giới hạn an toàn cho D1 ~1MB/row).
- [ ] Skills mỗi job = tag nguồn + kỹ năng bóc từ JD bằng từ điển (ADR-051) — không tốn LLM, sync sau tự làm giàu job cũ.
- [ ] Mỗi job có `employment_type` (freelance/full_time/contract/part_time) + `category` (11 bucket) — ADR-181: remotive map thẳng job_type/category API, remoteok đoán từ title/tags, freelancer/vlance = freelance, manual không điền → full_time; upsert COALESCE không ghi đè backfill bằng NULL; backfill idempotent trong migration 0020.

## US-06 — Chạy matching (FDD 3.1–3.2)
**Là** người tìm việc, **tôi muốn** nhấn một nút để hệ thống đối chiếu profile của tôi với các job đang có, **để** biết mình phù hợp với vị trí nào nhất.

AC:
- [ ] Prefilter SQL chọn top-N job ứng viên (keyword/skills) trước khi gọi LLM.
- [ ] LLM chấm từng cặp: score 0–100, matched_skills, missing_skills, lý do ngắn — theo zod schema, lỗi parse thì retry 1 lần.
- [ ] Kết quả lưu bảng `matches`, có thời điểm tạo; chạy lại không tạo trùng cho cùng (profile, job) chưa cũ.
- [ ] Giới hạn số job mỗi lần chạy để kiểm soát chi phí LLM.
- [ ] Dashboard trình bày section “Quyết định ứng tuyển” theo thứ bậc hồ sơ → ba chỉ số → vùng hành động matching; lượt AI, vé việc, lần đối chiếu gần nhất và CTA nằm cạnh nhau trong vùng hành động (ADR-266).
- [ ] Khi bấm "Tìm việc mới", loading pane minh họa thay danh sách đến khi xong; lỗi thì danh sách hiện lại, animation tôn trọng `prefers-reduced-motion` (ADR-263).
- [ ] Bấm chủ động "Tìm việc mới" mở dialog xác nhận minh họa nêu rõ: so khớp tới 10 việc, tốn 1 lượt AI (kèm số lượt còn lại, hoàn nếu không chấm được việc mới), ~30–60 giây; xác nhận mới chạy, hủy/Esc/bấm nền thì đóng; auto-run (onboarding/đúng thời điểm) không qua dialog (ADR-281).

## US-07 — Xem kết quả match (FDD 3.3)
**Là** người tìm việc, **tôi muốn** xem danh sách job sắp theo độ phù hợp với điểm số và lý do, **để** ưu tiên ứng tuyển đúng chỗ.

AC:
- [ ] Dashboard hiển thị: điểm, tên job, công ty, budget, matched/missing skills.
- [ ] (ADR-213) Mọi route gọi LLM đều guardLlmBudget (9/9); extract ghi usage cả nhánh fail; chatJson extract truyền task/userId (model đúng var); ingest cap 50k ký tự trước markdown-lite + regex tag `[^<>]`+`\b` (audit run-2 F11/F27/F28/F29).
- [ ] Sắp theo score giảm dần; nhóm Tabs Tất cả / Đủ apply (≥ 70) / Cần bổ sung (< 70) + tìm kiếm từ khóa (ADR-044).
- [ ] (ADR-074) Layout 2 vùng: "Cơ hội sẵn sàng" (featured cards, ≥ 70) + "Cần bổ sung" (ledger rows đánh số) + rail pipeline sticky; số đếm animate bằng CountingNumber (animate-ui), reveal stagger tôn trọng reduced-motion.
- [ ] (ADR-044) Không hiển thị nguồn cào ở bất kỳ đâu trên UI user; `/jobs/[id]` là trang riêng tư "Chi tiết đối chiếu & lộ trình học".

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
- [ ] `POST /api/tailor` rate limit `llm-tailor` 10 lượt/15 phút/user (tier premium trả phí — ADR-054); vượt → 429 `rate_limited`.

## US-11 — Xuất CV ra PDF (FDD 5.3)
**Là** người tìm việc, **tôi muốn** tải CV đã tối ưu về máy dạng PDF, **để** gửi ứng tuyển.

AC:
- [ ] MVP: nút In/Lưu PDF dùng print dialog của trình duyệt (layout không vỡ khi in).
- [ ] Tiếng Việt hiển thị đúng dấu; không bị cắt trang.

## US-12 — Đăng nhập Google, GitHub hoặc email (FDD 6.5, ADR-016/017; passwordless email OTP — ADR-293 supersedes ADR-030/034/200/208 + phần forgot/reset ADR-186; UI redesign ADR-154)
**Là** người dùng, **tôi muốn** chọn Google, GitHub hoặc email (mã OTP) để đăng nhập, **để** truy cập hồ sơ và giữ dữ liệu giữa các phiên.

AC:
- [ ] `/login` mở thẳng form email; bên dưới có nút Google, GitHub và Passkey. Callback OAuth kiểm tra state, lưu identity, tạo session D1 và cookie httpOnly. Trên mobile view: ẩn banner tiếp thị, không bọc trong card, chỉ hiển thị form đăng nhập gọn gàng.
- [ ] (ADR-293) **Không còn mật khẩu người dùng**: Đăng ký = email (+ consent) → nhận mã OTP 6 số → mã đúng là tạo tài khoản đã xác minh + đăng nhập luôn. Đăng nhập = email → nhận mã → mã đúng là vào app. Email chưa có tài khoản → 404 `email_not_found` + gợi ý chuyển tab Đăng ký (kèm email đã nhập); email đã có tài khoản khi đăng ký → 409 `email_exists` + gợi ý chuyển tab Đăng nhập. OTP hết hạn 10 phút, dùng một lần, mỗi lần gửi mã mới thì mã cũ mất hiệu lực; D1 chỉ lưu HMAC-SHA256 keyed `AUTH_SECRET` (ADR-210); dev local in mã ra console; email gửi qua Resend. Migration 0027 DROP `users.password_hash`.
- [ ] (ADR-202) Màn OTP: 6 ô, nhập đủ tự gửi, mã đúng chạy sóng glow xanh rồi mới chuyển tiếp, sai thì đỏ + rung; "Gửi lại mã" cooldown 60s; sai 5 lần khóa email 15 phút (ADR-058).
- [ ] Provider chỉ tự liên kết với user có cùng email; OAuth email đã verify sẽ verify luôn `user_emails` (ADR-293: pre-hijack F02 vô nghĩa — không còn mật khẩu để chiếm).
- [ ] (ADR-347) Đăng nhập Google/GitHub bằng hồ sơ CHƯA thuộc tài khoản nào → callback KHÔNG tạo user: hồ sơ + đích đến giữ trong cookie `cvm_oauth_pending` ký HMAC (httpOnly, 10 phút, dùng một lần), chuyển sang `/consent` ghi rõ nhà cung cấp + email. Chưa đồng ý thì KHÔNG có dòng nào trong users/auth_identities/user_emails/credit_transactions.
- [ ] (ADR-347) `/consent`: ô đồng ý không tích sẵn với 2 link /terms + /privacy (mở tab mới), chưa tick thì nút "Đồng ý và tiếp tục" bị khóa; "Không đồng ý, quay về trang chủ" → không tạo gì, xoá cookie tạm, về `/`. Đồng ý → POST /api/auth/consent tạo tài khoản + phiên (cookie httpOnly), user mới về `/wallet?next=<đích>`; gửi lại cookie cũ → 400 `state_invalid`; Origin lạ → 403; cookie sai chữ ký/hết hạn/token loại khác → 400. User đã có tài khoản (identity đã gắn, hoặc email trùng tài khoản OTP) đăng nhập thẳng, không thấy màn này. Trang noindex, không gắn pixel.
- [ ] (ADR-201) Form đăng ký có dòng consent inline: checkbox tròn (không tick sẵn) + "Tôi đồng ý với Chính sách bảo vệ dữ liệu cá nhân của Việc Nhanh AI" (link `/privacy` mở tab mới) ngay dưới nút submit; chưa tick thì nút "Đăng ký tài khoản" bị khóa. Các màn khác (login/OTP) không hiển thị dòng chính sách nào.
- [ ] Route private (dashboard, cv, profile, profiles) redirect về login nếu chưa đăng nhập; logout xóa session.
- [ ] Google và GitHub redirect URI cấu hình riêng cho staging và production.
- [ ] (ADR-293) Panel Phiên đăng nhập có nút "Đăng xuất mọi thiết bị khác" (POST /api/auth/logout-others — thế năng lực thu hồi phiên của đổi mật khẩu cũ); xoá tài khoản xác nhận bằng passkey step-up nếu có passkey, không thì session + same-origin.
- [ ] (ADR-058) Rate limit auth: login/verify-otp 10, register 4 lần/15 phút theo IP; sai mã OTP khóa theo EMAIL sau 5 lần (429, bất kể IP, mở khi nhập đúng); 4 route OAuth (Google/GitHub start + callback) limit 20 lần/15 phút theo IP, vượt thì redirect `/login?error=rate_limited` với thông báo tiếng Việt.
- [ ] (ADR-059) Passkey: đã đăng nhập thì thêm/xóa passkey ở trang Bảo mật; đăng nhập passkey không cần gõ email (usernameless) bằng nút cạnh Google/GitHub ở `/login`; passkey gắn từng môi trường (localhost/staging/production riêng); trình duyệt không hỗ trợ thì ẩn nút.

## US-13 — Deploy CI/CD (FDD 6.4)
**Là** maintainer, **tôi muốn** CI/CD tự build + test trên PR, deploy staging khi merge main và production khi được duyệt tay, **để** phát hành an toàn.

AC:
- [ ] GitHub Actions: PR → install + build + test.
- [ ] Merge main → deploy `--env staging` + apply D1 migrations staging.
- [ ] (ADR-217) wrangler.jsonc có build.command (deploy tay luôn rebuild); production workers_dev=false (rollback = bật lại 1 dòng); bun.lock xóa khỏi git, pnpm-lock.yaml xóa khỏi đĩa; node_modules/.pnpm dọn khi hết session dev (audit run-2 F13/F23/F30/F31; F32 chờ session khác).
- [ ] Production deploy cần duyệt tay (environment protection).

## US-14 — Career Folio Design System: làm mới toàn bộ UI/UX (FDD 6.6, ADR-042) — SUPERSEDED bởi US-19 (ADR-043)
**Là** người tìm việc, **tôi muốn** VIECNHANHAI có một không gian quản lý nghề nghiệp hoàn chỉnh với Ví hồ sơ, việc làm và kết quả đối chiếu dễ phân biệt, **để** tôi nhanh chóng cập nhật bằng chứng năng lực và hành động trên cơ hội phù hợp.

AC:
- [ ] Hệ token Career Folio dùng nền giấy ấm, bề mặt giấy, xanh rừng và xanh chanh; dark mode tương ứng, contrast đủ dùng, Geist Sans + Geist Mono cho metadata.
- [ ] Desktop dùng rail điều hướng dọc; mobile/tablet dùng header gọn và bottom navigation có safe area, trạng thái active và chừa khoảng trống cuối trang.
- [ ] (ADR-060) Trang chủ có hero chia đôi với minh họa folio, CTA vào Ví hồ sơ/Việc làm và giải thích rõ luồng sản phẩm.
- [ ] Ví hồ sơ trình bày bảy loại mục thành lưới dossier có số mục, preview, trạng thái hoàn thiện; giữ form mở sẵn cho onboarding, khu tài liệu và bảo mật.
- [ ] Trang chi tiết giấy tờ, việc làm, chi tiết việc làm, đối chiếu, hồ sơ đã lưu, xác thực và CV dùng chung hệ màu, hierarchy và trạng thái; không đổi API hoặc luồng nghiệp vụ.
- [ ] Chi tiết việc làm giữ layout mô tả + sidebar đối chiếu ghim ở desktop; CV vẫn xem/in đúng khổ A4, các thành phần app ẩn khi in.
- [ ] Nút, input, menu, chip, điểm số và thông báo có trạng thái hover/focus/disabled/error/empty rõ ràng; keyboard focus và `prefers-reduced-motion` được hỗ trợ.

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
- [ ] Onboarding và form chỉnh sửa Ví xếp một cột, label nằm trên field, báo lỗi sau blur; chỉ dẫn lỗi nêu cách sửa và không đổi thứ tự field/API.
- [ ] Sau mỗi thêm/sửa/xóa, service sinh lại `structured_json` + `raw_text` của active profile từ ví (write-through) — matching/roadmap/tailoring không đổi; user chưa có active profile lưu mục đầu tiên → tự tạo "Hồ sơ hiện hành" + `onboarded = 1`.
- [ ] `POST /api/wallet/items`, `PATCH/DELETE /api/wallet/items/[id]` theo envelope + Origin check của ADR-037; chỉ chủ sở hữu sửa/xóa được mục của mình; `basic_info` không xóa được.
- [ ] Trang `/wallet` = TAB THEO CHỨC NĂNG `?tab=` (ADR-119): tab **Hồ sơ** (mặc định) = ACCORDION (ADR-121, tinh chỉnh ADR-120) — 2 cột cap 1200px: cột chính 2/3 = accordion 7 nhóm (header: icon + tên + n unit + check/circle trạng thái + chevron; MỘT nhóm mở tại một lúc; mở = items + form inline + nút "+ Thêm mục" cuối list; empty state 1 dòng; nhóm đang mở lưu vào #hash nên save-reload vẫn mở; kỹ năng chips + dialog có đổi thứ tự; Hồ sơ cơ bản mở thẳng form); cột phụ 1/3 (mobile trên) = tiến độ thật (x/7 + progress bar + kỹ năng n/3 + ngày cập nhật) + Nhập từ file CV + "Cần bổ sung" link mở nhóm; chip xác thực THẬT (user_emails.verified_at hoặc OAuth); tab **CV tối ưu** (n); tab **Tài liệu gốc** (flag walletEnabled). OnboardingBoard giữ đầu cột chính khi chưa onboarded.
- [ ] Route cũ là redirect shim (ADR-119): `/wallet/[slug]` → `/wallet?tab=ho-so#<slug>` (land đúng khối), `/wallet/cv` → `?tab=cv`, `/wallet/documents` → `?tab=tai-lieu` (flag off → Hồ sơ) — link sẵn có (NavUser, readiness từ /overview + /dashboard) không dead-link.
- [ ] Tab CV tối ưu: tìm `?q=` + sort `?sort=date|score` SSR, list gọn (tên việc · ngày · chip điểm match), xem & xuất PDF `/cv/[id]`; không xóa (chưa có API).
- [ ] Nav "CV của tôi" đổi thành "Ví hồ sơ" trỏ `/wallet`; `/profile` redirect sang `/wallet`.
- [ ] Onboarding (thay US-15): user mới vào `/wallet`, điền thẻ thông tin cơ bản (tối thiểu họ tên; prefill Google/GitHub theo ADR-040), các thẻ khác thêm dần tùy chọn — không còn wizard 4 bước.

## US-19 — Design system Zinc trung tính (FDD 6.6, ADR-043 supersedes ADR-042/US-14)
**Là** người dùng, **tôi muốn** toàn bộ giao diện theo một hệ trung tính sắc nét (canvas zinc, card trắng viền hairline, primary đen nhám, bo góc nhỏ, Geist Sans/Mono), **để** trải nghiệm nhất quán, nghiêm túc như một career workspace.

AC:
- [ ] Toàn bộ token light/dark theo palette zinc OKLCH; `--radius: 0.5rem`; font Geist Sans + Geist Mono (`tabular-nums` cho số liệu).
- [ ] App shell: sidebar trái nền sáng 3 mục (Ví hồ sơ / Đối chiếu / CV đã lưu), mobile bottom nav tương ứng; không còn hình ảnh Career Folio.
- [ ] Các trang landing, login, dashboard, wallet, jobs/[id], cv/[id], profiles dựng lại theo token; input/form dùng ui primitives shadcn (Input/Label/Button/Checkbox/Textarea).

## US-20 — Wallet-gated matcher: ví mở khóa đối chiếu (FDD 3.3, ADR-044)
**Là** người tìm việc, **tôi muốn** chỉ thấy vị trí phù hợp sau khi Ví đủ dữ liệu nền, kèm checklist chỉ rõ thiếu gì, **để** kết quả đối chiếu có nghĩa ngay từ lần đầu.

AC:
- [ ] `/jobs` (danh sách) rời UI — redirect `/dashboard`; `/jobs/[id]` riêng tư + ép onboarding (middleware); nguồn cào và nút "Làm mới" biến mất khỏi toàn bộ UI user.
- [ ] `isWalletReady` (lib `wallet-readiness`, có test): fullName + ≥3 kỹ năng + ≥1 mục học vấn/kinh nghiệm/dự án, tính từ projection ví.
- [ ] Chưa ready → card checklist (mục đạt/thiếu + link bổ sung đúng mục ví) thay cho danh sách "0 kết quả".
- [ ] Ready → Tabs `?band=all|ready|gap` ngưỡng `READY_SCORE = 70`; auto-run đối chiếu khi hồ sơ mới hơn match gần nhất (guard sessionStorage; cap 25 job/run phía API giữ nguyên; match cũ bị bỏ qua khi `profiles.updated_at` mới hơn `created_at` của match — ADR-054).

## US-21 — Ví giấy tờ kiểu VNeID + onboarding một màn (FDD 1.5/1.7, ADR-044 — thu hồi preference "không card" của US-17)
**Là** người tìm việc, **tôi muốn** Ví hiển thị như thẻ căn cước nghề nghiệp kèm các thẻ giấy tờ thật, và khởi tạo đủ Cơ bản + Kỹ năng + Học vấn trong một màn, **để** ví đủ điều kiện đối chiếu ngay sau bước đầu tiên.

AC:
- [ ] Thẻ định danh đầu `/wallet`: avatar, họ tên, headline, liên hệ, `Progress` % hoàn thiện, đếm kỹ năng, nút "Mở đối chiếu".
- [ ] 7 loại giấy tờ hiển thị item đã nhập dạng card con read-only ngay mặt trang; nút sửa dẫn `/wallet/[slug]` (island CRUD giữ nguyên logic).
- [ ] Onboarding mới (island `OnboardingBoard`): 1 màn Cơ bản + Kỹ năng (chip) + Học vấn, lưu tuần tự qua `POST /api/wallet/items` có sẵn (không thêm endpoint); giữ "Bỏ qua lúc này" → `/api/wallet/skip`.

## US-22 — Batch tailor: tạo bộ CV và lấy link nộp cho nhiều vị trí (FDD 5.1–5.2, ADR-044)
**Là** người tìm việc, **tôi muốn** chọn nhiều vị trí đủ điều kiện và tạo một lượt các bản CV riêng, kèm link nộp cho từng vị trí, **để** ứng tuyển nhiều nơi mà không làm CV từng cái một.

AC:
- [ ] Checkbox trên từng dòng match + nút "Chọn tất cả đủ điều kiện" (score ≥ 70); sticky bar đếm số chọn.
- [ ] Chạy tuần tự `POST /api/tailor` từ client (endpoint cũ — không thêm API), cap `MAX_BATCH_TAILOR = 8` mỗi lượt, progress từng item, lỗi item không chặn các item còn lại.
- [ ] Dialog tổng hợp: link `/cv/[id]` riêng từng vị trí + link tin gốc `jobs.url` để tự nộp; hệ thống không tự submit hồ sơ lên sàn ngoài.

## US-18 — Console quản trị `/admin` (FDD 7.1, ADR-045)
**Là** người vận hành hệ thống, **tôi muốn** một trang dashboard quản trị read-only tổng hợp sức khỏe nền tảng (kho việc làm theo nguồn, hoạt động đối chiếu, provider LLM, lịch sử sync, tài khoản mới), **để** theo dõi vận hành mà không phải truy D1 tay.

AC:
- [ ] (ADR-047) `/admin` chỉ mở duy nhất qua cookie phiên quản trị `cvm_admin` từ `/admin/login` (ADR-046; ADR-300 đổi sang email OTP). Phiên user thường — Google/GitHub/email, kể cả email trùng người vận hành — KHÔNG bao giờ được qua; không cookie quản trị → redirect `/admin/login`. Bỏ trống `ADMIN_EMAIL` = console tắt hoàn toàn. (Supersede allowlist `ADMIN_EMAILS` của ADR-045.)
- [ ] Hiển thị: stat cards (users + % onboarded, jobs + nguồn lớn nhất, matches + điểm TB + % đạt `READY_SCORE`, tailored CVs + roadmaps); 2 area chart 14 ngày (job ingest, lượt match); donut nguồn; panel giai đoạn đối chiếu (≥80 / 70–79 / <70); provider LLM bars; 5 sync_runs gần nhất; bảng sức khỏe nguồn (tổng job, job mới 24h, lần sync gần nhất); bảng việc làm & người dùng mới nhất.
- [ ] Trang hiển thị tên nguồn cào (ngoại lệ ops của ADR-044 — nguồn vẫn ẩn trên UI người dùng).
- [ ] Trang chỉ đọc: không có nút sync hay hành động ghi nào; mọi số liệu là COUNT/GROUP BY.
- [ ] Khi deploy: `npx wrangler secret put ADMIN_USERNAME --env staging|production` + `npx wrangler secret put ADMIN_PASSWORD_HASH --env staging|production`; local: `.dev.vars`.
- [ ] Console đa trang theo cấu trúc dashboard quản trị mẫu: `/admin` (tổng quan), `/admin/users` (tìm email/tên; trạng thái ví, mục ví, lượt match), `/admin/jobs` (tìm; lọc nguồn, còn hạn/hết hạn, remote, đã/chưa match; thẻ thống kê tổng/còn hạn/mới 24h/đã match; badge màu + icon theo nguồn, chip kỹ năng + ngân sách; lượt match, ngày đăng/cào), `/admin/matches` (tìm theo job; điểm + provider + người dùng), `/admin/sync` (lịch sử sync_runs + thời lượng) — đều read-only, tìm kiếm + phân trang 25 dòng, gate 404 như /admin.
- [ ] (ADR-057) Console dùng layout riêng `AdminLayout` — không dùng chung Base.astro, không bao giờ hiển thị tài khoản user (kể cả khi người vận hành đang có session user); sidebar/bottom nav chỉ có mục quản trị, đáy sidebar là hàng "Quản trị viên / Phiên đăng nhập riêng" với popup xác nhận đăng xuất. Supersede mục "app shell dùng chung có nhánh admin" của ADR-045.
- [ ] (ADR-050) `/admin/sources`: mỗi nguồn một dòng — tổng việc + tỷ trọng kho, mới 24h/7 ngày, còn hạn, TB kỹ năng/job, lần sync cuối (trạng thái, +mới/cào, thời lượng); đủ 4 nguồn luôn hiển thị kể cả chưa có job; read-only.
- [ ] (ADR-050) `/admin/jobs/[id]` (vào từ cột "Gợi ý" của `/admin/jobs`): chi tiết việc làm + "Ứng viên phù hợp nhất" theo heuristic overlap kỹ năng với Hồ sơ hiện hành (cap 500 profile, không gọi LLM, % = kỹ năng khớp/yêu cầu, badge "đã có điểm AI" nếu user từng được matches chấm) + danh sách "Kết quả đối chiếu AI đã có" của job.
- [ ] (ADR-300) Đăng nhập quản trị bằng email OTP 2 bước (supersede ADR-046): form `/admin/login` thuần HTML nhập email → mã 6 số (TTL 10 phút) gửi TỚI RIÊNG secret `ADMIN_EMAIL`; email lạ bị chặn NGAY bước 1 với lỗi rõ (ADR-304, bỏ anti-enumeration của ADR-300); mã đúng → cookie `cvm_admin` HMAC AUTH_SECRET TTL 30 ngày + gia hạn trượt mỗi lần vào /admin (ADR-305) (HttpOnly/Secure/Lax) + audit `admin_login` → vào console không cần tài khoản user. Flow tách hoàn toàn user flow — không đụng bảng users.
- [ ] (ADR-204) Cookie `cvm_admin` ký tách miền (`cvm-admin-session.v1:` + claim `typ:'admin'`): OAuth state token (mint công khai qua `/api/auth/login`) hay bất kỳ token nào khác ký bằng AUTH_SECRET đều KHÔNG được chấp nhận làm phiên quản trị; cookie định dạng cũ trước ADR-204 mất hiệu lực (đăng nhập lại).
- [ ] Login giới hạn: yêu cầu mã 5/15p/IP + 5 email/15p/ADMIN_EMAIL; nhập sai 5 lần → khóa email 15 phút (auth_rate_limits); logout xóa cookie qua `POST /api/admin/logout`; guest vào `/admin*` được dẫn về `/admin/login`; user thường không quyền vẫn 404.
- [ ] (ADR-306) Passkey console: thêm/xóa passkey tại `/admin/security` (yêu cầu session admin); đăng nhập bằng passkey tại `/admin/login` (nút chỉ hiện khi đã có ≥1 passkey, 0 email); passkey user không bao giờ xác thực được console; audit `admin_passkey_enroll`/`admin_passkey_remove`.
- [ ] Chi tiết người dùng `/admin/users/[id]`: định danh (avatar, email, ngày tham gia, badge ví), 4 chỉ số (loại giấy tờ n/7, lượt match, CV tối ưu, phiên còn hiệu lực), đủ 7 nhóm giấy tờ trong ví (kỹ năng dạng chip), 10 lượt đối chiếu gần nhất, CV đã tối ưu — read-only; user không tồn tại → 404.

## US-23 — Nhập CV file vào ví hồ sơ (FDD 1.8, ADR-049)
**Là** người tìm việc đã có CV sẵn, **tôi muốn** tải file CV (pdf/docx/txt) lên để hệ thống tự tách thành các giấy tờ trong ví, **để** tôi không phải gõ lại từng mục và có thể bắt đầu đối chiếu ngay.

AC:
- [ ] Nút "Nhập từ file CV" trên `/wallet` mở chọn file; gửi `POST /api/wallet/import` (multipart, session + Origin check ADR-037); hiển thị trạng thái đang tách (10–30 giây).
- [ ] File ≤ 5MB; text sau parse cắt 200k ký tự (cap ADR-048); sai giới hạn → 413 theo envelope.
- [ ] Rate limit `wallet-import` 5 lượt/15 phút/user, ngân sách riêng khỏi `cv-upload` của `POST /api/cv` (ADR-054, tách theo ADR-056); vượt → 429 `rate_limited`.
- [ ] `planWalletImport` (pure, có test): basic_info chỉ tạo khi ví trống; kỹ năng chỉ thêm tên chưa có (khớp hoa/thường, khử trùng); kind danh sách chỉ nhập khi đang trống; `skipped[]` nêu lý do từng phần bỏ qua.
- [ ] Mục ghi qua `saveWalletImportBatch` — cả loạt trong một `db.batch` (transaction) + đúng một lần chiếu projection; mục lệch schema bị bỏ qua, đếm trong `invalid`, không chặn các mục còn lại (ADR-054).
- [ ] Thành công → toast tóm tắt số mục theo loại + reload ví; không có gì mới → toast giải thích bằng `skipped`.
- [ ] Lỗi LLM → 502 `llm_failed` với câu tiếng Việt; không lưu file vào R2 (file chỉ là nguồn tách một lần).

## US-24 — Ví tài liệu gốc: file, phiên bản,_audit, xóa vĩnh viễn (FDD 1.9, ADR-056)
**Là** người tìm việc, **tôi muốn** lưu CV, bằng cấp, chứng chỉ, portfolio dạng file kèm lịch sử phiên bản trong ví, **để** mọi kết luận đối chiếu đều dẫn được về bằng chứng thật và tôi kiểm soát được dữ liệu của mình.

AC:
- [ ] `/wallet/documents` (flag `WALLET_ENABLED`): tải lên PDF/DOCX/PNG/JPG — MIME sniff theo nội dung (đổi đuôi không qua mặt được), cap 10MB, rate limit `doc-upload` 10/15 phút/user.
- [ ] Cảnh báo hiển thị sẵn: "Không tải CCCD, hộ chiếu hay giấy tờ nhạy cảm" (ADR-053 mục 1 — không làm KYC).
- [ ] Mỗi lần tải lên cùng tài liệu = phiên bản mới (`version_no` tăng), bản cũ giữ nguyên; lịch sử phiên bản xem được.
- [ ] Tải file: link `/download` (session + audit) → 302 sang URL ký HMAC 5 phút; URL hết hạn/sai chữ ký → 403.
- [ ] Xóa 2 tầng: bỏ khỏi ví (soft, hoàn tác bằng cách tải lại) và xóa vĩnh viễn (arming 2 bước — xóa mọi object R2 + rows; dòng audit `document_purge` sống sót).
- [ ] Phân quyền: mọi truy vấn ràng buộc `user_id` — có test chứng minh user A không list/đọc/thêm version/xóa được tài liệu user B kể cả khi biết id.
- [ ] Backfill 1 lần: CV gốc đã upload trước đây (profiles.file_key) tự thành tài liệu loại CV, không di chuyển object.
- [ ] Upload/xem/tải/xóa đều ghi `audit_logs`.

## US-25 — Xác nhận kỹ năng AI trích xuất + cảnh báo chứng chỉ hết hạn (FDD 1.10, ADR-056)
**Là** người tìm việc, **tôi muốn** duyệt kỹ năng AI đọc từ CV trước khi nó được coi là dữ liệu tin cậy, và được nhắc khi chứng chỉ sắp hết hạn, **để** kết quả đối chiếu không xây trên dữ liệu tôi chưa kiểm.

AC:
- [ ] Skill items mở rộng `level`, `years`, `evidence_refs` (trỏ document/version), `source` — item cũ `{name}` tự coi là `user_confirmed` (grandfathering).
- [ ] Kỹ năng do import/seed tạo mang `source=extracted`; tab Kỹ năng hiển thị màn "chờ xác nhận" (Xác nhận / Bỏ) — Xác nhận ghi `confirmedAt` + audit `skill_confirm` + bump projection (match tính lại lần sau).
- [ ] Chứng chỉ có ngày hết hạn trong 60 ngày tới → banner cảnh báo trên trang tài liệu (đã quá hạn cũng liệt kê, nhãn riêng).
- [ ] Phân tích (từ Phase 2) ưu tiên `user_confirmed`; dữ liệu `extracted` chỉ dùng khi ghi rõ "chưa xác nhận".

## US-26 — Restyle toàn bộ UI theo design system Stitch (FDD 6.7, ADR-061)
**Là** người dùng, **tôi muốn** giao diện theo ngôn ngữ "hành chính kỹ thuật" (stamp mono, tick bar, ledger table) từ bộ thiết kế Stitch, **để** app nhìn chuyên nghiệp, nhất quán và dữ liệu dễ quét.

AC:
- [ ] Font mono toàn app là Space Mono (stamp/kicker/telemetry/điểm); Geist Sans giữ cho nội dung.
- [ ] Stamp vocabulary (`.folio-stamp` + biến thể success/warning/neutral/outline/solid) dùng cho trạng thái: `[Đã có]`/`[Cần thêm]` giấy tờ, `Đủ apply`/`Cần bổ sung` match, `Đã xác thực`, version `v1.0`.
- [ ] Chrome: sidebar Minimal Workspace nền trắng + active lavender + badge chỉ cho thông báo cần chú ý; user avatar/tên/email gọn ở đáy; topbar h-14; mobile dùng drawer.
- [ ] /dashboard: bảng ledger 12 cột (REF + checkbox, việc làm + ngân sách mono, pill điểm theo dải, tick bar 10 khe theo fit, chips khớp/`Thiếu:`, thao tác Tạo CV/Xem lộ trình) + BatchApplyBar dock trắng nổi.
- [ ] /jobs/[id]: hero dossier + meta grid; cột phải sticky có score tile 80×80, tick bar, chips thiếu kèm nút +Ví, khối đánh giá AI; anchor `#lo-trinh` cho link "Xem lộ trình" từ dashboard.
- [ ] /cv/[id]: toolbar sticky (REF + engine + fit score), chỉ dẫn khổ A4, canvas xám, section đánh số `01 //` mono, gapnote hộp cuối trang — in vẫn chuẩn A4.
- [ ] /login: card đơn giữa màn (md+), tabs Đăng nhập/Tạo tài khoản nền đen, input icon + focus ring, 3 nút OAuth/passkey có nhãn; mobile flush không card (constraint #12).
- [ ] Landing: status bar nguồn + hero telemetry widget + 4 trụ cột đánh số + workflow 3 bước sticky + CTA banner đen.
- [ ] Không thêm tính năng bịa từ mockup (LATENCY/HASH, 2FA TOTP, session ledger, category kỹ năng, share/bookmark); mọi stamp bind dữ liệu thật.

## US-27 — Bảo mật tách trang riêng /security (FDD 6.8, ADR-062; vỏ minimal 1-header + segmented tabs mọi viewport — ADR-130, menu user không còn mục Bảo mật — ADR-125)
> **Cập nhật 21/11/2026 (ADR-293):** tab Mật khẩu đã bỏ (còn Passkey + Phiên); "hướng dẫn thu hồi phiên = đổi mật khẩu" thay bằng nút "Đăng xuất mọi thiết bị khác" (`POST /api/auth/logout-others`). Các AC nhắc mật khẩu dưới đây giữ làm lịch sử.
**Là** người dùng, **tôi muốn** cài đặt bảo mật tài khoản (passkey, mật khẩu, phiên đăng nhập) nằm ở trang riêng theo layout "Danh mục xác thực + panel chi tiết", **để** /wallet giữ đúng chủ đề "Ví hồ sơ nghề nghiệp" và tôi quản lý tài khoản ở một nơi rõ ràng.

AC:
- [ ] `/security` là trang riêng tư (middleware PRIVATE_PREFIXES) nhưng KHÔNG ép onboarding — user mới chưa lấp ví vẫn đổi mật khẩu/thêm passkey được.
- [ ] (ADR-063) Layout 2 cột: nav "Danh mục xác thực" (item active nền đen + badge stamp) + panel chi tiết; tab = SSR qua `?tab=passkey|password|sessions`, mặc định passkey.
- [ ] Tab Passkey: item có stamp ĐANG HOẠT ĐỘNG/CHƯA DÙNG theo lastUsedAt, CRED_ID hash-prefix, nút Xóa khóa (AlertDialog 2 bước), footer thêm passkey kèm tên tùy chọn.
- [ ] Tab Mật khẩu: form 3 ô mono + eye toggle + thanh độ mạnh 4 khe (client-side); chỉ tài khoản email (ADR-034), OAuth ghi chú; đổi xong thu hồi session khác.
- [ ] Tab Phiên đăng nhập: SSR list phiên còn hiệu lực (tạo/hết hạn), phiên hiện tại đánh dấu qua sha256(cookie); hướng dẫn thu hồi = đổi mật khẩu.
- [ ] Header: stamps TÀI KHOẢN // BẢO MẬT & XÁC THỰC // #SEC-xxxx + [ĐÃ XÁC THỰC EMAIL] + chip đếm; hộp "Tiêu chuẩn bảo mật" chỉ ghi fact thật (FIDO2/PBKDF2-SHA256/SHA-256 session).
- [ ] /wallet không còn section Bảo mật; mọi link cũ (`/wallet#bao-mat`) chuyển sang `/security` (sidebar Base + NavUser).
- [ ] Không có 2FA TOTP / khóa ký số RSA / đổi tên passkey / đăng xuất tất cả thiết bị (chưa tồn tại — không bịa).
## US-28 — Kết nối AI: cho agent ngoài đọc dữ liệu và chạy đối chiếu qua MCP (FDD 3.5, ADR-064; UI settings paradigm ADR-100)
**Là** người tìm việc dùng trợ lý AI (Claude, Cursor, ZCode…), **tôi muốn** cấp cho agent một token để nó đọc việc làm, hồ sơ, kết quả đối chiếu và chạy đối chiếu mới thay tôi, **để** tôi hỏi việc trên chat của agent mình mà dữ liệu vẫn nằm trong VIECNHANHAI và tôi thu hồi quyền được bất cứ lúc nào.

AC:
- [ ] Tab Token truy cập: bảng compact 5 cột (Token/Trạng thái icon theo domain — Đang hoạt động/Đã hết hạn/Đã thu hồi/Sử dụng gần nhất/Hết hạn/Thao tác) + tabs lọc + tìm tên + đếm; scope rút "n quyền" mở hàng chi tiết (chips + Tạo/PAT-OAuth/Client/gia hạn); nút Tạo token ở header mở MODAL (tên + validation, 3 read scope khoá, "Tùy chọn nâng cao" thu gọn kèm mô tả quota + tag "Ghi dữ liệu", secret 1 lần trong modal); thu hồi chỉ cho token active qua menu "…" + AlertDialog (ADR-106→109).
- [ ] Trang `/mcp` (flag `MCP_ENABLED`, sidebar "MCP") theo mockup chủ project, FULL-WIDTH (ADR-112+113): 1 card lớn trải toàn khung main — header icon-badge + pill "n đang hoạt động" (token OAuth sống) + 3 tile lựa chọn SSR ?tab= (Kết nối nhanh / Custom endpoint / Access tokens) + divider + section header; tab connect = grid card provider responsive 1/2/3/4 cột, logo tròn (logo thật qua ProviderLogo — OpenAI asset Wikimedia Commons; Claude vòng brand #D97757) + nút pill Kết nối (trỏ thẳng trang connector kèm endpoint đã copy, ADR-103/104) / "Quản lý token" khi đã kết nối (dot xanh); tab tokens giữ bảng compact + nút Tạo token ở header section mở modal (ADR-106→109).
- [ ] Tạo token: đặt tên (1–60 ký tự), tick thêm "cho phép chạy đối chiếu mới" (scope `match:run`) hoặc giữ chỉ đọc; token raw `cvmpt_…` hiển thị đúng 1 lần kèm nút copy; DB chỉ lưu SHA-256 hash.
- [ ] Giới hạn: tối đa 10 token active/user; tạo tối đa 10 lần/15 phút (429 `rate_limited`); thu hồi 2 bước ngay trong dòng (soft revoke — token chết ở request kế tiếp); danh sách hiện scopes, ngày tạo, dùng gần nhất, trạng thái đã thu hồi.
- [ ] Worker `cv-match-mcp` (Streamable HTTP stateless): initialize/ping/tools/list/tools/call; thiếu/sai token → 401; flag tắt → 404; tool lỗi nghiệp vụ trả `isError` kèm mã (`insufficient_scope`, `no_profile`, `rate_limited`, `not_found`…).
- [ ] `run_match` chạy đúng chuỗi app (prefilter 25 → LLM bulk → chống bịa ADR-005 → TTL ADR-054 → upsert), không rate limit 15 phút; vẫn dùng credit/user + ngân sách LLM; token chỉ đọc gọi run_match → `insufficient_scope` (ADR-264).
- [ ] `get_profile` chỉ trả dữ liệu nghề nghiệp rút gọn (headline, skills, ≤5 kinh nghiệm, học vấn, ngôn ngữ) — không fullName/email/phone.
- [ ] Không bao giờ trả file gốc (worker không binding R2); mọi truy vấn matches/profile ràng buộc user của token.
## US-29 — Cài đặt tài khoản & giao diện ở trang /settings (FDD 6.9, ADR-065; mobile-first ADR-127: danh sách dọc 4 mục + trang con ?tab= có back, bỏ modal/nav chip trên mobile — /security & /mcp có back mobile về /settings; desktop giữ nav cột + modal)
**Là** người dùng, **tôi muốn** một trang Cài đặt gom tài khoản, giao diện và lối tắt bảo mật/tích hợp, cùng sidebar tổ chức theo nhóm có thể gập/mở và tìm nhanh, **để** tôi tìm chức năng nhanh hơn và cá nhân hóa giao diện (trạng thái sidebar — chọn màu Sáng/Tối đã gỡ theo ADR-223) một chỗ.

AC:
- [ ] `/settings` riêng tư (middleware), không ép onboarding; nav danh mục pill trái (desktop) / dải chip cuộn ngang (mobile), panel phải đổi theo `?tab=account|appearance|security|integrations` (SSR, mặc định account).
- [ ] Tab Tài khoản: avatar + tên + email + stamp Đã xác thực + mã tài khoản; lối tắt "Hồ sơ & ví giấy tờ" → /wallet.
- [ ] Tab Giao diện: droplist Thanh bên mặc định (Mở rộng/Thu gọn — áp dụng luôn phiên hiện tại). (ADR-223: droplist Chủ đề màu Sáng/Tối/Theo hệ thống đã gỡ — app chỉ có light.)
- [ ] Tab Bảo mật: 3 hàng lối tắt Passkey/Mật khẩu/Phiên → /security?tab=…; Tab Kết nối AI: hàng → /mcp. (ADR-293: còn 2 hàng Passkey/Phiên — bỏ Mật khẩu.)
- [ ] Sidebar: nhóm "Hồ sơ nghề nghiệp" và "Ứng tuyển" gập/mở được; thanh Tìm nhanh lọc mục theo tên (kể cả tên nhóm), `/` focus, Esc xóa; Ctrl/Cmd+B thu gọn/mở rộng; thu gọn thành rail icon 64px có tooltip.
- [ ] Sidebar dùng nền trắng, icon outline Lucide đồng nhất, active tint lavender, label section uppercase nhẹ và item spacing thoáng; giữ route/nav state desktop + drawer mobile (ADR-241).
- [ ] Thẻ user đáy sidebar: bấm vào mở /settings; hàng Đăng xuất full-width; mobile drawer menu trượt từ trái, nút hamburger không viền bên trái header.
- [ ] Không có mục cài đặt không tồn tại thật (ngôn ngữ, thông báo, 2FA riêng — không bịa).
## US-30 — Toàn bộ giao diện theo design system Stitch "Studio Velocity": top navbar, indigo/emerald, Be Vietnam Pro (FDD 6.10, ADR-066)
**Là** người dùng, **tôi muốn** toàn bộ giao diện được làm lại theo design system Studio Velocity (canvas sáng, primary indigo, trạng thái tích cực emerald, font Be Vietnam Pro, thanh điều hướng ngang trên đầu), **để** app nhìn đồng nhất, sáng và chuyên nghiệp như một SaaS hiện đại.

AC:
- [ ] Tokens toàn cục theo DESIGN.md: nền `#f8f9ff`, card trắng viền hairline 12px + shadow micro, primary indigo `#4f46e5`, chip tích cực emerald; chỉ có light (ADR-223 gỡ dark mode, supersedes theme 3 chế độ).
- [ ] Font Be Vietnam Pro toàn app (self-host, tiếng Việt hiển thị đúng); mono chỉ còn cho mã/số (JetBrains Mono, tabular).
- [ ] Shell: navbar ngang cố định trên đầu (brand + chip v1.0, nav chính desktop, nút tìm kiếm mở palette ⌘K hoặc `/`, menu avatar người dùng); mobile: hamburger mở drawer, không còn tab bar đáy.
- [ ] Menu avatar (đăng nhập): Credits usage inline, Cài đặt, Đăng xuất (có xác nhận); Bảo mật và Kết nối AI nằm trong Cài đặt; khách: nút Đăng nhập/Tạo tài khoản (ADR-240).
- [ ] Các trang chính dựng lại markup đúng hệt 3 màn asset; shell = sidebar toàn chiều cao kiểu ADR-065 khôi phục theo ảnh mẫu (ADR-069): nhóm gập có label, tìm nhanh `/`, rail 64px + Ctrl+B, thẻ user đáy, V1.0.0, không navbar trên; khối chưa có backend vẫn dựng đầy đủ như UI shell client-side đúng behavior mockup, không ghi DB; dữ liệu thật (ví, matches, tài liệu, trạng thái) chiếm các slot tương ứng.
- [ ] `/settings` droplist "Thanh bên mặc định" được bỏ (sidebar không còn); build + vitest + tsc pass.
- [x] ~~`/pipeline` canvas tương tác~~ — ĐÃ BỎ TRANG (ADR-080): trang /pipeline và mục nav "Phân tích" bị xóa vì chưa mang lại giá trị cho người dùng cuối.
## US-31 — Landing page tại "/" + Tổng quan dashboard tại /overview (FDD 6.11, ADR-072; landing editorial ADR-177, hero workflow-first ADR-184)
**Là** khách chưa đăng nhập, **tôi muốn** thấy trang landing giới thiệu VIECNHANHAI làm được gì, **để** tôi hiểu giá trị sản phẩm trước khi tạo tài khoản; còn khi đã đăng nhập, "/" đưa tôi thẳng tới Tổng quan dạng dashboard tóm tắt trạng thái hồ sơ của mình.

AC:
- [ ] "/" là landing standalone editorial (ADR-177, supersedes ADR-152; hero workflow-first ADR-184): nền kem #F4F1EC cố định light, header riêng có nav anchor + Đăng nhập + CTA tím "Bắt đầu ngay" (Đăng nhập ẩn <sm), hero 2 cột — trái badge outline tím "Nền tảng tìm việc thông minh" + headline "Từ tin tuyển dụng đến thư mời." ("mời." italic tím; font một-nhất Be Vietnam Pro — ADR-179) + CTA tím "Bắt đầu tìm việc miễn phí" + link gạch chân "Xem hành trình" → #quy-trinh + hàng 4 nguồn việc thật (label nhắc freelance lẫn full-time — ADR-181) + signature caps; phải HÀNH TRÌNH 5 CHẶNG dựng thuần HTML/CSS container-query cqw: rail số 01–05 nối hairline + job card giấy fit 87/100 + panel gap AWS→lộ trình + tờ CV trắng thu nhỏ (bước phụ, kèm caption "CV ĐÚNG JD") + thẻ mực phỏng vấn + tem "THƯ MỜI ✓ ĐÃ NHẬN" (nhân vật hư cấu có chú thích); **Interactive Journey Timeline ADR-187**: mặc định thu gọn chỉ 01 → brand card "Việc Nhanh AI" (logo + tên + CTA "Khám phá hành trình ↧", card giấy căn giữa 2 chặng, không nằm trên line; hover nhấc nhẹ + glow tím) → 05, bấm card unfold 02·03·04 stagger fade+translateY (mở 02→03→04, đóng 04→03→02), khi mở thì ẩn brand — card chỉ còn "Thu gọn hành trình ↥" (width card ổn định, không nhảy layout), timeline sáng tím khi mở, tôn trọng prefers-reduced-motion, no-JS mở đủ 5 chặng; #quy-trinh vị trí 02 = 5 bước (Nạp Ví → Tìm việc phù hợp → Gửi CV đúng việc → Vào vòng phỏng vấn → Nhận thư mời), bộ sưu tập mẫu mini-CV hạ vị trí 03 (#mau-cv), 4 trụ cột cột-hairline vị trí 04, CTA panel mực + gáy tím; giữ hiển thị lỗi `?auth_error=`.
- [ ] User đã đăng nhập truy cập "/" → redirect "/overview".
- [ ] "/overview" riêng tư, không ép onboarding; chưa có hồ sơ active → Empty-state CTA "Mở Ví hồ sơ".
- [ ] Tổng quan gồm: 4 stat tile bấm được (Giấy tờ ví x/7, lượt đối chiếu, Fit cao nhất, CV đã tạo); top 5 đối chiếu theo điểm (score chip tint + thanh progress mảnh + company · budget · ngày) trong 1 card chính chiếm ~60% bề ngang; checklist readiness Ví (3 mục ADR-044) có link tới trang ví tương ứng + chip trạng thái Sẵn sàng/Chưa đủ; 3 nút việc cần làm tiếp (1 primary + 2 outline). UI Modern Minimal SaaS theo ADR-116 (nền phẳng không lưới, cap 1200px).
- [ ] Nav mọi bề mặt (sidebar desktop, drawer mobile, tab bar đáy) đổi "Trang chủ" → "Tổng quan" → /overview, icon lưới, active nền đen.
- [ ] Landing responsive mobile (flush, không card bao hero copy); chỉ light (ADR-223).

- [ ] Tổng quan dạng Career Mission Control (ADR-255, thay ADR-221/176): header greeting cá nhân hóa + chip hồ sơ chính; 4 KPI stat cards (Ví hồ sơ, Cơ hội việc làm, Đang theo dõi, Số dư AI & vé việc); khối chính 8/12 gồm #1 Featured Job Match phân tích sâu điểm/kỹ năng khớp/thiếu + Top 2-5 matches + Tiến độ ứng tuyển (Pipeline Funnel); khối phụ 4/12 gồm Checklist 7 nhóm giấy tờ Ví, Lịch hẹn/Hạn nộp từ application_events, Hoạt động gần đây; empty-state onboarding 3 bước trực quan; mobile phẳng flush canvas; không overflow ngang 360-1440px.
- [ ] `/overview` giữ token Studio Velocity, CTA mobile xếp theo mức ưu tiên; 44px target controls đến tablet; focus dễ thấy, màu chữ trạng thái đạt AA, tôn trọng reduced motion (ADR-254).

## US-32 — Hành trình ứng tuyển: Việc làm / Theo dõi / Lịch — 3 trang trong nav Ứng tuyển (FDD 3.6, ADR-080; đổi tên hiển thị 2026-10-31 từ Quyết định / Tiến độ)
**Là** người tìm việc, **tôi muốn** theo dõi hành trình ứng tuyển từng vị trí — quyết định việc nào đáng nộp, đặt hạn và phỏng vấn vào lịch, kéo thẻ việc qua các bước tiến độ — **để** không bỏ lỡ cơ hội nào và luôn biết mình đang đứng ở đâu với từng vị trí.

AC:
- **3 trang tách riêng trong sidebar** (nhóm "Ứng tuyển", thay cho gộp tab): `/dashboard` Việc làm · `/dashboard/board` Theo dõi · `/dashboard/calendar` Lịch; active state đúng từng trang (không 2 mục cùng sáng).
- **Badge cần chú ý trên nav** (SSR trong layout, có ở mọi trang): Việc làm = số việc chờ quyết định; Lịch = số sự kiện chưa xong trong 7 ngày tới; không badge số CV/ví hay tổng số đang theo dõi; drawer mobile giữ badge chờ quyết định (ADR-241).
- Trang **Việc làm** (todo list): mỗi kết quả đối chiếu chưa quyết là 1 mục todo (điểm có thang /100, việc làm, chip loại hình, công ty/lương/địa điểm có icon, thước 10 vạch + "n/N kỹ năng khớp" thay %, chip Khớp/Thiếu tối đa 2 kỹ năng + "+N", nhãn "Đủ điều kiện ứng tuyển" ≥70 / "Khớp khá" 60–69 / "Cần bổ sung kỹ năng" <60 kèm link "Xem lộ trình" — ADR-349); hành động "Ứng tuyển" (tên cũ "Sẽ ứng tuyển" — ADR-350: mở dialog xác nhận với hero minh họa nhiều màu, điểm + n/N kỹ năng thật, kết luận theo dải điểm, "0 Job — miễn phí"; xác nhận xong thêm vào bảng RỒI ĐIỀU HƯỚNG sang /dashboard/board, thẻ vừa thêm ring xanh + chip "Vừa thêm" ~5s — ADR-158) / "Bỏ qua" (ẩn, xem lại + hoàn tác được ở nhóm "Đã bỏ qua"); mục ≥70 chọn được cho bộ CV hàng loạt; tìm kiếm client-side. **Điện thoại (< 640px): hàng gọn 123px** — ô điểm + tên việc (tối đa 2 dòng) / công ty + lương (hẹp quá thì lương xuống dòng, không cắt cụt) / [nhãn kết luận gọn][Ứng tuyển][✕ Bỏ qua chỉ icon, có nhãn đọc]; loại hình việc, địa điểm, thước khớp n/N, chip Khớp/Thiếu và "Xem lộ trình" nằm trong khối chi tiết thu gọn dưới hàng nút — chạm vào phần tiêu đề (trừ tên việc, vẫn là link sang trang chi tiết) hoặc mũi tên để mở; mỗi hàng độc lập; việc ≥ 70 điểm vẫn có ô chọn bộ CV và nút "Tạo CV" (ADR-352).
- Trang **Theo dõi** (kanban, restyle macOS System Settings ADR-090 + mỗi cột 1 màu header pastel theo hash id ADR-091 — supersedes gradient ADR-088): panel nền xám bảng #ebecf0 + cột trắng hairline (nền container đậm 1 bậc ADR-093; dark mode đã gỡ — ADR-223), header cột pastel màu riêng + count pill, accent system blue; **cột co theo nội dung — cột trống cao bằng header + khung empty state (ADR-343), cột dài cap bằng khung và cuộn ngầm (ADR-092)**; cột VÀ thẻ trắng cố định (ADR-095); mỗi vị trí đang theo dõi là 1 thẻ (việc làm, công ty, điểm, dòng "Đã thêm X phút trước/ngày" tự refresh 30s — ADR-160); **desktop: kéo thẻ giữa các cột và sắp xếp trong cột (HTML5 DnD); mobile là kanban ngang như desktop — vuốt ngang đổi cột, cột cuộn ngầm (ADR-310 supersedes ADR-254); mọi cột trống tự nhận nền tint + viền nét đứt theo màu cột với MỘT icon theo nghĩa tên cột + nhãn bước đang chờ (ADR-343→348; cột có thẻ vẫn trắng ADR-095); khi cả bảng trống, DƯỚI hàng cột có hero căn giữa: minh họa nhiều màu "thẻ việc đi qua pipeline tới thư mời" + tiêu đề ngắn + nút "Vào Việc làm" căn giữa (mobile tràn chiều rộng, cao 44px), trong cột và ở header không có nút, không chèn gì phía trên làm xê dịch Kanban (ADR-348); chạm/CLICK thẻ MỌI viewport đi thẳng vào trang Lộ trình (ADR-162 bỏ overlay peek của ADR-133 theo yêu cầu chủ project); chuyển cột: kéo thả (desktop) — nút "⇄" trên thẻ đã gỡ theo ADR-165 (chủ project gỡ lần 2, không đặt lại nút chuyển cột trên thân thẻ; mobile tạm chưa có cách chuyển cột — known-limit ADR-165)**; nút thùng rác trên thẻ xóa trực tiếp (AlertDialog xác nhận, optimistic — ADR-161); optimistic update, lỗi → toast + hoàn nguyên.
- Cột bảng tự định nghĩa kiểu Trello: seed 6 cột chuẩn (Quan tâm → Đã lên lịch → Đã nộp → Phỏng vấn → Thư mời → Đã đóng); thêm cột qua ghost "Thêm cột" cuối hàng (mọi viewport), đổi tên, kéo header sắp xếp lại (desktop), xóa cột trống (luôn giữ ≥1 cột).
- Thẻ có menu: Tạo CV riêng (POST /api/tailor), Thêm hạn vào lịch (chọn loại + ngày giờ), Ghi chú, Bỏ khỏi bảng (việc quay lại trang Việc làm nếu còn khớp).
- Trang **Lịch** (ADR-080/084/085 → **workflow Google Calendar ADR-155**): header trang kiểu Theo dõi (eyebrow + số sự kiện sắp tới + pill lọc loại + nút thêm); **mặc định lịch tháng full-width** (không còn panel agenda bên phải — bỏ theo ADR-155), hôm nay nền tròn đặc, chip sự kiện trong ô (tối đa 2 + "+N"); **click ô ngày → day view**: mini-month nằm sidebar trái (hôm nay tròn đặc, ngày chọn ring, chấm nhỏ ngày có sự kiện, nút "＋ Thêm sự kiện" pill, mobile xếp trên cùng) + phải là **time-grid 24h** — khối sự kiện màu loại chiếm 1 giờ, chồng lấn tự chia cột ngang, vạch đỏ "bây giờ" khi xem hôm nay, tự cuộn tới sự kiện đầu (mặc định 08:00); **click khối sự kiện → dialog chi tiết** (loại, ngày giờ, vị trí gắn, ghi chú, link lộ trình; đánh dấu hoàn thành/xóa 2 bước xác nhận — PATCH/DELETE /api/events/:id); nút "Tháng" quay lại lịch tháng; **kéo khối sự kiện lên/xuống để đổi giờ** (desktop kéo ngay sau 4px; mobile giữ ~260ms để nhấc khối — rung nhẹ — rồi kéo 1:1, snap 5 phút, gần mép tự cuộn, thả lưu PATCH startsAt optimistic — ADR-156); thêm sự kiện qua dialog (gắn vị trí hoặc tự do, ghi chú); badge nav "sự kiện 7 ngày tới" giữ nguyên.
- Toàn bộ mutation qua API envelope ADR-037 (requireUser + assertSameOrigin); dữ liệu ở bảng riêng user-level (không đụng matches — ADR-080); nav mục /dashboard đổi "Đối chiếu" → "Ứng tuyển", wording theo ngữ nghĩa business, không còn "Slots/Scenarios/Todos" hay stamp kỹ thuật.
- Bổ sung theo ADR-267: cùng trang hỗ trợ Tháng/Tuần/Ngày và giữ ngày đang chọn khi đổi chế độ; tháng có rail sự kiện sắp tới; tuần dùng time-grid 7 ngày trên desktop và agenda của ngày chọn trên mobile; mọi chế độ dùng chung event state, bộ lọc loại và dialog chi tiết. KPI chỉ lấy từ dữ liệu có sẵn, không hiển thị tỷ lệ phản hồi khi chưa có nguồn. Time-grid vẫn biểu diễn mỗi event 1 giờ vì schema chưa lưu thời lượng hoặc sự kiện cả ngày.
- Bố cục lịch theo ADR-280/282/284/286/287: header “Lịch của tôi” + KPI có dữ liệu thật; tháng đặt lưới cạnh rail sự kiện có thể thu gọn/mở lại bằng motion 300ms để lịch dùng toàn chiều ngang, rail tự cao theo nội dung và empty state có minh họa calendar màu, không tạo khoảng trống lớn; click ngày mở panel chi tiết mà vẫn giữ lịch; tuần có panel ngày bên phải ở desktop; gợi ý phỏng vấn chỉ xuất hiện khi event có application liên kết và mở lộ trình sẵn có. Giữ mode Ngày với time-grid kéo-thả, filter, dialog và mutation hiện hành; không hiện tỷ lệ phản hồi, địa điểm, thời lượng hay sự kiện cả ngày nếu nguồn chưa có.

## US-33 — Click thẻ trên trang Theo dõi mở "Chi tiết ứng tuyển": chuẩn bị + CV in ngay (FDD 3.7, ADR-087)
**Là** người tìm việc, **tôi muốn** bấm vào thẻ vị trí trên bảng Theo dõi và thấy ngay mọi thứ cần để apply vị trí đó — việc phải chuẩn bị, CV riêng cho vị trí và nút in — **để** hoàn tất hồ sơ nộp mà không rời khỏi bảng.

AC:
- Click **thân thẻ** (tiêu đề giờ cùng hành vi thân thẻ — ADR-131 bỏ link JD riêng; menu, link tin gốc giữ hành vi riêng; vừa kéo thẻ không mở dialog) mở dialog Chi tiết ứng tuyển không reload; ESC/nút X đóng.
- Header: tên vị trí, công ty, điểm /100, stamp `[Đủ apply ngay]` (≥70) / `[Cần bổ sung]`; nút **"Apply / Xem tin gốc"** mở tin gốc công ty.
- Cột **"Chuẩn bị"** (từ đối chiếu AI của profile active, không nhập tay): thanh % kỹ năng đáp ứng; chips xanh "Đã sẵn sàng" (kỹ năng khớp); chips hổ phách "Cần chuẩn bị / bổ sung" + gợi ý bổ sung Ví hồ sơ; nhận xét AI; ghi chú của user trên thẻ (nếu có). Chưa có match → empty state hướng dẫn chạy đối chiếu ở trang Việc làm.
- Cột **"Bản CV"**: render trang A4 CV tailored mới nhất cho vị trí ngay trong panel (cuộn được); chưa có → nút "Tạo CV riêng" (tạo xong tự hiển thị, toast); CV lỗi định dạng → nút tạo lại; link "Mở trang in" sang /cv/[id] bản full.
- **Nút "In CV"**: hộ thoại In của trình duyệt chỉ chứa CV chuẩn A4 (không chrome app); Ctrl+P khi dialog mở cũng cho kết quả tương tự; đóng dialog thì in trở lại bình thường.
- **Mobile**: 2 tab "Chuẩn bị" / "Bản CV"; nội dung flush không card lồng (Hard constraint 12); dialog cao theo khung nhìn.

## US-34 — Kết nối AI bằng OAuth: dán URL MCP vào ChatGPT/Claude rồi đăng nhập VIECNHANHAI là xong (FDD 3.8, ADR-089)
**Là** người dùng muốn dùng ChatGPT/Claude/Gemini CLI… làm trợ lý việc làm riêng, **tôi muốn** kết nối client MCP của mình vào VIECNHANHAI bằng đúng tài khoản của tôi (đăng nhập + bấm Đồng ý) mà không cần tạo/copy token thủ công, **để** con AI của tôi thấy đúng dữ liệu của tôi, hết hạn tự làm mới, và tôi thu hồi kết nối được bất cứ lúc nào.

AC:
- [ ] Worker MCP trả 401 kèm `WWW-Authenticate: Bearer resource_metadata=…` và serve `GET /.well-known/oauth-protected-resource` trỏ về AS đặt trên app origin (var `MCP_APP_URL`).
- [ ] App serve `GET /.well-known/oauth-authorization-server` (RFC 8414): authorization/token/registration endpoint, grant `authorization_code` + `refresh_token`, PKCE S256, client public không secret.
- [ ] `POST /api/oauth/register` (DCR): client MCP tự đăng ký nhận client_id; redirect_uri chỉ https (ngoại lệ localhost dev); rate limit 20/15p/IP.
- [ ] `GET /mcp/connect`: chưa đăng nhập → chuyển `/login?next=…`; hiển thị tên client + danh sách quyền (mặc định chỉ đọc; tick "cho chạy đối chiếu" mới có `match:run`); Từ chối → redirect `error=access_denied`.
- [ ] `POST /api/oauth/token`: đổi code (PKCE S256, code TTL 60s single-use, redirect exact-match) → access token `cvmpt_` TTL 60 phút + refresh 30 ngày; grant refresh xoay vòng bắt buộc, reuse refresh cũ → thu hồi cả chuỗi.
- [ ] Token OAuth hiện trong trang /mcp (nhãn client + loại "Kết nối AI" + hạn), thu hồi như token thường (chết cả refresh).
- [ ] Token thủ công cũ (ADR-064) hoạt động không đổi.
- [ ] Panel **Kết nối nhanh** trên /mcp: ô chọn client (ChatGPT, Claude, Gemini CLI, Claude Code, Cursor & client MCP khác) → dialog hướng dẫn từng bước riêng cho từng client + nút copy endpoint/lệnh; chỉ hiện khi MCP_PUBLIC_URL đã cấu hình.
- [ ] **Step-up passkey khi sinh token (ADR-097)**: user đã có passkey thì tạo token tay và "Đồng ý kết nối" OAuth đều phải xác nhận WebAuthn (challenge `stepup` bind user, TTL 5 phút single-use, credential phải của chính user); thiếu/sai → 403 `passkey_required`; chưa có passkey thì như cũ; UI hiện icon vân tay kèm chú thích, consent đổi nút Đồng ý sang ceremony passkey.
- [ ] (ADR-211) Đổi tập passkey phải step-up bằng passkey hiện có: DELETE `/api/auth/passkey/[id]` luôn yêu cầu assertion step-up (403 `passkey_required` khi thiếu/rác); đăng ký passkey thêm khi đã có passkey cũng phải kèm step-up; lần đăng ký đầu miễn. Kẻ chỉ có session bị cắp không thể xóa/Thêm passkey để mở gate mint token (audit run-2 F03).
- [ ] MCP Inspector chạy trọn flow 401 → discovery → DCR → authorize → token → tools/call; kịch bản sai đều bị chặn: code dùng lại, PKCE sai, redirect không khớp, access hết hạn (client tự refresh).
- API `GET /api/applications/:id` (session, envelope lỗi ADR-037) trả application + match + tailoredCv; user khác thấy 404 chung.

## US-35 — Lộ trình ứng tuyển AI: click thẻ thấy plan từ apply đến phỏng vấn, chốt Đậu/Rớt, liên kết Board ↔ Lịch (FDD 3.9, ADR-094)
**Là** người đi ứng tuyển, **tôi muốn** bấm vào thẻ vị trí và thấy lộ trình chi tiết từng bước từ lúc nộp hồ sơ đến phỏng vấn xong — AI gợi ý mỗi vòng phỏng vấn cái gì, tôi cần chuẩn bị kiến thức gì, thường rơi vào thời điểm nào — **để** tôi biết mình đang ở đâu của hành trình, không bỏ sót việc chuẩn bị và ghi nhận được kết quả cuối.

AC:
- Click thẻ (board) hoặc sự kiện gắn vị trí (trang Lịch) mở dialog **Lộ trình ứng tuyển**; chưa có → nút **"Tạo lộ trình bằng AI"** (rate limit 10/15p); đã có bước hoàn thành thì không tạo lại được (bảo vệ dữ liệu user).
- Lộ trình AI gồm 4–6 vòng theo trình tự thực tế + bước "Kết quả cuối"; mỗi vòng: tên, khung thời gian TƯƠNG ĐỐI (vd "Sau khi nộp hồ sơ ~3–7 ngày"), nội dung vòng thường tập trung gì (neo JD), 2–4 việc chuẩn bị trước khi đi. **Không bịa**: không URL, không ngày/tháng cụ thể, không tên người/link/địa điểm (validate tự rotate provider khi LLM vi phạm).
- Tick **Hoàn thành/Hoàn tác** từng bước (optimistic); thêm/đổi tên/xóa bước tùy ý; thẻ board hiện progress "2/5" và cập nhật không reload sau mỗi thay đổi.
- Bước **Kết quả cuối**: chọn **Đậu — nhận offer** / **Rớt** → thẻ TỰ chuyển sang cột "Thư mời"/"Đã đóng" (nếu cột còn tên chuẩn) + stamp ĐẬU (xanh)/RỚT (đỏ) trên thẻ và dialog; có thể hoàn tác kết quả.
- **Đặt lịch từ bước**: nút mở form thêm sự kiện với loại + tiêu đề gợi ý theo bước → sự kiện hiện trên trang Lịch; dải "Lịch đã đặt" trong dialog liệt kê sự kiện thật của vị trí kèm ghi chú khung thời gian AI chỉ là ước lượng.
- **Từ Lịch về Lộ trình**: agenda card sự kiện gắn vị trí có nút "Xem lộ trình ứng tuyển" mở đúng dialog (lộ trình + CV) ngay trên trang Lịch.
- API theo envelope ADR-037; ownership qua user_id (404 chung); GET list cho refetch không reload trang.
- **(ADR-096)** Mở từ click thẻ board / link sự kiện lịch là **trang full-page** `/dashboard/board/[id]` (không còn dialog): header có nút quay lại Bảng Theo dõi, cột CV sticky cuộn riêng, đặt lịch cho bước ngay trong trang, URL dan được + back trình duyệt hoạt động.

## US-36 — Cho con AI thêm thông tin cá nhân vào ví /wallet (FDD 3.10, ADR-099)
**Là** người dùng đã kết nối trợ lý AI (PAT dán tay hoặc OAuth ADR-089), **tôi muốn** tick cấp quyền để con AI THÊM được thông tin cá nhân vào ví hồ sơ của tôi (liên hệ, kỹ năng, kinh nghiệm, học vấn…) **để** không phải tự gõ lại — nói chuyện với AI là thông tin vào đúng chỗ, mà tôi vẫn kiểm soát được AI được làm gì.

AC:
- Tạo token /mcp và consent OAuth /mcp/connect đều có **checkbox riêng "Cho AI thêm thông tin cá nhân vào ví"** — mặc định KHÔNG tick; token cũ không có scope `wallet:write` gọi tool ghi nhận `insufficient_scope` (đúng hành vi test 2026-10-27).
- Tool `add_wallet_item` chỉ làm MỘT việc: **THÊM** mục `{kind, data}` với 7 loại ví; AI không sửa/xóa được mục đã có qua MCP.
- (ADR-214/264) `get_wallet` không trả thông tin liên lạc (email/phone/ngày sinh/địa điểm); basic_info add-only thật — giá trị đã có không bị đè, response liệt kê `skippedExisting`; consent match:run không giới hạn 15p, tiêu 1 lượt/20 khi chạy thành công; `?next=` sau onboarding qua `sanitizeRedirect`; tên skill cap 200 ký tự (audit run-2 F07/F24/F25/F33/F34).
- AI thêm `basic_info` (mục đơn) thì các trường gửi vào được **GỘP** vào dữ liệu hiện có — thêm số điện thoại không làm mất tên đã lưu; `skill` trùng tên (không phân biệt hoa thường) không tạo bản sao, trả id mục cũ.
- Mọi mục thêm qua MCP đi đúng ràng buộc của UI: validate zod schema từng loại, ownership theo user, và **tự chiếu lại active profile** (ADR-041) — mục mới hiện ngay ở /wallet và các lần match sau.
- Tool `get_wallet` đọc toàn bộ ví **kèm id từng mục** để AI biết cấu trúc trước khi ghi (scope đọc profile:read, không cần scope ghi).
- Giới hạn 30 lượt ghi / 15 phút / user (bucket riêng `mcp-wallet-write`); vượt → lỗi `rate_limited` kèm thông điệp rõ ràng.
- AI **không thể tự phong trạng thái tin cậy**: skill AI thêm luôn là `extracted` (chờ tôi bấm Xác nhận trong app), nội dung mục cap 8KB; AI không có tool nào sửa/xoá dữ liệu, tạo/thu hồi token, hay chạm dữ liệu người khác.

## US-37 — Toàn bộ thao tác Bảo mật nằm trong modal Cài đặt (FDD 6.8/6.9, ADR-115)
> **Cập nhật 21/11/2026 (ADR-293):** mục Mật khẩu đã bỏ khỏi danh sách Bảo mật (còn Passkey + Phiên); link "Thu hồi mọi phiên khác" thay bằng nút "Đăng xuất mọi thiết bị khác" ngay trong màn Phiên.
**Là** người dùng đang mở popup Cài đặt, **tôi muốn** bấm Passkey/Mật khẩu/Phiên đăng nhập và thấy màn chi tiết NGAY TRONG panel phải của popup (kèm nút quay lại), **để** tôi không bị nhảy ra trang `/security` layout khác hẳn rồi phải tìm đường về — ngữ cảnh cài đặt không bao giờ bị ngắt.

AC:
- Sidebar cấp 1 modal giữ nguyên (Tài khoản / Giao diện / Bảo mật / Kết nối AI); mục Bảo mật hiển thị danh sách 3 hàng — bấm hàng nào chuyển vùng nội dung phải sang màn chi tiết hàng đó, KHÔNG điều hướng trang, KHÔNG mở modal thứ hai, KHÔNG đóng modal.
- Màn chi tiết có nút "← Bảo mật" quay lại đúng danh sách; Mật khẩu và Phiên đăng nhập tuân theo cùng mô hình; link "Thu hồi mọi phiên khác" trong màn Phiên chuyển sang màn Mật khẩu tại chỗ.
- Đóng modal / chuyển sang mục khác / đóng mở lại → trạng thái về danh sách Bảo mật (không kẹt ở màn chi tiết cũ); Esc đóng cả modal; bàn phím: vào chi tiết focus nút quay lại, quay lại focus hàng vừa mở.
- Dữ liệu (passkey, phiên, hasPassword, OAuth) tải on-demand từ `GET /api/security` khi vào mục Bảo mật; thêm/xóa passkey cập nhật danh sách TẠI CHỖ (không reload trang); đổi mật khẩu xong refetch (danh sách phiên mới thu hồi bớt); lỗi tải có nút Thử lại, không có dữ liệu giả.
- Panel chi tiết là CÙNG component với trang `/security` (`src/components/security/*`): UI, chức năng, trạng thái, xử lý nghiệp vụ (WebAuthn, đổi mật khẩu, AlertDialog xóa passkey) giữ nguyên như trước.
- Trang `/security` vẫn hoạt động như deep-link (vào URL trực tiếp / từ menu user "Bảo mật"), tab `?tab=` SSR như cũ; sau thêm/xóa passkey ở TRANG thì vẫn reload như trước.

## US-38 — Redesign Passkey Modern Minimal SaaS + Cài đặt mobile full-screen (FDD 6.8/6.9, ADR-117)
**Là** người dùng, **tôi muốn** màn Passkey có phân cấp thị giác rõ (empty state hiện đại, CTA nổi bật, thông tin bảo mật gọn một nơi) và trên mobile Cài đặt chiếm toàn màn hình thay vì modal nhỏ giữa màn hình, **để** quản lý bảo mật trên điện thoại thoải mái như một trang cài đặt thật và không phải zoom/viền chật.

AC:
- Desktop (md+): modal Cài đặt 2 cột giữ nguyên như ADR-071/115; mở Bảo mật → Passkey hiển thị header gọn (icon + mô tả + badge "Khuyến nghị"), bố cục 2 vùng: chính (trạng thái/danh sách + nhóm thêm) và phụ ("Thiết bị hỗ trợ" chips + dòng "Tùy thiết bị và trình duyệt bạn đang dùng." + block FIDO2/WebAuthn gộp, không lặp thông tin ở 2 nơi).
- Chưa có Passkey → empty state có icon fingerprint tint, tiêu đề "Chưa có Passkey", mô tả "Tạo Passkey để đăng nhập nhanh và bảo vệ tài khoản tốt hơn."; CTA "Thêm Passkey" (indigo) là nút chính duy nhất.
- Đã có Passkey → list item: tên, badge trạng thái (Đang hoạt động dot xanh / Chưa dùng), meta một dòng (tạo · đăng nhập gần nhất · ID rút gọn), nút xóa ghost; xóa có AlertDialog xác nhận (giữ nguyên).
- Nhóm thêm: input tên thiết bị không bắt buộc + CTA; mobile input full-width và CTA nằm dưới; desktop cùng hàng; loading "Đang khởi tạo…"/toast thành công/lỗi giữ theo luồng WebAuthn hiện có; KHÔNG reload trang sau thao tác (refetch).
- Mobile (< md): Cài đặt full-screen (h-dvh, chiếm toàn viewport, không viền/bo góc/backdrop ô cửa sổ); app-bar "Cài đặt" + nút đóng; nav dạng chip; nội dung cuộn 1 vùng, có safe-area; vào chi tiết Passkey thì app-bar có nút "← Bảo mật" quay lại đúng cấp; không modal lồng modal.
- Trang `/security` render CÙNG panel (SSR) — truy cập trực tiếp vẫn hoạt động, tab ?tab= như cũ; sau thêm/xóa ở trang vẫn reload như trước.
- Nghiệp vụ WebAuthn, API, backend, session không đổi; dữ liệu/thời gian luôn thật, không hardcode.
- Hoạt động ở 1440 / 1024 / 768 / 390: không cuộn ngang do UI Cài đặt, không lỗi console do thay đổi này.

## US-24 — Ngữ cảnh nghề nghiệp + bằng chứng kỹ năng (FDD 8.1–8.3, ADR-134/135/136/137)
**Là** người dùng (vừa ứng viên vừa freelance), **tôi muốn** gắn hồ sơ ví của mình với một/nhiều ngữ cảnh nghề nghiệp (occupation + specialization + track + intent) và gắn bằng chứng (tài liệu) cho kỹ năng, **để** đối chiếu và đánh giá sau này đúng theo từng nghề, không bị trộn lẫn.

AC:
- [ ] Taxonomy là dữ liệu (1 bảng tự tham chiếu), seed đầu Software Engineering; thêm nghề = import admin không sửa code.
- [ ] Một user có nhiều ngữ cảnh, 1 bản primary; API chặn trùng (user, occupation, track) và chặn specialization không thuộc occupation.
- [ ] Evidence link gắn wallet_item ↔ document; user chỉ gán được tier `self_reported`/`document_extracted`; tier cao hơn bị từ chối với `tier_not_user_assignable`; không nhận document/item của user khác.
- [ ] Toàn bộ Phase 1 sau flag `CAREER_INTEL_ENABLED` (mặc định OFF) — rollback = tắt flag.

## US-25 — Level-aware matching (FDD 8.4, ADR-148)
**Là** người dùng đã gắn ngữ cảnh nghề, **tôi muốn** kết quả đối chiếu cho biết độ phù hợp TRÌNH ĐỘ và những kỹ năng tôi có nhưng còn ở mức thấp hơn JD yêu cầu, **để** ưu tiên đúng chỗ thay vì chỉ đếm kỹ năng trùng tên.

AC:
- [ ] LLM trả `levelCompat` 0–100 + `skillLevelGaps` ({skill, requiredLevel, currentLevel} 3 mức) trong CÙNG call match — không tăng số call LLM.
- [ ] Prompt gắn thẻ <nghe_nghiep> với occupation/track + mức tự khai kèm nhãn tin cậy (đã xác nhận > tự khai/trích CV); fencing ADR-048 áp cho thẻ mới.
- [ ] skillLevelGaps chỉ chứa kỹ năng JD nhắc tới (fabrication check — vi phạm → rotate provider).
- [ ] Prefilter boost job overlap kỹ năng của nghề (khi có ngữ cảnh, flag bật).
- [ ] matches.details_json ADD COLUMN default '{}' — match cũ/UI không ngữ cảnh render như cũ; rollback = tắt flag (details không ghi).

## US-26 — Đánh giá trình độ nghề nghiệp (FDD 8.5, ADR-138/139)
**Là** người dùng đã gắn ngữ cảnh nghề, **tôi muốn** hệ thống chấm Trình độ (Career Level) theo khung năng lực có phiên bản dựa trên bằng chứng, **để** biết mình đang ở đâu và cần bổ sung gì — thay vì tự khai "Senior".

AC:
- [ ] Level qua gates (minDimensions/threshold/minCoverage/gateDimensions) đọc từ rule_set v1 (calibration: initial-heuristic); SỐ NĂM không nằm trong công thức level.
- [ ] Skill assessment: tự khai bị trần (provisional, cap proficiency) khi không evidence; thiếu hoàn toàn → insufficient_evidence; confidence tách khỏi proficiency (self-only ≤ 0.4).
- [ ] Run idempotent theo wallet_fingerprint (ví chưa đổi → reused); run mới invalidate run cũ, lịch sử giữ nguyên.
- [ ] Nghề chưa có framework → từ chối `no_framework` (không chấm mù).
- [ ] Scenario tests 1/2/6 master task xanh (8 năm không tự Senior; 20 skill tự khai không tự Advanced).
- [ ] UI Trình độ trong ví sau flag careerIntelEnabled — rollback = tắt flag.

## US-39 — Admin console v2: privacy ví + khóa/mở tài khoản + audit log + AI usage (FDD 7.1/7.2/7.9/7.10, ADR-153)
**Là** người vận hành (admin), **tôi muốn** console quản trị thao tác được lên tài khoản (khóa/mở, thu hồi phiên) có enforcement ở backend + audit log, giám sát mức dùng AI/chi phí, và xem ví user ở mức metadata mà không đụng nội dung riêng tư, **để** vận hành an toàn, minh bạch và tôn trọng quyền riêng tư người dùng.

AC:
- [ ] Migration 0018: `users.status` (active/locked, default active) + `locked_at`; bảng `admin_audit_logs` (actor = username admin, action CHECK user_lock/user_unlock/user_revoke_sessions/admin_login, result ok/error, reason ≤280, target_user_id KHÔNG FK).
- [ ] Enforcement backend: `getSessionUser` chỉ trả user active (khóa = mọi phiên chết ngay); `createSession` trả null với user locked — 5 call site (Google/GitHub callback, passkey, email verify, email-flow login) hiển thị "Tài khoản đã bị khóa" (`/login?error=account_locked`, 403 API); PAT MCP (`authenticateMcpToken`) JOIN check status.
- [ ] API `POST /api/admin/users/[id]/{lock,unlock,revoke-sessions}`: guard cookie cvm_admin + assertSameOrigin + envelope ADR-037; body `{reason?}`; no-op nếu trạng thái không đổi; 404 khi user không tồn tại; audit ghi cả result error.
- [ ] Trang chi tiết user privacy-by-default: ví CHỈ metadata (số mục theo 7 loại + % hoàn thiện = kinds có ≥1 mục / 7 + lần cập nhật cuối) — KHÔNG hiển thị nội dung mục ví, SĐT, link cá nhân; định danh giữ email/tên/ngày tham gia; block Thao tác (AlertDialog nêu hậu quả + ô lý do) + audit trail của user.
- [ ] `/admin/ai-usage`: totals 30 ngày (attempts bỏ cache-hit, ok-rate, token vào/ra, % token ước lượng), ngân sách tháng (bar 70/90/100), chart 14 ngày, bảng theo model (tháng hiện tại, chi phí = token × MODEL_PRICES), theo task, theo trạng thái, top users, lỗi gần đây (enum status — không có error text); MỌI số tiền nhãn "ước tính theo bảng giá nội bộ"; panel giới hạn quota read-only từ `llmLimits` (caption "đổi qua env + deploy").
- [ ] `/admin/audit`: bảng admin_audit_logs, lọc action/actor/result + `?target=<userId>` từ trang user, phân trang 25; empty state khi chưa có thao tác.
- [ ] Tổng quan `/admin`: thêm block AI & ngân sách + "Thao tác quản trị gần đây" (5 dòng) + feature flags read-only (`getFeatureFlags`); nav AdminLayout thêm nhóm AI + Nhật ký quản trị; mobile thêm drawer Sheet (full nav — hết gap thiếu Nguồn việc làm), bottom nav 5 mục mới.
- [ ] `/admin/users`: cột Trạng thái (Bị khóa danger chip) + filter `?status=active|locked` + tìm kiếm mở rộng qua `user_emails`.
- [ ] KHÔNG xây trong MVP (minh bạch): quota per-user override, UI edit flag, impersonation, viewer nội dung ví, nút sync (ADR-045), revoke phiên admin stateless (TTL 8h).
- [ ] Test: service audit/lock/unlock/revoke + guard (401/403) + aggregates llm_usage + getSessionUser reject locked — 28 test mới, toàn suite xanh; smoke thật: lock user đang login → API user 401 ngay, unlock → login lại được.

## US-40 — Chiến lược phỏng vấn theo từng vòng của quy trình công ty đích (FDD 3.11, ADR-163)
**Là** người dùng đã đưa một việc làm lên bảng theo dõi, **tôi muốn** mở thẻ là có ngay playbook chuẩn bị phỏng vấn bám theo đúng quy trình công ty đó đặt ra (JD nêu rõ thì theo JD, không thì dự kiến theo chuẩn vị trí và gõ nhãn rõ), **để** biết chính xác mình phải làm gì để PASS từng vòng cho tới thư mời.

AC:
- [ ] Mở `/dashboard/board/[id]`: chưa có playbook → tự sinh 1 lần (~10–30s, pane loading lấp phần nội dung còn lại với minh họa JD/CV, status + line; reduced-motion được tôn trọng), có rồi → hiện ngay từ cache; lỗi → khối lỗi inline + nút Thử lại (không toast spam).
- [ ] Playbook theo JD: JD mô tả quy trình → đúng số vòng/tên/thứ tự đó (1–8 vòng, KHÔNG ép khung); JD không nêu → 3–5 vòng dự kiến theo chuẩn loại vị trí, `processOverview` nêu rõ "dự kiến".
- [ ] Mỗi vòng có: mục tiêu vòng (kiểm tra gì/ai phỏng vấn), tiêu chí thắng, checklist chuẩn bị 2–4 mục, 1–3 câu hỏi trọng tâm kèm mẫu trả lời STAR (badge Kỹ thuật/Hành vi/Câu bẫy; câu bẫy luôn có cách hóa giải).
- [ ] Chiến lược xuyên suốt: hiring manager đang tìm gì + đúng 3 USP, mỗi USP chỉ neo kỹ năng user THẬT có (chip kỹ năng làm bằng chứng — validator chặn kỹ năng bịa); 3 câu hỏi nên hỏi lại ở vòng cuối kèm lý do ghi điểm.
- [ ] Lần đầu sinh playbook cũng seed lộ trình application_steps từ các vòng (+1 bước hệ thống "Kết quả cuối"); không seed đúp khi user bấm "Tạo lộ trình" song song.
- [ ] Chi phí: cache 7 ngày theo input-hash (JD/đối chiếu/profile/label vòng đổi → sinh lại); cache hit không tốn call; rate limit 10 lần/15p + guard ngân sách chung.
- [ ] Minh bạch: ghi chú "số liệu trong mẫu STAR là minh họa — thay số thật"; không URL, không ngày tuyệt đối ở timeline, không tên người/link bịa (validator).
- [ ] Lỗi thiếu vé theo từng việc nêu rõ cần tạo CV riêng và có CTA tạo CV ngay trong panel; lỗi không lặp ở khu tóm tắt khi chưa có vòng ứng tuyển để xem (ADR-268).
- [ ] Mobile có tab "Phỏng vấn" riêng; desktop nằm trên lộ trình; bản in CV không bị dính playbook.
- [ ] (ADR-308) Tải lại trang giữa chừng KHÔNG mất lần tạo: mở lại thấy tiếp màn "Đang tạo…" (job sinh được ghi ở server kèm tim đập) rồi playbook tự hiện khi xong; dòng trấn an "không trừ credit lần hai" ngay dưới trạng thái đang tạo.
- [ ] (ADR-308) Không bao giờ trừ credit 2 lần cho một lần tạo dang dở: POST khi job còn sống → 202 pending (không charge, không gọi LLM thêm); job chết (server bị huỷ sau khi trang rời) → báo "bị gián đoạn — credit được hoàn lại" + nút Thử lại (lần chết được hoàn, thử lại ăn cache nếu còn mới thì free).

## US-41 — Kết nối trợ lý AI bằng một nút, tự biết khi kết nối thành công (FDD 3.8, ADR-164)
**Là** người dùng muốn đưa trợ lý AI (Claude, ChatGPT, Cursor, Gemini CLI, Claude Code) vào dùng dữ liệu VIECNHANHAI, **tôi muốn** bấm một nút Kết nối trên trang /mcp là nền tảng đích mở ra với cấu hình VIECNHANHAI đã điền sẵn (hoặc gần nhất mà nền tảng đó hỗ trợ), **để** không phải tự tìm trang cài đặt, copy-dán URL theo hướng dẫn dài.

AC:
- [ ] Thẻ Claude: bấm Kết nối mở claude.ai với dialog Add custom connector đã điền sẵn tên VIECNHANHAI + endpoint (install link chính thức); user chỉ còn bấm Connect → đăng nhập VIECNHANHAI → Đồng ý.
- [ ] Thẻ Cursor: bấm Kết nối mở Cursor với dialog cài server viecnhanhai sẵn (deep link chính thức); user bấm Install; Cursor không mở (chưa cài/bản cũ) → toast báo đã copy cấu hình tay + hướng dẫn.
- [ ] Thẻ ChatGPT: bấm Kết nối mở hộp hướng dẫn tại chỗ, endpoint copy sẵn vào clipboard + nút primary "Mở ChatGPT Plugins" trong hộp thoại (OpenAI không hỗ trợ điền sẵn — UI nói rõ bước dán còn lại, không tạo cảm giác xong).
- [ ] Thẻ Gemini CLI / Claude Code: bấm mở hướng dẫn, lệnh/cấu hình copy sẵn một chạm.
- [ ] Trong lúc chờ: thẻ hiện "Đang chờ kết nối…" + việc cần làm bên nền tảng + nút Hủy; chặn bấm Kết nối lặp trên cùng thẻ; nhiều thẻ có thể chờ song song.
- [ ] Tự xác minh: khi user hoàn tất OAuth bên nền tảng rồi quay lại tab /mcp (hoặc tab đang mở), trang đối chiếu server (token OAuth còn sống khớp nền tảng) → báo "đã kết nối" + dot xanh; KHÔNG bao giờ hiện đã kết nối chỉ vì user bấm nút hay quay lại.
- [ ] Hết 15 phút không thấy kết nối → thông báo "Chưa thấy kết nối" + Thử lại + Hướng dẫn tay; lỗi mạng khi đối chiếu → thử lại thầm lặng, không báo lỗi spam.
- [ ] Attempt chờ là dữ liệu local của từng tài khoản (đăng nhập user khác không thấy/kế thừa); không ghi token/secret vào URL, localStorage hay log; đồng bộ giữa các tab đang mở /mcp.
- [ ] Endpoint khác môi trường với trang đang xem (vd. localhost dev dùng endpoint staging): hiện cảnh báo rõ + link trang /mcp của môi trường endpoint; thẻ đang chờ cũng nhắc — không để tôi chờ vô ích khi token thực ra ghi nhận ở môi trường khác.
- [ ] Kết nối thành công trước đó vẫn hiện dot xanh từ SSR (không cần chờ poll); nút "Quản lý token" dẫn tab Access tokens như cũ.

## US-42 — Dùng trang Lộ trình như một chuỗi vòng bấm được: bar ngang + panel chi tiết đúng vòng đang xem (FDD 3.9, ADR-172)
**Là** ứng viên đang chuẩn bị theo từng vòng của một vị trí, **tôi muốn** trang Lộ trình là MỘT chuỗi vòng nằm ngang trên cùng (nhìn một cái thấy cả quy trình + tiến độ) rồi đọc chi tiết + thao tác ở đúng vòng tôi đang quan tâm, **để** không phải cuộn hai danh sách dọc riêng biệt (chiến lược + tracker) và tự ghép thông tin cùng một vòng từ hai nơi.

AC:
- [ ] Trên pane có MỘT bar ngang các vòng: mỗi vòng một tile trạng thái (Đậu = xanh emerald ✓ · Rớt = đỏ ✕ · đã xong = accent ✓ · đang chọn = đen · chưa tới = vòng nét đứt + số), nối bằng mũi tên nhỏ; tile/vòng bấm được để chọn, bàn phím ←/→ di chuyển.
- [ ] Bar luôn hiện tiến bộ: chip n/N ở header + số vòng mono; vòng đã xử lý đổi màu tile ngay (optimistic, sai thì hoàn tác + toast).
- [ ] Panel dưới bar chỉ chứa CHÍNH vòng đang chọn: "Vòng này kiểm tra" trải ngang làm ngữ cảnh, bên dưới là HAI CỘT cạnh nhau (ADR-173) — trái "Việc cần làm": prep ĐÁNH SỐ từng bước (1/2/3 mono) + nút hành động của vòng (Hoàn thành/Hoàn tác, Đặt lịch, Đậu/Rớt ở vòng cuối, đổi tên/xóa qua menu); phải "Dự đoán của AI": khối "Tiêu chí thắng" + câu hỏi theo badge loại + mẫu STAR + dòng ghi rõ đây là dự đoán theo JD (vòng thật có thể khác); Prev/Next ở đáy panel.
- [ ] Tên đầy đủ của từng vòng luôn hiện trong bar và được phép xuống dòng, không cắt chữ; nếu nhiều vòng không vừa chiều ngang thì cuộn ngang để xem hết. Panel vẫn giữ tên và chi tiết vòng đang chọn.
- [ ] Đang sinh chiến lược lần đầu: pane loading lấp phần nội dung còn lại; minh họa JD/CV có chuyển động tinh tế, status tự đổi 9s/bước và một thanh loading ngang indeterminate; không render skeleton stepper/nội dung giả; lỗi → khối Thử lại.
- [ ] Khu phụ (phía dưới, hairline): tóm tắt đối chiếu + link phân tích đầy đủ, 3 USP + 3 câu hỏi ngược (gập/mở), thêm vòng tùy chỉnh, lịch đã đặt của vị trí.
- [ ] Khung lộ trình giãn hết chiều cao phần thân trang còn lại; panel vòng mở rộng theo chiều dọc và dải tóm tắt nằm sát đáy khung (ADR-269).
- [ ] Header gọn một hàng trên desktop; trạng thái thiếu vé có minh họa CV/roadmap/phỏng vấn nhiều màu với chuyển động nhẹ, tắt theo prefers-reduced-motion (ADR-270).
- [ ] Trên trang Lộ trình, bấm tên việc hoặc metadata mở chi tiết `/jobs/[id]`; lối tới tin gốc hiển thị dạng text-link, không dùng nút (ADR-271).
- [ ] Thang chữ 11/13/15/22 giữ nguyên; focus-visible rõ trên mọi nút. (ADR-223: chỉ light, tiêu chí dark mode bỏ.)

## US-43 — UX audit end-user 11-03 — batch fix (ADR-180)

Là người tìm việc dùng điện thoại, tôi muốn hoàn thành trọn vòng đời ứng tuyển (quyết định → theo dõi → tiến độ) mà không cần desktop, và các trang tự dẫn tôi tới bước kế tiếp đúng nơi tôi đang đứng.

AC:
- [ ] Trên /dashboard/board/[id]: bỏ hàng chọn cột; kéo-thả desktop giữ nguyên, kết quả offer/reject vẫn tự chuyển cột. Trên mobile không có thao tác chuyển cột thủ công (ADR-270).
- [ ] Trên /jobs/[id]: nội dung vị trí hiển thị toàn chiều ngang; trạng thái ứng tuyển là dải gọn cùng thao tác; phân tích AI thu gọn được và lộ trình vẫn xem dưới mô tả việc. Khi chưa theo dõi vẫn thêm lên bảng được; khi đã theo dõi vẫn mở lộ trình; giữ CTA tạo CV riêng (ADR-273).
- [ ] /jobs là trang "Kho việc làm" (đăng nhập + onboarded): tối đa 100 tin chưa hết hạn, mới nhất trước, mỗi hàng link chi tiết + nguồn + ngày; trống thì có empty state; vào được từ link "Kho việc làm" cạnh đếm hàng chờ ở /dashboard (link không biến mất khi tìm kiếm).
- [ ] Queue /dashboard: không còn 2 hàng cùng vị trí từ nhiều nguồn — hiển thị 1 hàng (điểm cao nhất) kèm dòng "N tin trùng tên từ nhiều nguồn — đã gộp"; budget không công bố không hiển thị "0 US$" nữa; chip kỹ năng viết hoa chuẩn ("React Native" thay "react native").
- [ ] Menu (mobile + desktop): mục "CV đã tạo" dẫn /wallet/cv (danh sách CV tailored); /profiles vẫn mở được cho link cũ.
- [ ] Thẻ board mới thêm < 1 phút hiện "Vừa thêm" (không còn "Đã thêm vừa thêm"); trang Lịch chỉ còn MỘT h1; Overview: "Xem phân tích đầy đủ" + các hàng "Tiếp theo" mở đúng /jobs/[id] của việc đó; preview CV A4 có nút zoom −/+ (60–180%, luôn 100% khi in).

## US-44 — Tách kho việc làm 2 tab Freelance | Full-time + phân ngành (ADR-181)

Là người tìm việc, tôi muốn kho việc làm tách riêng việc freelance (gig/dự án) và việc làm toàn thời gian (xin việc + phỏng vấn), và lọc theo ngành, để duyệt đúng loại cơ hội mình cần.

AC:
- [ ] /jobs có 2 tab SSR "Freelance" | "Full-time" (mặc định Full-time): Freelance = employment_type IN (freelance, contract) — gộp contract vì hình thức ngắn hạn, gần nhu cầu freelance; Full-time = IN (full_time, part_time) HOẶC NULL (tin cũ/manual).
- [ ] Giá trị lạ của `tab`/`category` trên URL/API → bỏ qua filter, không 500.
- [ ] Chips ngành (11 bucket + "Tất cả ngành") đếm bằng 1 query GROUP BY theo tab hiện tại, chỉ hiện ngành có ≥1 tin, chuyển ngành giữ nguyên tab.
- [ ] Tab Freelance rỗng → empty state kèm link sang tab Full-time; chip employment/category NULL không render.
- [ ] Mỗi job có employment_type + category: remotive map thẳng job_type + category API (nguồn duy nhất có sẵn), remoteok đoán từ title/tags (regex `\b` nguyên vẹn — "Contract Manager" vẫn full_time), freelancer/vlance = freelance, manual không điền employment_type → full_time.
- [ ] Sync lại nhiều lần không ghi đè phân loại đã backfill bằng NULL (upsert COALESCE) — verify bằng sync 2 lần liên tiếp.
- [ ] Matching (prefilter + LLM) giữ nguyên quét cả 2 loại; chỉ thêm chip employment trên queue /dashboard, overview, /jobs/[id]; GET /api/jobs nhận tab/category; MCP list_jobs filter employmentType; /admin/jobs thêm 2 dropdown.

## US-48 — Job crawl hiển thị đúng chữ, không còn ký tự escape (ADR-191)

Là người tìm việc, tôi muốn mô tả việc làm crawl về hiển thị đúng chữ (en-dash, ü, ’, xuống dòng thật) thay vì `\n` literal hay "fÃ¼r", để đọc hiểu JD đúng mà không nghi ngờ chất lượng dữ liệu.

AC:
- [ ] Job remoteok mới sync: description không còn cặp `\n` literal; mojibake kiểu "fÃ¼r"/"Youâll" sửa về "für"/"You’ll"; title/company/location không còn `&amp;`.
- [ ] Chuỗi hợp lệ chứa ký tự Latin-1 thật (tiếng Việt "Ngã Tư Ngã Sáu") KHÔNG bị sửa oan — guard >0xFF + fatal decode; text thuần ASCII bất biến.
- [ ] `POST /api/admin/jobs/repair` dọn row cũ: chỉ UPDATE dòng đổi (chạy lần 2 repaired=0), guard admin session + same-origin.
- [ ] (ADR-216) POST /api/admin/jobs/repair: LIMIT 500 theo cursor + marker jobs.text_repaired_at (idempotent thật) + audit 'job_repair' ok/error; confirm 404 ghi audit result:error; writeAdminAudit bọc .catch đúng best-effort (audit run-2 F14/F15).
- [ ] Adapter khác (remotive, manual) không đổi hành vi; test cũ remoteok/normalize vẫn xanh.

## US-45 — Onboarding 4 field xong là thấy việc phù hợp ngay (ADR-188)

Là người tìm việc mới tạo tài khoản, tôi muốn trả lời 4 câu hỏi ngắn (vai trò, kỹ năng, năm kinh nghiệm, loại hình việc) rồi vào app là thấy ngay danh sách việc phù hợp ~60%, để không phải dựng hồ sơ đầy đủ trước khi biết sản phẩm có giá trị.

AC:
- [ ] Sau đăng ký/đăng nhập lần đầu: 1 màn onboarding với 4 input (Họ tên prefill, Vai trò bắt buộc, Kỹ năng chip ≥1, Số năm KN tuỳ chọn 0-45) + chips Loại hình (Freelance/Full-time/Cả hai, mặc định Cả hai); KHÔNG block giáo dục.
- [ ] Bấm "Tìm việc phù hợp ngay" → lưu ví → /dashboard?welcome=1 tự chạy đối chiếu → thấy danh sách việc có điểm; job cùng vai trò + khớp kỹ năng thường ở dải ~55-70.
- [ ] Loại hình việc chọn Freelance/Full-time → pool đối chiếu chỉ gồm job loại đó; "Cả hai" → không lọc.
- [ ] Trong app có banner mời bổ sung kinh nghiệm/học vấn ("Bổ sung ngay" → /wallet), ẩn được và không quay lại sau khi ẩn.
- [ ] "Bỏ qua" onboarding → vẫn vào được app (không tự chạy match, thấy hướng dẫn bổ sung).

## US-46 — 3 Job AI miễn phí mỗi tài khoản, lần đầu miễn phí (ADR-189; mức 20→3 theo ADR-326; đơn vị hiển thị "Job" ADR-328)

Là chủ sản phẩm, tôi muốn mỗi tài khoản chỉ được dùng AI "tìm thêm việc" tối đa 3 Job sau lần đầu, để chi phí LLM không tăng theo tài khoản ảo; là người dùng, tôi muốn thấy rõ còn bao nhiêu Job.

AC:
- [ ] Lần chạy match ĐẦU TIÊN của tài khoản (đủ điều kiện hồ sơ) không trừ Job; từ lần sau mỗi lần chạy có gọi LLM và chấm được ≥1 việc trừ đúng 1.
- [ ] Chạy lại khi mọi việc còn trong TTL 7 ngày (không gọi LLM) hoặc hỏng hết provider → KHÔNG trừ Job.
- [ ] Hết 3 Job: nút "Tìm việc mới" (đổi tên từ "Chạy đối chiếu" — ADR-226) disabled + nhãn "Hết lượt AI tìm việc"; gọi thẳng API → 429 credits_exhausted kèm thông báo tiếng Việt; MCP run_match cũng bị chặn như web.
- [ ] Dashboard hiện "Còn X/3 Job"; toast sau lần chạy nêu số Job còn lại.
- [ ] Không có rate limit 15 phút; 3 Job/user và guard ngân sách LLM toàn hệ thống vẫn kiểm soát số lượt/chi phí (ADR-264).
## US-47 — Pixel đo lường & quảng cáo chỉ chạy sau khi tôi đồng ý (ADR-190, UI 2 tầng theo ADR-203)

Là khách truy cập, tôi muốn được hỏi trước khi trang tải script đo lường của Google/Meta/OpenAI, để dữ liệu của tôi không bị thu khi tôi chưa đồng ý — và là chủ sản phẩm, tôi cần GA4 + Meta Pixel + OpenAI Ads hoạt động ngay khi điền ID để đo chiến dịch launch.

AC:
- [ ] (ADR-203) Thẻ consent kiểu shadcn card hiện lần đầu (mobile flush inset-x-0 border-t; sm+ card nổi góc phải w-400 rounded-xl): tầng 1 có "Đồng ý tất cả" + "Tùy chỉnh cookie" ngang hàng và link "Từ chối tất cả" (parity, không giấu sau Tùy chỉnh); tầng 2 popover quyền với 2 nhóm Thống kê (GA4) / Quảng cáo (Meta + OpenAI + GTM), toggle mặc định TẮT, cookie phiên đăng nhập hiển thị "Luôn bật"; lựa chọn nhớ theo trình duyệt (JSON theo nhóm), không hỏi lại; có nút "Đặt lại lựa chọn cookie" ở /privacy (đọc được cả giá trị legacy).
- [ ] Chưa đồng ý: KHÔNG request nào tới googletagmanager/connect.facebook/bzrcdn trong Network. Đồng ý nhóm nào: pixel của nhóm đó được nạp + sự kiện PageView; nhóm bị tắt không tải gì.
- [ ] MARKETING_PIXELS_ENABLED=false hoặc cả 3 ID rỗng → không banner, không script. /admin + /mcp/connect không bao giờ có pixel; ID sai định dạng bị bỏ qua.
- [ ] /privacy 1.1 nêu rõ 2 nhóm cookie + cách rút lại đồng ý; CSP đủ host 3 vendor (không lỗi violation console).
- [ ] ID cấu hình qua wrangler.jsonc vars (đủ local/staging/production), không bị deploy xoá (không dùng dashboard vars).


## US-49 — Job AI dùng chung: 3 Job miễn phí, mỗi lần chạy AI trừ 1 Job (ADR-197 → ADR-285; mức 20→3 theo ADR-326; đổi tên hiển thị credit→Job ADR-328)

Là người tìm việc, tôi muốn một đơn vị "credit" duy nhất dùng cho mọi tính năng AI để luôn biết chính xác mình còn bao nhiêu và mỗi thao tác tốn bao nhiêu; là chủ sản phẩm, tôi muốn chi phí AI trần theo từng lần chạy và mô hình bán đơn giản dễ giải thích.

AC:
- [ ] Tài khoản mới có 3 Job AI (ADR-326); dashboard/overview//credits hiện MỘT số dư Job chung (đơn vị hiển thị "Job" — ADR-328).
- [ ] (ADR-285) Mỗi lần chạy AI trừ đúng 1 credit: quét "Tìm việc mới" (lần đầu miễn phí) và MỖI lần sinh mới kết quả (chiến lược phỏng vấn / lộ trình / kế hoạch / CV riêng / chấm lại điểm) — tạo lại tốn thêm, không còn vé 30 ngày hay cap số lần.
- [ ] Cache còn mới (input không đổi) trả kết quả free; LLM hỏng → hoàn credit + thông báo "đã hoàn lại"; trừ atomic không âm kể cả request song song.
- [ ] Hết Job: 429 credits_exhausted (mã máy giữ nguyên theo ADR-328) kèm CTA "Nạp Job" → /upgrade; đơn đã thanh toán cộng đúng số Job vào cùng pool (E2E local: webhook → +N).
- [ ] Mở trang Lộ trình ứng tuyển KHÔNG tự tốn credit — hero CTA + dialog "1 credit/lần tạo" xác nhận trước khi sinh.
- [ ] Migration 0026: user cũ được cộng dồn số dư vé việc cũ vào credit; bảng followup_tickets bị drop; không còn code nào đọc followup_credits.
- [ ] (ADR-308) Bất biến "một lần sinh hoặc cho kết quả hoặc được hoàn credit": lần sinh dang dở (tải lại trang/xoá vị trí giữa chừng/Lỗi ngoài LLM) đều được hoàn đúng MỘT lần (liên kết debit gốc qua related_tx_id, dấu refunded_at chống hoàn lặp); trừ credit + ghi sổ cái của đường có job nằm trong cùng một transaction.

- [ ] (ADR-311) Trang /upgrade dạng card action-first theo pricing ChatGPT và đẹp hơn: CTA nằm TRÊN giá, giá số to kèm "một lần · đã gồm VAT" + đơn giá/credit, lợi ích per-feature icon màu tím, badge "TIẾT KIỆM X%" là số thật, chỉ MỘT nguồn số dư ở header — chip "Số dư: N credit" (ADR-313 bỏ dòng ngữ cảnh trùng); nhấn Mua vẫn tạo đơn → /checkout/:code như cũ; gói tiết kiệm: badge "Tiết kiệm" + dòng "rẻ hơn … mỗi Job so với gói base" trong checklist thẻ (ADR-312 → ADR-345: ĐÃ BỎ giá gạch mua-lẻ + chip −N% cạnh giá vì chưa từng là giá bán thật của gói).
- [ ] (ADR-344) Trang /pricing mô tả đúng mô hình Job: tạo tài khoản được 3 Job miễn phí, mỗi lần chạy AI (kể cả quét việc sau lần đầu) tốn 1 Job; KHÔNG có câu "quét việc luôn miễn phí" hay "mỗi việc là một trọn bộ" (mô hình vé việc cũ) ở bất kỳ đâu trên trang, kể cả meta/og description.

## US-50 — Mua gói việc bằng chuyển khoản QR, tự động xác nhận trong ~1 phút (ADR-198)

Là người dùng, tôi muốn mua thêm gói việc bằng chuyển khoản QR ngân hàng và được cộng việc tự động ngay khi tiền về, để không phải chờ ai duyệt tay; là chủ sản phẩm, tôi muốn bán hàng đóng/mở bằng một biến cấu hình cho tới khi giá được duyệt.

AC:
- [ ] /pricing (công khai) giải thích 1 đơn vị "việc" + 2 gói từ vars giá; BILLING_ENABLED=false → nút "Sắp mở bán", POST /api/orders → 503 billing_disabled.
- [ ] Đăng nhập + bấm mua → đơn pending mã memo VNH+5 (TTL 5 phút, tái dùng đơn pending cùng gói) → /checkout/[code] hiện QR VietQR (đúng STK/số tiền/nội dung) ở đầu trang, không có header giới thiệu dư; thông tin nhận tiền có nút copy, countdown và trạng thái cập nhật tự động. Bố cục responsive, hiệu ứng thanh toán tôn trọng `prefers-reduced-motion` (ADR-318/319/321); button hủy và xác nhận nêu rõ tác động; state hết hạn có minh họa, nêu rõ cách xử lý nếu đã chuyển tiền và đưa ra tạo đơn mới hoặc liên hệ hỗ trợ (ADR-322). (ADR-225: mua chuyển vào trong app — xem US-52; route /upgrade từ ADR-235)
- [ ] Chuyển khoản đúng mã + đúng số tiền → webhook SePay tự đối soát → trang tự chuyển "Đã thanh toán +N việc" (poll 4s) mà không cần reload.
- [ ] (ADR-247) Khi backend xác nhận đơn `paid`, trang checkout hiển thị xác nhận hoàn tất, gói/giá/mã memo/số vé/thời điểm (nếu có) và CTA tới /credits; trạng thái pending/mismatch/expired/cancelled giữ đúng ý nghĩa hiện tại.
- [ ] (ADR-356) Trang /checkout/[code] không báo lỗi hydration: lần render đầu của khối thanh toán dùng đúng mốc thời gian server gửi kèm HTML (`serverNow`), đồng hồ thật chỉ chạy sau khi mount — không vẽ lại khối QR/tiến trình; đếm ngược vẫn tick mỗi giây, hết hạn vẫn ẩn QR.
- [ ] (ADR-215) /privacy v1.3 công bố dữ liệu giao dịch + 2 bên thứ ba thanh toán (QR/đối soát); sổ sepay purge bản ghi không khớp đơn sau 90 ngày (cron); title /cv/[id] không còn họ tên (pixel khỏi nhận PII); tài khoản đăng ký không bao giờ verify quá 7 ngày bị dọn (audit run-2 F08/F09/F10/F16).
- [ ] (ADR-212) Đối soát tiền cứng hóa: webhook hết hạn đơn trước khớp memo + fail-closed tài khoản nhận + cap payload; sai số tiền KHÔNG khóa auto-pay (bỏ markMismatch); admin duyệt được cả đơn expired; manualConfirm atomic; bumpTicketGen cap SQL; credit match tiêu-trước + hoàn khi rỗng; giá var strict chữ số (audit run-2 F05/F06/F17–F22).
- [ ] Sai số tiền → đơn chuyển "chờ kiểm tra" (mismatch), KHÔNG cộng việc; admin duyệt tay mới cộng.
- [ ] Webhook trùng (SePay retry) không cộng đôi; giao dịch không khớp đơn nào vẫn được ghi lại cho admin đối soát.
- [ ] (ADR-297) Owner test được luồng mua trên prod bằng SePay Test mode: webhook testmode thứ hai (cùng key, chỉ tài khoản sandbox) + allowlist STK nhận `SEPAY_WEBHOOK_ACCOUNTS` (BIDV thật + VPBank 0000000001) — giao dịch giả lập tự đối soát + cộng credit như thật, hiện chip "Giả lập (test)" ở /admin/payments; người ngoài không có key 48-hex nên không thể fake.
- [ ] Chưa đăng nhập: /checkout → /login?redirect=...; đơn của user khác → về /pricing (không lộ).

## US-52 — Mua gói việc ngay trong app, mọi lối vào đều có nút nạp 1-click (ADR-225)

Là người dùng đang ở trong app, tôi muốn mua thêm gói việc mà không bị đẩy ra trang marketing, và ngay khi hết vé việc khi tạo CV cũng thấy ngay nút nạp, để không gián đoạn hành trình săn việc ở thời điểm tôi sẵn sàng chi tiền nhất.

AC:
- [ ] /upgrade (đổi tên từ /nap-viec, ADR-235; private, không ép onboarding): hiện số dư (X việc · Y lượt AI) và 2 gói; card cho thấy nổi bật số việc trong gói và đơn giá chính xác, gói tiết kiệm có badge; giá đứng trước CTA; bấm CTA tạo đơn → trang checkout riêng với QR VietQR, TTL 5 phút và tự cập nhật trạng thái (ADR-230/256/258/279).
- [ ] CTA /pricing: đã đăng nhập → /upgrade?pack=… chọn sẵn gói; chưa đăng nhập → login giữ intent (?redirect= có query pack, encodeURIComponent).
- [ ] ?code= chuyển thẳng tới trang checkout của đơn đó; đơn của user khác → về bước chọn (không lộ).
- [ ] Chip "việc" trên /dashboard click-được mọi lúc (không chỉ khi về 0) → /upgrade.
- [ ] Hết vé việc khi tạo CV (jobs/[id], board, apply-brief, batch): toast/dialog lỗi có nút "Nâng cấp" → /upgrade — không còn chỉ câu chữ "xem trang Giá cả".
- [ ] BILLING_ENABLED=false → /upgrade hiện thông báo chưa mở bán; backend/webhook/đối soát giữ nguyên ADR-198/212.
- [ ] (ADR-354) Bản v2 business SaaS: header gọn + link "Xem số dư & lượt dùng"; DẢI TÌNH HÌNH ba ô (Job còn lại · ≈ còn đủ N ngày · Nhịp dùng) với dải cảnh báo sắp hết (amber)/đã hết (đỏ) phía trên — chỉ với tài khoản đã bắt đầu dùng (có lượt chạy thành công bất kỳ tháng nào hoặc có đơn); hai card phẳng viền 1px, nút "Mua Gói N Job" đứng trước giá, gói tiết kiệm là pill gradient + badge "Tiết kiệm", gói cơ bản nút viền + badge "Mua lẻ"; cạnh giá "≈ đủ thêm ~N ngày" (chưa chạy AI thì không hiện); nút và giá hai gói thẳng hàng từ 768px; mobile dải một hàng ba ô. Phần trình bày này được ADR-355 điều chỉnh.
- [ ] (ADR-355) `/upgrade` chỉ gồm header gọn, hai card gói và ba cam kết thanh toán; bỏ link /credits, dải tình hình, cảnh báo số dư và ước tính nhịp dùng khỏi trang, card và dialog. Card thể hiện giá bên trái và số Job + đơn giá bên phải, xếp dọc khi hẹp; `/credits` vẫn giữ thống kê nhịp dùng.

## US-51 — Admin đối soát thanh toán: xem đơn, duyệt tay giao dịch lệch (ADR-198)

Là quản trị, tôi muốn xem mọi đơn gói việc + giao dịch SePay chưa khớp và duyệt tay khi người mua chuyển lệch tiền/sai nội dung, để tiền thật của khách không bao giờ kẹt.

AC:
- [ ] /admin/payments: tabs trạng thái (chờ/lệch/đã trả/hết hạn), grid list đơn (mã, người mua, gói, giá, số tiền nhận, trạng thái, ngày) — sai tiền highlighted.
- [ ] Duyệt tay đơn pending/mismatch: AlertDialog xác nhận → API guard admin + same-origin + audit order_confirm; bấm lần 2 KHÔNG cộng đôi.
- [ ] Section "Webhook chưa khớp đơn nào": nội dung chuyển khoản, mã trích, số tiền, txn/bank — để đối soát thủ công.
- [ ] (ADR-242) Mỗi dòng sổ giao dịch mở ra panel ĐỦ mọi trường sepay_transactions (tài khoản, VA, mã tham chiếu, giờ ngân hàng, số dư lũy kế…) + JSON gốc SePay gửi về NGUYÊN VĂN (field ngoài schema vẫn giữ) — webhook lưu payload trước khi zod strip.
- [ ] (ADR-248/249) Một bảng đối soát kết hợp giao dịch SePay và đơn mua. Dòng giao dịch có dữ liệu ngân hàng và giờ giao dịch; dòng chỉ có đơn ghi rõ chưa có webhook, dùng giờ tạo đơn và không trình bày thông tin đơn như dữ liệu giao dịch. Dữ liệu người mua theo mã chỉ là gợi ý; chi tiết giữ payload gốc và thao tác duyệt tay.
- [ ] (ADR-246) Giao dịch tiền về trúng mã đơn ĐÃ HỦY hiển thị "mã đơn + Đã hủy" (gắn đơn), KHÔNG nằm trong "Chưa khớp" — chưa khớp chỉ dành cho tiền không xác định được đơn.
- [ ] Mọi thao tác ghi admin_audit_logs (actor, action order_confirm, result).

## US-52 — Người dùng thấy kênh liên hệ pháp lý của chủ site (ADR-205)

Là người dùng, tôi muốn thấy địa chỉ email liên hệ của chủ site ở mọi trang công khai và trong chính sách bảo vệ dữ liệu, để biết gửi yêu cầu dữ liệu cá nhân (xem/sửa/xóa/rút đồng ý) hoặc khiếu nại đi đâu.

AC:
- [ ] /privacy mục 1 hiển thị support@viecnhanhai.com làm kênh tiếp nhận yêu cầu (bản 1.2 · 10/11/2026).
- [ ] Footer index/pricing/privacy đều có mailto support@viecnhanhai.com ngang hàng các link chính sách.

## US-53 — Người dùng tự xoá tài khoản trong Cài đặt (ADR-206)

Là người dùng, tôi muốn tự xoá vĩnh viễn tài khoản và toàn bộ dữ liệu của mình ngay trong Cài đặt, để thực hiện quyền xoá dữ liệu mà không phải chờ email.

AC:
- [ ] Cài đặt → Tài khoản có "Xoá tài khoản" (vùng destructive) → AlertDialog nêu rõ cái gì bị xoá vĩnh viễn và cái gì giữ lại (đơn mua chỉ còn chứng từ kế toán, không PII).
- [ ] (ADR-220) DELETE /api/account yêu cầu xác nhận: step-up passkey khi có passkey / nhập lại mật khẩu với tài khoản mật khẩu / OAuth-only đi qua session+same-origin; rate limit 5/15p; client hỏi server method rồi thu thập (403 confirmation_required). Kèm vá run-3: manualConfirm chống double-credit bằng meta nonce; match/run_match hoàn credit trên mọi đường lỗi sau consume; usedCredit nguyên tử qua RETURNING.
- [ ] DELETE /api/account: guard session + same-origin (ADR-037); dọn R2 2 prefix cvs/ + users/; D1 batch xoá tay followup_tickets/passkey_challenges rồi users (còn lại cascade FK); giữ orders/sepay/admin_audit_logs — riêng `orders.meta_json` (nguyên bản tin SePay do markPaid ghi) bị ghi đè bằng marker `{scrubbed: account_deleted}` ngay trong cùng batch, trước DELETE users (ADR-346); cột chứng từ (txn id, số tiền, paid_at) giữ nguyên, đơn user khác không bị đụng.
- [ ] Sau khi xoá: cookie session bị clear, về trang chủ; mọi phiên chết ngay; gọi lại 401 (idempotent).
- [ ] R2 lỗi giữa chừng → 503, account còn nguyên để thử lại (không xoá nửa vời).

## US-54 — Người dùng xem Điều khoản sử dụng trước/khi đăng ký (ADR-207)

Là người dùng, tôi muốn đọc Điều khoản sử dụng của dịch vụ (tài khoản, gói việc, hoàn tiền, nội dung AI) và đồng ý rõ ràng lúc đăng ký, để biết quyền và nghĩa vụ của mình trước khi trả tiền.

AC:
- [ ] /terms công khai 10 mục tiếng Việt, phiên bản + ngày cập nhật ở đầu trang; không cần đăng nhập.
- [ ] Checkbox đăng ký đồng ý cả Điều khoản sử dụng lẫn Chính sách bảo vệ dữ liệu (2 link riêng, target _blank); nút vẫn disabled khi chưa tick (ADR-201 giữ nguyên).
- [ ] Footer index/pricing/privacy/terms đều dẫn tới /terms; sitemap.xml + robots.txt có /terms.
- [ ] /terms nêu: hoàn tiền 7 ngày làm việc khi lỗi kỹ thuật, khiếu nại support@ xác nhận trong 3 ngày làm việc, nội dung AI chỉ tham khảo, trần bồi thường = tiền gói 30 ngày.
- [ ] (ADR-344) Mục 10: bản mới áp dụng từ ngày nêu ở đầu trang + thông báo trước ít nhất 07 ngày cho thay đổi lớn + quyền chấm dứt và xoá tài khoản; đồng ý xử lý dữ liệu cá nhân được xin lại riêng theo /privacy. KHÔNG có câu nào coi việc tiếp tục sử dụng là đồng ý (Điều 9 khoản 4 điểm d Luật 91/2025). Phiên bản điều khoản 1.2 · 23/11/2026.

## US-55 — Người dùng xem thống kê lượt dùng & credit của mình (ADR-224)

Là người dùng, tôi muốn một trang riêng xem số dư, vé đang mở, lịch sử mua và tổng hợp sử dụng AI tháng này — đồng thời biết rõ dữ liệu nào chưa có nhật ký chi tiết — để hiểu quyền lợi hiện tại mà không phải đoán từ chip nhỏ trên dashboard.

AC:
- [ ] (ADR-243) `/credits` có header rõ cấp bậc; AI hiển thị `{còn}/{20}`, đã dùng, tỷ lệ còn và quota visualization; vé việc có số dư riêng, không progress giả, nêu ngắn gọn thời điểm tiêu thụ và hạn 30 ngày; CTA Nạp việc cân đối với header.
- [ ] Vé đang mở hiển thị tiêu đề việc + công ty, ngày còn lại (warn khi ≤7 ngày), tiến độ 5 hạng mục dạng x/3 + progress bar; ẩn cả section khi không có vé đang mở.
- [ ] "Lịch sử giao dịch" 20 đơn gần nhất: bảng LUÔN hiển thị (ADR-296 bỏ disclosure), cột phẳng mã VNH (mono) / gói + credit / số tiền (phải, tabular) / trạng thái badge ngữ nghĩa / ngày, footer "Hiển thị n/20 giao dịch gần nhất"; đơn pending có link "Tiếp tục" → /upgrade?code=…; mobile mỗi đơn 3 dòng dễ scan.
- [ ] (ADR-243) Usage Activity là khu vực tra cứu chính, hiển thị tổng lượt chạy AI thành công theo tính năng trong tháng, không tính cache; ghi rõ đó là tổng hợp, có thể gồm lượt miễn phí/đã hoàn, không phải lịch sử từng khoản trừ. (ADR-296) Trình bày bảng bar ngang dày: tên tính năng | bar tỷ lệ max | lượt | % tổng, header strip chip tháng + tổng lượt.
- [ ] Không dựng event log từ `llm_usage` hoặc counter vé: schema hiện tại không ghi nhận chính xác debit/refund/từng lần dùng vé. Data contract event ledger append-only được đề xuất trong ADR-243; cần yêu cầu backend riêng trước khi bổ sung lịch sử chi tiết, filter hoặc phân trang.
- [ ] CTA "Nâng cấp" → /upgrade khi bán hàng bật (BILLING_ENABLED; nhãn ADR-235); chip "X/20 lượt AI" trên /dashboard link sang /credits; nav "Lượt dùng" nhóm Ví & hồ sơ (desktop + drawer mobile).
- [ ] (ADR-238/239) Menu tài khoản (sidebar desktop và drawer mobile) hiển thị nhãn `Credits usage`, số lượt AI còn lại dạng `x/20` kèm progress bar và số vé việc; không điều hướng khi xem số dư.
- [ ] GET /api/credits/overview trả cùng payload (composition layer credits-stats.ts) cho tái dùng sau này (MCP/widget).
- [ ] Mobile flush (HC#12), desktop dùng rộng (HC#12b), mọi giá trị hiển thị precompute ở frontmatter (HC#13).
- [ ] (ADR-244) Mobile chỉ hiển thị một quota visualization cho AI, balance vé không lặp status chip/counter rỗng, Activity list full-width dễ scan. (ADR-296) Trình bày business dashboard: card trắng trung tính + micro-label uppercase, số dư "N credit còn lại" + bar phần còn "Còn X/20 · Y%" (bỏ ring gauge + card tint), badge amber "Sắp hết" khi ≤3, note nạp vượt mức miễn phí, metric strip (đã dùng tháng / giao dịch / đơn chờ) trong card số dư, card "Cách tính credit" 5/12 cột phải. → Phần trình bày ADR-296 được ADR-353 thay thế, xem AC bên dưới.
- [ ] (ADR-353) Trang `/credits` theo phong cách business SaaS: card trắng viền 1px bo 8px, không gradient nền, không bóng đổ, một màu nhấn; H1 "Số dư Job" + một câu mô tả + đúng một nút chính "Nạp Job" (pill gradient theo ADR-348/350), ẩn khi bán hàng tắt.
- [ ] (ADR-353) Card Tổng quan: số dư + meter mỗi Job một vạch (miễn phí nhạt, đã nạp đậm; trên 50 Job là thanh tỉ lệ) + ba ô: đã dùng tháng này (kèm nhịp ≈ x Job mỗi ngày), dự kiến còn đủ (~N ngày · đến khoảng dd/mm; "—" khi chưa có dữ liệu), đơn chờ thanh toán (link "Tiếp tục thanh toán →").
- [ ] (ADR-353) Dải cảnh báo nguyên chiều ngang phía trên card khi còn ≤ 3 Job (amber) hoặc 0 Job (đỏ), kèm nút viền "Nạp Job ngay"; không báo với tài khoản chưa từng dùng.
- [ ] (ADR-353) Lượt dùng theo ngày có chọn kỳ (7 ngày / 30 ngày / Tháng này) bằng link `?ky=`, không client JS; ngày cắt theo giờ Việt Nam; tooltip hover bằng CSS; dữ liệu từng ngày có bản chữ cho trình đọc màn hình; kỳ chưa có lượt chạy hiện empty state + nút "Tìm việc ngay".
- [ ] (ADR-353) Bảng theo tính năng chỉ liệt kê tính năng có lượt chạy; card "Gói nạp Job / Thanh toán / Cách tính Job" lấy giá từ `listPacks` (không ghi cứng).
- [ ] (ADR-353) Bảng giao dịch: cột Nội dung | Ngày (giờ Việt Nam) | Số tiền | Trạng thái | Thao tác; đơn chờ có link "Thanh toán"; badge đạt tương phản ≥ 4,5:1.
- [ ] (ADR-353) Mobile 390/320 không tràn ngang (HC#12), desktop dùng rộng (HC#12b), mọi giá trị hiển thị precompute ở frontmatter (HC#13).

## US-56 — Admin hoàn tiền & sổ cái credit; hệ thống không im lặng khi tiền vào chưa đối soát (ADR-299)

Là admin/owner, tôi muốn mọi biến thiên credit đều có sổ cái append-only, hoàn được tiền cho đơn đã thanh toán, và được cảnh báo khi tiền vào STK thật mà không tự đối soát — để xử lý khiếu nại payer và không để tiền thật trôi im lặng.

AC:
- [ ] (ADR-299) Mọi consume/refund credit AI ghi 1 dòng `credit_transactions` (delta, reason usage/usage_refund, task, related_tx_id liên kết debit gốc, balance_after); topup/topup_manual/refund/grant_signup ghi nguyên tử cùng balance mutation; migration 0028 backfill số dư để SUM(delta) = balance.
- [ ] (ADR-299) Admin hoàn tiền đơn paid: nút "Hoàn tiền" ở /admin/payments yêu cầu LÝ DO (3–280 ký tự, ghi audit `order_refund`) → đơn 'refunded' + trừ đúng credit + dòng ledger 'refund'; hoàn lần 2 bị chặn (nonce); user không còn đủ credit → chặn trừ khi chọn "trừ tối đa phần còn lại" (force) — không bao giờ âm số dư.
- [ ] (ADR-299) Webhook SePay: payload có status != 1 (không completed) → chỉ ghi sổ, KHÔNG cộng credit.
- [ ] (ADR-299) Tiền vào STK thật không auto-pay (sai tiền / không khớp mã / đơn hết hạn / đơn đã hủy) → email alert đến ADMIN_ALERT_EMAIL + console.warn; STK sandbox test mode không alert; thiếu cấu hình email = chỉ console.warn; alert không bao giờ làm webhook fail.
- [ ] Người mua xem lại /checkout/:code hoặc /credits thấy trạng thái "Đã hoàn tiền" rõ ràng; /admin/payments có tab lọc "Đã hoàn tiền" + badge.
- [ ] Truy vấn đối soát SUM(delta) vs users.match_credits khả thi (ghi trong ADR-299).

## US-57 — Cài app lên màn hình chính không qua store; offline thấy trang hướng dẫn thay vì lỗi trống (ADR-320)

Là người tìm việc dùng điện thoại, tôi muốn cài Việc Nhanh AI lên màn hình chính như một app thật — để quay lại ứng tuyển nhanh thay vì gõ URL mỗi lần, và khi mất mạng tôi vẫn thấy thông báo dễ hiểu thay vì trang lỗi trình duyệt.

AC:
- [ ] Chrome/Edge/Android: DevTools Application → Manifest không lỗi installability; menu trình duyệt có "Cài ứng dụng"; cài xong mở standalone vào /overview với icon tile tối + spark, không thanh địa chỉ.
- [ ] iOS Safari: Share → "Thêm vào Màn hình chính" dùng icon apple-touch 180px, mở standalone.
- [ ] Đã cài + mất mạng: navigation trả về trang offline "Mất kết nối" có nút Thử lại; có mạng lại thì mọi thứ hoạt động bình thường.
- [ ] Service worker KHÔNG bao giờ cache HTML navigation hay /api/* (trang SSR có session) — chỉ static hash /_astro/*, fonts, icons; thay đổi manifest/sw phải bump VERSION để client nhận bản mới.
- [ ] Không đăng ký service worker trên localhost (tránh phá dev).
- [ ] Mở app đã cài (standalone): thấy boot splash nền trắng app + katana bolt navy + wordmark khoảng 0,5–2,5s rồi fade vào trang thật; KHÔNG có khoảng nền trắng trống giữa splash OS và splash (boot page tĩnh /boot — ADR-329); điều hướng trong app KHÔNG hiện lại (1 lần/session); browser thường không thấy gì (ADR-325).

## US-58 — Thêm vòng phỏng vấn AI vào lịch một chạm, mở Google Calendar ngay tại chỗ (FDD 3.12, ADR-324)

Là người dùng đang theo playbook phỏng vấn, tôi muốn đưa vòng phỏng vấn (kể cả vòng chỉ AI dự đoán, chưa có trên tracker) vào lịch của app ngay từ trang lộ trình, và mở sự kiện đó sẵn trong Google Calendar — để không phải ghi chú lại rồi tự tạo lịch tay bên ngoài.

AC:
- [ ] Trên `/dashboard/board/[id]`: vòng có bước tracker giữ nút "Đặt lịch" như cũ; vòng CHỈ do AI dự đoán (không có bước) cũng có nút "Đặt lịch" cùng vị trí/phong cách.
- [ ] Dialog điền sẵn: loại "Phỏng vấn", tên "Tên vòng · Tên việc", ghi chú Mục tiêu/Chiến thuật/Chuẩn bị — mọi nội dung lấy nguyên văn từ playbook, không bịa thêm; dòng gợi ý thời gian của AI hiển thị dạng text, KHÔNG tự điền ngày.
- [ ] Ngày giờ mặc định hợp lý (kỳ sau 09:00), user chỉnh được; lưu xong dialog chuyển trạng thái "Đã thêm vào lịch" kèm link "Mở trong Google Calendar →" (tab mới) + nút đóng — cả flow bước tracker lẫn flow vòng AI đều có trạng thái này.
- [ ] Trên `/dashboard/calendar`, dialog chi tiết MỌI sự kiện có link "Mở trong Google Calendar" (tab mới, timezone Asia/Ho_Chi_Minh; sự kiện loại hạn chốt chuyển thành cả ngày, loại khác slot 30 phút); sự kiện thiếu thời gian hợp lệ thì ẩn link.
- [ ] Link là URL template chính thức của Google, không OAuth/không lưu token — bản Google do user tự lưu, app không đồng bộ sửa/xóa hai phía (đồng bộ thật chờ quyết định riêng theo audit Calendar 21-11).
- [ ] Unit test helper URL (slot 30 phút / all-day ngày kế / qua tháng cuối ngày / startsAt sai định dạng ẩn link / truncate tiêu đề-ghi chú) ở `src/lib/gcal.test.ts`.

## US-59 — Xác nhận mua gói trước khi sang trang thanh toán (FDD 9.4, ADR-331)

Là người mua gói Job, tôi muốn thấy dialog tóm tắt gói + giá trước khi đơn được tạo — để chốt đúng gói mình muốn và biết trước cách thanh toán hoạt động, thay vì bị chuyển thẳng sang trang chuyển khoản.

AC:
- [ ] Bấm "Mua …" trên card gói chỉ mở dialog xác nhận; KHÔNG gọi API tạo đơn ở bước này.
- [ ] (ADR-354) Dialog PHẲNG theo ngôn ngữ business SaaS của /upgrade v2: minh họa phẳng vé +N Job → mũi tên đứt → khung QR + pill 05:00, không eyebrow chip, tiêu đề "Mua gói N Job?" (thay hero gradient + animation của ADR-331).
- [ ] Bảng chi phí 3 dòng: +N Job không hết hạn · giá đã gồm VAT (chỉ giá bán thật của gói — không giá gạch hay chip giảm giá, ADR-345) · đơn giá đ/Job — số liệu mono tabular, tính động từ packs (ADR-355 bỏ dòng ước tính).
- [ ] Meta an toàn nêu rõ: chưa trừ tiền lúc này, chuyển khoản QR tự xác nhận khoảng 1 phút, đơn được giữ 5 phút.
- [ ] "Tiếp tục thanh toán" mới POST /api/orders (spinner "Đang tạo đơn…", khóa cả hai nút khi đang chạy); lỗi hiển thị trong dialog; thành công redirect /checkout/:code như cũ; "Quay lại"/Esc đóng dialog không tạo đơn (ADR-354) đóng xong focus trả về nút "Mua…" đã bấm.
- [ ] Mobile: hai nút full-width, tap ≥44px, không Card lồng.

## US-60 — Loading state khớp đúng layout nội dung thật, không giật khung khi dữ liệu về (FDD 6.17, ADR-334)

Là người dùng chờ dữ liệu tải (danh sách, panel, feed), tôi muốn thấy skeleton có hình học khớp chính xác nội dung sắp xuất hiện và chuyển tiếp mượt vào nội dung thật — để không bị giật layout (CLS) và biết ngay dữ liệu đang về đâu.

AC:
- [ ] Bone có children → khớp CHÍNH XÁC khối content thật (children render tàng hình chỉ để đo kích thước); không children → set kích thước qua className như shadcn skeleton.
- [ ] Shimmer sweep chạy compositor-only (thuần transform), tự pause khi bone ra khỏi viewport hoặc `animate={false}`, tôn trọng prefers-reduced-motion (bone tĩnh).
- [ ] `SkeletonReveal`: handoff 1 khối — skeleton overlay bị wipe trái→phải (clip-path) lộ content bên dưới, overlay unmount sau wipe, không layout shift.
- [ ] `SkeletonResolveList/Row`: nhiều hàng chia sẻ 1 cờ loading, crossfade stagger theo index (content fade-in + overlay fade-out), content chiếm layout ngay từ đầu (zero CLS).
- [ ] Dùng được cả trong island React lẫn trang .astro (SSR tĩnh: sweep vẫn chạy vì là CSS thuần; gating viewport chỉ hiệu lực sau khi hydrate).

## US-61 — Chuyển tab trên PWA mobile không còn đứng im mấy giây (FDD 6.18, ADR-338)

Là người dùng PWA trên mobile, tôi muốn bấm chuyển tab là thấy phản hồi ngay và trang mới hiện nhanh — thay vì trang cũ đứng im vài giây rồi mới nhảy.

AC:
- [ ] Sau khi trang tải xong, HTML các trang nav được prefetch nền (idle, tuần tự 350ms/đường dẫn, bỏ qua khi save-data/offline/ẩn tab).
- [ ] Bấm link nội bộ: thanh progress mỏng 3px hiện sau 150ms (không flash khi navigation được phục vụ tức thì từ micro-cache), biến mất khi trang mới bắt đầu.
- [ ] Navigation vào trang vừa prefetch (< 45s) được phục vụ NGAY từ SW micro-cache kèm revalidate nền; entry quá TTL thì đi mạng như cũ.
- [ ] Không bao giờ lưu/phục vụ HTML redirect (302 login) làm nội dung trang; logout thành công xóa sạch micro-cache.
- [ ] Tab Settings popup: đang tải chunk lazy / đang fetch data hiển thị skeleton hàng (icon tròn + nhãn + mô tả) thay vì chữ "Đang tải…".

## US-62 — Vào trang nào cũng thấy khung ngay, dữ liệu tự điền vào đúng chỗ (FDD 6.19, ADR-351)

Là người dùng đã đăng nhập, tôi muốn bấm vào bất kỳ trang nào (Tổng quan, Việc làm, Kho việc, chi tiết việc, CV đã lưu, Số dư Job, Lịch, Bảo mật, Kết nối AI…) là thấy ngay khung trang và vùng dữ liệu đang tải — thay vì nhìn màn hình đứng im chờ server query xong mới trả trang.

AC:
- [ ] Server trả shell trang ngay (TTFB chỉ còn bước xác thực phiên): khung trang, tiêu đề, phần tĩnh hiện lập tức; không còn query dữ liệu trang trong frontmatter `.astro`.
- [ ] Vùng dữ liệu chưa về hiển thị skeleton NGAY trong HTML (không cần chờ JS); khi dữ liệu về, content thay vào ĐÚNG vị trí bone — không giật khung (0 CLS tại chỗ handoff), hiệu ứng fade theo stagger hoặc wipe trái→phải.
- [ ] Skeleton là chính view thật render với dữ liệu mẫu (Bone): cùng grid, cùng số cột, cùng kích thước khung như content cuối; chỉ phần phụ thuộc dữ liệu là bone, chữ tĩnh (tiêu đề card, header bảng, chú thích) hiện ngay.
- [ ] Dữ liệu được bắt đầu fetch ngay lúc tải shell (PreloadData), không fetch trùng giữa các vùng cùng endpoint.
- [ ] Lỗi tải dữ liệu: vùng đó hiện câu lỗi tiếng Việt + nút "Thử lại"; thử lại thành công thì hiện content; phiên hết hạn (401) thì về trang đăng nhập giữ đường dẫn.
- [ ] Badge sidebar (việc chờ quyết định, lịch 7 ngày tới) vẫn đúng số, tải riêng không làm chậm shell, không làm nháy nav.
- [ ] Người dùng bật reduced-motion: đổi từ skeleton sang content tức thì, không animation.
- [ ] Bản đã tải giống hệt bản trước khi port: mọi dòng chữ và khung card cùng tọa độ (đo tự động trên desktop 1440 + mobile 390).
