# Brief tạo UI — VIECNHANHAI (CV-Match)

> Cách dùng: dán toàn bộ file này (từ mục 1 trở đi) cho agent tạo UI. Mỗi màn hình ở mục 7 là một khối tự chứa — có thể chỉ đưa riêng các màn ưu tiên cao nếu agent giới hạn độ dài prompt. Kết quả (mockup/HTML) sẽ được convert ngược về code Astro + React + Tailwind của repo này, nên **tuân thủ tuyệt đối hệ design token ở mục 4–5**.

---

## 1. Vai trò và nhiệm vụ của bạn

Bạn là product designer senior thiết kế giao diện cho một web app đã có mặt tiền và toàn bộ hệ thống component. Nhiệm vụ: **thiết kế lại/tinh chỉnh các màn hình liệt kê ở mục 7** — đúng tính năng, đúng cấu trúc thông tin, đúng design system. Bạn KHÔNG bịa tính năng mới; nếu có ý tưởng cải tiến, vẽ thêm một biến thể phụ ghi rõ "proposal" bên cạnh phiên bản chuẩn.

Đầu ra mỗi màn hình: **mobile 390px và desktop 1440px**, light theme mặc định (dark cho các màn được yêu cầu). Nếu agent xuất được code: HTML tĩnh + Tailwind CSS utilities, giữ nguyên văn bản tiếng Việt.

## 2. Sản phẩm là gì

**VIECNHANHAI** (tên đầy đủ: CV-Match) — web app tiếng Việt giúp freelancer IT tìm việc phù hợp:

1. **Ví hồ sơ** — người dùng tạo "căn cước nghề nghiệp" gồm 7 loại giấy tờ (thông tin cơ bản, kinh nghiệm, học vấn, chứng chỉ, kỹ năng, ngoại ngữ, dự án). Có thể upload file CV để AI tách tự động.
2. **Đối chiếu** — hệ thống nạp tin tuyển dụng freelance từ 4 nguồn (Freelancer.com, vLance, RemoteOK, Remotive), AI chấm điểm phù hợp **0–100** cho mỗi việc làm: kỹ năng khớp/thiếu, lý do đánh giá. Điểm ≥ 70 = "Đủ apply ngay".
3. **Lộ trình** — với kỹ năng còn thiếu, AI sinh roadmap học tập dạng checklist có tiến độ.
4. **CV riêng** — với mỗi việc làm, AI sinh CV tailor-made (chỉ diễn giải lại dữ liệu có trong ví, không bịa), xem trước khổ A4 và xuất PDF.

Luồng vàng: Đăng nhập → Lấp Ví hồ sơ → Chạy đối chiếu → Xem việc làm + điểm → Tạo CV riêng → Xuất PDF.

Ẩn dụ ngôn ngữ sản phẩm: **văn phòng/giấy tờ** — "Ví hồ sơ", "giấy tờ 01/07", kicker uppercase kiểu con dấu, nhãn in mono như số hồ sơ. Giọng văn: gọn, chính xác, chuyên nghiệp, không tầm phô.

## 3. Ngôn ngữ và brand

- **Toàn bộ UI copy bằng tiếng Việt**, dùng đúng các nhãn có sẵn ở mục 7 (không dịch lại, không đổi từ "Ví hồ sơ", "Đối chiếu", "Giấy tờ").
- Logo chữ **RF**, tên hiển thị VIECNHANHAI. Khu user có breadcrumb "Không gian nghề nghiệp / VIECNHANHAI".
- Console admin là thương hiệu riêng: logo RF đảo màu + chip "Admin", phụ đề "Console quản trị", breadcrumb "Quản trị hệ thống / VIECNHANHAI" — không trộn lẫn với giao diện user.

## 4. Design system (BẮT BUỘC — code thật dùng token này)

Phong cách tổng quán: **zinc trung tính tối giản, cảm giác admin-dashboard kỹ thuật** (tham chiếu jevtracks.com). Không gradient, không illustration màu, không shadow đậm, không glassmorphism.

### Màu (token shadcn-style, thang zinc thuần — KHÔNG thêm hue mới)

| Token | Light | Dark |
|---|---|---|
| background (canvas) | zinc rất nhạt `oklch(0.985 0 0)` | gần đen `oklch(0.141 0.005 285)` |
| card | trắng thuần | zinc đậm `oklch(0.21 0.006 285)` |
| border / hairline | zinc-200 | zinc-700-ish |
| primary + nút chính | **đen nhám** `oklch(0.21 0.006 285)` chữ trắng | **trắng** chữ đen |
| secondary / muted / accent | zinc-100 / zinc-500 chữ | zinc-800-ish |
| destructive | đỏ cam | đỏ cam sáng |

Màu nhấn duy nhất được phép (dùng cực tiết chế, chỉ cho trạng thái):

- **Emerald** = tích cực/thành công: badge "Đủ apply", "Còn hạn", "Đã ví", điểm ≥ 70, % kỹ năng khớp ≥ 70. Viền mờ + nền 10–20% + chữ đậm.
- **Orange** = cảnh báo lẫn lỗi (dashed border cho cảnh báo, solid cho lỗi): "Cần bổ sung", "Hết hạn", chứng chỉ sắp hết hạn, nút xóa.
- Còn lại mọi thứ đều zinc/đen/trắng.

### Điểm số (thành phần đặc trưng, phải giữ)

Điểm hiển thị dạng `82/100` **font mono + tabular-nums**:
- ≥ 70: pill nền đen đặc chữ trắng, bold.
- 60–69: pill nền zinc-100 viền zinc, semibold.
- < 60: pill nền card viền **dashed** zinc, chữ muted.

### Typography

- Font **Geist Sans** cho toàn bộ; **Geist Mono** cho: số liệu, điểm, ngày, badge trạng thái, nhãn nguồn, "số hồ sơ".
- Kicker chuẩn: mono, 10px, uppercase, letter-spacing 0.18em, màu muted — ví dụ `GIẤY TỜ 03/07`, `HỒ SƠ 2026`.
- Heading: semibold, letter-spacing −0.025em. Không font serif, không display font.

### Shape & depth

- Bo góc chuẩn **8px** (radius 0.5rem); card 12–16px chỉ cho panel lớn.
- Viền hairline 1px là ranh giới chính; shadow tối đa `shadow-sm`. Card hover được nhấc nhẹ (translate-y −2px + viền tối hơn).
- Icon: bộ lucide-style outline 1.5px, size 14–16px, đi cùng chữ chứ không standalone trang trí.

### Thành phần vocabulary (đã có sẵn trong code — thiết kế theo)

Button (default đen / secondary / outline / ghost / destructive), Badge (neutral + badge-success / badge-warning / badge-danger), Card (`folio-panel` = panel dữ liệu; `folio-paper` = thẻ giấy tờ hover nhấc nhẹ), Dialog/Sheet (form chỉnh sửa, confirm xóa 2 bước), Tabs, Table dạng list (mobile stack thành khối, desktop grid có cột), Progress bar mảnh 8px, Empty state (icon + 1 câu + CTA), AlertDialog xác nhận (đăng xuất, xóa), Toaster góc phải trên, SVG chart tự vẽ đơn sắc (area chart 14 ngày, donut, stacked bar) — không dùng thư viện chart màu mè.

## 5. Nguyên tắc layout & responsive (BẮT BUỘC)

1. **Chrome khu user**: sidebar trái cố định **252px** (chỉ hiện ≥ 1024px) + topbar mảnh (breadcrumb + toggle theme + avatar menu). Content fill toàn bộ khung app, không cap chiều rộng (ADR-101; trang cần hẹp tự cap riêng).
   - Sidebar: nhóm "Điều hướng" → Trang chủ; nhóm "Không gian của tôi" → Ví hồ sơ, Đối chiếu, CV đã lưu; đáy sidebar = thẻ user + menu (Ví hồ sơ / CV đã lưu / Bảo mật / Đăng xuất).
2. **Mobile (< 1024px)**: ẩn sidebar. Thay bằng: header dính trên (logo + nút menu mở Sheet) + **thanh tab cố định đáy màn hình 3 nút: Ví hồ sơ / Đối chiếu / CV đã lưu**.
3. ⚠️ **Mobile KHÔNG bọc form trong card** — form nằm flush trên canvas: full-width, không viền bao ngoài, không bo góc khung ngoài; phân tách các trường bằng spacing và `border-b` hairline. Card/panel chỉ dành cho: desktop (`md:` trở lên) và **panel dữ liệu** (stat, table, chart, danh sách). Pattern chuẩn: `border-0 md:border`, `rounded-none md:rounded-lg`.
4. Console admin cùng mẫu sidebar 252px ≥ 1024px; mobile có thanh tab đáy **5 nắm: Tổng quan / Người dùng / Việc làm / Đối chiếu / Đồng bộ**.
5. Mọi bảng dữ liệu: desktop = grid các cột có header; mobile = mỗi dòng xếp thành khối, badge nằm inline, ẩn header.
6. Hỗ trợ dark mode đầy đủ (class `.dark`, canvas tối + card zinc đậm, primary đảo thành trắng).

## 6. Dữ liệu mẫu (dùng để điền mockup — đừng bịa khác)

- **User**: Nguyễn Minh Khoa — Senior Frontend Developer — Hà Nội — khoa.nguyen@example.com — đăng nhập GitHub. Ví hoàn thành 6/7 (86%).
- **Kỹ năng có**: TypeScript, React, Next.js, Tailwind CSS, Node.js, PostgreSQL. **Thiếu**: Kubernetes, GraphQL, AWS.
- **Việc làm mẫu**:
  1. Senior React Developer — TechNova Pte. Ltd. — Remote — $2,500–3,500/tháng — RemoteOK — **82/100** Đủ apply.
  2. Frontend Engineer (Dashboard SaaS) — Fintech ABC — TP.HCM Hybrid — 45–60 triệu VND — vLance — **74/100** Đủ apply.
  3. Fullstack Node + React — Digital Agency X — Remote — $30/giờ — Freelancer.com — **58/100** Cần bổ sung.
- **Nguồn**: Freelancer.com / vLance / RemoteOK / Remotive (+ "Thủ công" trong admin).
- **Đơn vị tiền**: quốc tế $/tháng hoặc $/giờ; trong nước format vi-VN "45–60 triệu VND".

## 7. Danh sách màn hình (theo độ ưu tiên)

### P0-1. Ví hồ sơ — `/wallet`

Mục đích: "căn cước nghề nghiệp" + 7 thẻ giấy tờ; đây là màn hình nhà của user.

Cấu trúc (desktop 2 cột, mobile dồn 1 cột):

1. **Thẻ căn cước** (`folio-panel`): avatar chữ cái K, tên, headline, dòng meta (email · Hà Nội · 12 kỹ năng · 6/7 giấy tờ), nút chính "Mở đối chiếu". Cạnh phải: số hoàn thành lớn **86%** font mono + progress bar mảnh + dòng "cập nhật lần cuối".
2. **Hàng nút**: "Nhập từ file CV" (outline, icon upload) — AI tách CV thành các mục ví.
3. **Lưới 7 thẻ giấy tờ** (desktop 2–3 cột, mobile 1 cột): mỗi thẻ `folio-paper` đánh số `01`–`07` mono + tên + "n mục":
   01 Hồ sơ cơ bản · 02 Kinh nghiệm làm việc · 03 Học vấn · 04 Chứng chỉ · 05 Kỹ năng · 06 Ngoại ngữ · 07 Dự án.
   Thẻ Kỹ năng hiện tối đa 12 chips; loại khác tối đa 4 dòng + "+n mục khác". Chân thẻ: badge "Đã có" (emerald) hoặc "Cần thêm" (orange dashed) + link "Xem & cập nhật" / "Thêm thông tin".
4. **Panel "Tài liệu đã lưu"**: link phụ "Quản lý tài liệu gốc", danh sách CV đã tối ưu (tên việc làm, chip `Fit 82`, ngày) + dòng CV gốc.
5. **Mục "Bảo mật"**: form đổi mật khẩu (chỉ tài khoản email).

Trạng thái thêm: **onboarding lần đầu** — khối "Bắt đầu ở đây" + form nhập liền (họ tên, headline, email, số điện thoại, địa điểm, links GitHub/website, chips kỹ năng, các dòng học vấn lặp lại) — nhớ quy tắc mobile flush.

### P0-2. Đối chiếu việc làm — `/dashboard` (màn hình quan trọng nhất)

Mục đích: chạy AI matching và duyệt kết quả.

1. **Cổng sẵn sàng** (chưa đủ ví): card dashed liệt kê mục còn thiếu + link "Bổ sung" + nút "Mở Ví hồ sơ". Nếu thiếu ít: dải cảnh báo amber + chips kỹ năng thiếu. Nếu sẵn sàng: dải profile gọn (tên, headline, số kỹ năng, badge "Ví đạt chuẩn").
2. **4 stat card** (mobile 2×2): Việc làm phù hợp · Đủ điều kiện apply (% ≥ 70) · Điểm cao nhất `x/100` · Kỹ năng cần bù.
3. **Hàng chart**: 2 area chart 14 ngày (điểm trung bình, % khớp kỹ năng) + donut "Mức phù hợp" (3 dải ≥ 80 / 70–79 / < 70 kèm số đếm) — SVG đơn sắc zinc.
4. **Thanh lọc**: ô tìm "Tìm việc làm, công ty…", select sắp xếp (Điểm cao nhất / Mới đối chiếu), nút "Lọc" + "Xóa lọc"; tabs dải điểm "Tất cả / Đủ apply ngay / Cần bổ sung" kèm count chip.
5. **Bảng kết quả** — cột desktop: [checkbox] Việc làm (tiêu đề link + công ty) · Điểm (pill `82/100`) · Kỹ năng khớp (`9/12 kỹ năng` + progress mini) · Trạng thái (badge Đủ apply/Cần bổ sung) · Đối chiếu (ngày) · Thao tác ("Tạo CV" + "Chi tiết"). Mobile: mỗi dòng thành khối.
6. **BatchApplyBar**: khi chọn ≥ 1 dòng, thanh nổi đáy màn hình hiện "n việc làm đã chọn" + nút "Tạo CV hàng loạt".
7. Empty states: "Chưa có kết quả đối chiếu" (kèm CTA chạy) và "Không có vị trí nào khớp bộ lọc" (kèm xóa lọc).

### P0-3. Chi tiết việc làm + lộ trình — `/jobs/[id]`

Desktop grid 12 cột; mobile xếp dọc: khối điểm phù hợp NGAY sau header.

Cột trái:

1. **Thẻ việc làm**: badge "Remote", nút "Xem tin gốc" (external), tiêu đề, công ty, meta strip: ngân sách · địa điểm · "Đăng ngày".
2. **Thẻ "Mô tả chi tiết công việc"**: ghi chú nhỏ "nội dung cào từ nguồn ngoài" + JD render markdown (typography sạch, chỉ link http(s)).

Cột phải (sticky trên desktop):

3. **Thẻ "Độ phù hợp của bạn"**: điểm lớn `82/100` + nhãn (≥ 80 "Rất phù hợp" / ≥ 60 "Khá phù hợp" / thấp hơn "Tiềm năng"), progress bar, chips kỹ năng khớp (icon check emerald), chips kỹ năng thiếu (orange) **mỗi chip có nút "+Ví"** để thêm thẳng vào ví, khối "[Đánh giá]" — lý do AI viết bằng văn xuôi, nút chính "Tạo CV riêng cho Ví hồ sơ".
4. **Thẻ "Lộ trình"**: nút sinh lộ trình → checklist các bước (checkbox + tiêu đề + thời lượng), progress % , tiến độ lưu theo thiết bị.

### P1-1. Landing — `/`

Không phải job board — pitch "Ví hồ sơ nghề nghiệp":

1. Hero card: badge nhỏ, H1 **"Năng lực của bạn, đặt đúng chỗ."**, 2 CTA "Mở Ví hồ sơ" / "Tạo Ví hồ sơ" (đã login hiện "Xem vị trí phù hợp"), dòng cam kết quyền riêng tư.
2. Dải 4 highlight (2 cột mobile, 4 cột desktop): 7 nhóm thông tin · Điểm 0–100 · Kỹ năng cần bổ sung · CV ứng tuyển.
3. Luồng 3 bước: "Nạp Ví hồ sơ" → "Xem vị trí phù hợp" → "Gửi CV đúng việc" (desktop có cột intro sticky trái).
4. Chưa login: banner CTA "Tạo tài khoản" cuối trang. Footer: Trang chủ · Ví hồ sơ · Đối chiếu · CV đã lưu.

### P1-2. Đăng nhập / đăng ký — `/login`

Shell trống không nav. Một card giữa màn hình: logo RF, các mode trong cùng island — login (email + mật khẩu, nút "Đăng nhập", 2 nút OAuth Google/GitHub, link "Quên mật khẩu?"), register ("Tạo tài khoản" + ghi chú phải xác minh email), forgot ("Gửi liên kết khôi phục"), reset ("Cập nhật mật khẩu"). Lỗi hiển thị Alert đỏ cam trên đầu.

### P1-3. Chỉnh giấy tờ — `/wallet/[slug]`

Header: breadcrumb "Ví hồ sơ › Kỹ năng", kicker `GIẤY TỜ 05/07`, link "Tất cả giấy tờ". Thẻ đầu: pill loại giấy tờ + icon, chỉ báo pulse "Đồng bộ tự động vào Hồ sơ hiện hành", mô tả loại. Riêng mục Kỹ năng: khối "Xác nhận kỹ năng AI đề xuất" (chips duyệt/bỏ từng cái). Danh sách mục hiện có + form thêm/sửa trong Dialog (mobile: form flush, KHÔNG card). Trường theo loại: kinh nghiệm = Vị trí/Công ty/Bắt đầu/Kết thúc/checkbox "Đang làm việc"/Mô tả/Thành tích; học vấn = Trường/Bằng cấp/Chuyên ngành; kỹ năng = chips + mức độ + số năm; dự án = tên/mô tả/tech CSV.

### P1-4. CV riêng — `/cv/[id]`

Trang xem trước khổ **A4 chuẩn** (210×297mm, padding 18mm, nền trắng, tối đa 2 cột tuyệt đối), thanh công cụ phía trên (ẩn khi in): nút về "Ví hồ sơ", tên việc mục tiêu, meta "Tạo: 23/10/2026 · LLM: gemini", nút chính "Xuất PDF khổ A4". Nội dung CV: tên + headline + liên hệ giữa trang; các mục Tóm tắt · Kỹ năng chính (chips) · Kinh nghiệm (bullets) · Học vấn · Dự án · Chứng chỉ · Ngoại ngữ · hộp "Ghi chú phát triển" (kỹ năng cần học cho việc này). Font CV dùng Noto Sans Vietnamese, không mang đậm chất app-chrome.

### P1-5. Tài liệu gốc — `/wallet/documents`

Header: quay lại "Quay lại Ví hồ sơ", kicker `GIẤY TỜ 00 / Tài liệu gốc`, copy quyền riêng tư (AI chỉ nhận văn bản đã tách; có versioning). Alert "Chứng chỉ sắp hết hạn" (còn n ngày / đã hết hạn + ngày). Khối quản lý: chọn loại (CV/Bằng cấp/Chứng chỉ) + "Chọn file (PDF, DOCX, PNG, JPG — tối đa 10MB)", danh sách tài liệu: tên, loại, "· n phiên bản", chip hạn, tải xuống, lịch sử phiên bản (popover), xóa 2 bước "Xóa vĩnh viễn?".

### P2-1. CV đã lưu — `/profiles`

Hero "CV đã lưu" + count chip. Empty state: timeline 3 bước (Tạo hồ sơ → Đối chiếu việc làm → Tôi luyện CV) + CTA "Mở Ví hồ sơ". Danh sách thẻ profile: thẻ active đảo màu nền đen + badge "CV chính"; mỗi thẻ: tên, headline, chip tên file, ngày, counts (kinh nghiệm, kỹ năng, tối đa 6 chips "+n nữa"), thao tác "Xem & chỉnh sửa" / "Đặt làm CV chính" / "Xóa" (xác nhận 2 bước).

### P2-2. Console quản trị — `/admin/*` (tách hẳn brand)

Đã mô tả chrome ở mục 5. Các màn:

1. **`/admin/login`**: card giữa trang, logo RF + "Console quản trị", copy "Tài khoản vận hành riêng", form Tên đăng nhập + Mật khẩu, link "Đăng nhập thông thường".
2. **`/admin` Tổng quan**: header "Dashboard quản trị" + chip môi trường + "Sync: <giờ>". 4 stat card (Người dùng kèm % onboarded ring · Việc làm trong kho · Lượt đối chiếu kèm điểm TB · CV đã tối ưu). Hàng chart: 2 area chart 14 ngày + donut nguồn việc làm. Hàng 3 card: "Giai đoạn đối chiếu" stacked bar, "Provider LLM đã dùng" thanh ngang, "Đồng bộ nguồn gần nhất" (dot trạng thái + +new/fetched + giờ). Bảng "Sức khỏe nguồn". Dải "Kho dữ liệu". 2 bảng "Việc làm mới nhất" / "Người dùng mới nhất".
3. **`/admin/jobs` Kho việc làm**: 4 stat card có màu tint nhẹ (Tổng · Còn hạn % · Mới 24h · Đã có match). Form lọc: tìm kiếm + 4 select (Nguồn / Trạng thái / Remote / Match). Bảng: việc làm (tiêu đề link + tag "Mới" + external icon + công ty + ngân sách mono + chips kỹ năng tối đa 3) · Nguồn (badge màu riêng mỗi nguồn) · Trạng thái · Match · ngày đăng/cào · nút "Gợi ý". Phân trang "Trang x/y".
4. **`/admin/jobs/[id]`**: thẻ header (badge nguồn + Remote + hạn, tiêu đề, công ty, ngân sách, ngày, chips kỹ năng, "Xem tin gốc"); thẻ JD đầy đủ (markdown); **"Ứng viên phù hợp nhất"** — bảng heuristic top 10 (rank, tên → link user, chips kỹ năng trùng, % trùng lặp xanh khi ≥ 70, tag "đã có điểm AI"); "Kết quả đối chiếu AI đã có" (20 dòng gần nhất).
5. **`/admin/matches`**: log — tìm theo tiêu đề; bảng Việc làm / Người dùng (email) / Điểm (dot màu) / Provider / Thời điểm.
6. **`/admin/sources`**: 4 stat card + bảng sức khỏe nguồn có cột "Tỷ trọng kho" (progress + %).
7. **`/admin/sync`**: chips "n lần / n ok / n lỗi"; bảng Nguồn / Trạng thái OK–Lỗi / Chi tiết (+n mới / m cào về hoặc error) / Job / Bắt đầu / Thời lượng.
8. **`/admin/users`**: tìm email/tên; bảng Tài khoản (tên link + email) / Ví (Đã ví–Chưa ví) / Mục ví / Lượt match / Ngày tạo.
9. **`/admin/users/[id]`**: header user + badge ví; 4 stat (Loại giấy tờ n/7 · Lượt đối chiếu · CV tối ưu · Phiên còn hiệu lực); thẻ "Giấy tờ trong ví" đủ 7 mục đếm theo loại; 2 cột "Kết quả đối chiếu" + "CV đã tối ưu".

## 8. Điều cấm (no-gos)

- Không thêm tính năng không có trong spec: không chat, không feed thông báo, không KYC/upload CMND thật, không thanh toán/subscription, không social.
- Không đổi nhãn tiếng Việt đã cho; không thêm ngôn ngữ khác.
- Không dùng màu ngoài zinc/đen/trắng + emerald/orange semantic; không gradient, không illustration mascot, không ảnh stock.
- Không bọc form trong card trên mobile (mục 5.3).
- Không thiết kế table dạng card-grid trên desktop — table là table.
- Không hiện tài khoản user thường trong console admin và ngược lại.

## 9. Deliverable

1. Mỗi màn hình: bản **mobile 390px** + **desktop 1440px**, light theme. Dark theme bắt buộc cho `/dashboard`, `/wallet`, `/admin` (Tổng quan).
2. Giữ nguyên nhãn tiếng Việt trong mockup.
3. Cuối mỗi màn: ghi chú ngắn (thay đổi cấu trúc nếu có, token mới nếu đề xuất thêm).
4. Thứ tự làm: P0-1 → P0-2 → P0-3 → P1 → P2.
