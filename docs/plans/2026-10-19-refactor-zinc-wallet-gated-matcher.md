# Plan — Refactor toàn diện: chuẩn hóa `shadcn/ui` Zinc + mô hình "Wallet-Gated Career Matcher"

> Trạng thái: **proposal — đang thẩm định, CHƯA approved** (2026-10-19).
> Plan do chủ project đề xuất; phần "Đánh giá thẩm định" là phản biện kỹ thuật của agent
> theo trạng thái code tại commit `b453415`. Chưa viết ADR — các ADR bị ảnh hưởng được liệt
> kê ở mục [ADR cần supersede](#adr-cần-supersede). Phải chốt 3 quyết định ở
> [Mục 6](#6-quyết-định-cần-chốt-trước-khi-làm) trước khi bắt tay code.

---

## PHẦN 1 — Refactor hệ thống giao diện về chuẩn `shadcn/ui` (New York / Zinc style)

Thay toàn bộ lớp giao diện tông kem ấm / xanh rêu / bo góc lớn về chuẩn **shadcn/ui Zinc
trung tính, sắc nét**:

### 1.1 Design tokens & bảng màu (`global.css` / CSS variables)

- `--background`: trắng tinh `0 0% 100%`, vùng nền phụ `bg-zinc-50/50`; dark mode `240 10% 3.9%` (`#09090B`).
- `--card`: `#FFFFFF`, viền mảnh `1px solid hsl(var(--border))` (`border-zinc-200`), bóng `shadow-sm`; bỏ hoàn toàn nền kem/be.
- `--primary`: đen nhám `zinc-900` (`#18181B`), `--primary-foreground` `#FAFAFA`; bỏ tông xanh rêu.
- `--muted` / `--muted-foreground`: `zinc-100` (`#F4F4F5`) / `zinc-500` (`#71717A`).
- `--radius`: `0.5rem` — `rounded-lg` cho Card, `rounded-md` cho Button/Input/Badge; bỏ `rounded-3xl` / `rounded-full` quá khổ.

### 1.2 Typography (bỏ serif, dùng Sans + Mono)

- Tiêu đề + nội dung: **Inter** hoặc **Geist Sans** (`font-sans font-semibold tracking-tight`), không serif ở tiêu đề trang.
- Số liệu thống kê (% hoàn thiện, điểm fit, ngày tháng): **Geist Mono / JetBrains Mono** (`font-mono tabular-nums`).

### 1.3 Cấu trúc component `shadcn/ui`

- Sidebar trái: nền `bg-zinc-50/80`, mục đang chọn `bg-zinc-200/60 text-zinc-900 font-medium rounded-md`.
- Card: đúng `CardHeader` / `CardTitle` / `CardDescription` / `CardContent` / `CardFooter` + `Separator` mảnh.
- Badge: `variant="secondary"` (`bg-zinc-100 text-zinc-800`) / `variant="outline"` (`border-zinc-200`) / badge trạng thái tinh gọn.
- Bộ lọc & chuyển tab: component `Tabs` (`TabsList` / `TabsTrigger`) phẳng thay cho nút rời rạc.

---

## PHẦN 2 — Refactor luồng sản phẩm: bỏ "chợ việc làm công khai", chuyển sang "ví giấy tờ mở khóa việc làm"

Kho việc làm là database chạy ngầm (backend/admin). User KHÔNG tìm việc theo từ khóa,
KHÔNG thấy danh sách bài đăng thô hay nguồn cào. Hệ thống chỉ hiển thị vị trí phù hợp
SAU KHI user nạp đủ thông tin vào ví.

### Hạng mục 1 — Ẩn hoàn toàn `/jobs` công khai & nguồn cào

1. Gỡ mục `/jobs` khỏi Sidebar, Mobile Bottom Nav, Header, Landing Page.
   Menu chính: **Ví giấy tờ (`/wallet`)** → **Vị trí phù hợp (`/dashboard`)** → **Hồ sơ đã lưu (`/profiles`)**.
2. Xóa mọi hiển thị nguồn cào (`Freelancer.com`, `vLance`, `RemoteOK`, `Remotive`, "Thủ công")
   và nút "Làm mới" trên UI. Đồng bộ job chỉ chạy qua cron backend / API nội bộ admin.
3. `/jobs` (danh sách) → redirect thẳng `/dashboard`; `/jobs/[id]` thêm vào
   `PRIVATE_PREFIXES`, trở thành trang **"Chi tiết đối chiếu & Lộ trình học tập"** của riêng user.

### Hạng mục 2 — `/wallet` thành "Ví giấy tờ điện tử (kiểu VNeID)"

1. Thẻ định danh nghề nghiệp đầu trang (`Card` shadcn): họ tên, headline, email, địa chỉ,
   `Progress` % hoàn thiện ví, tổng số kỹ năng đã có.
2. Hiển thị trực tiếp các mục đã nhập của 7 nhóm giấy tờ dưới dạng `Card` con gọn gàng
   (kèm `Badge` kỹ năng) ngay trên mặt `/wallet`, nút mở form thêm/sửa nhanh.
3. Onboarding mới cho nhập nhanh luôn **Kỹ năng hiện có** + **Học vấn/Chuyên ngành** cùng
   thông tin cơ bản — ví đủ điều kiện tìm việc ngay sau bước đầu tiên.

### Hạng mục 3 — Wallet Readiness Gate trên `/dashboard`

1. Điều kiện `isWalletReady` (từ active profile đồng bộ từ ví): có `fullName`,
   `skills.length >= 3`, và **ít nhất 1** trong education / experience / project.
2. `!isWalletReady`: không hiện danh sách trống "0 kết quả"; hiện `Card` **Readiness
   Checklist** (tick xanh mục đã có, mục thiếu kèm `Button` dẫn về `/wallet`).
3. `isWalletReady`: tự chạy đối chiếu ngầm khi chưa có match hoặc ví vừa cập nhật.
   Kết quả phân nhóm bằng `Tabs`:
   - `Tất cả phù hợp`
   - `Đủ điều kiện Apply ngay` (điểm ≥ 70)
   - `Cần bổ sung kỹ năng` (điểm < 70)

### Hạng mục 4 — Batch Apply & lộ trình học

1. Mỗi Match Card hiển thị 2 nhóm `Badge`: **Kỹ năng bạn đã có** và **Kỹ năng cần học thêm**
   (kèm nút xem Roadmap).
2. `Checkbox` trên từng thẻ + nút "Chọn tất cả vị trí đủ điều kiện". Chọn ≥ 1 vị trí →
   sticky bar đáy màn hình (`bg-zinc-900 text-zinc-50 rounded-lg shadow-lg`) hiển thị số
   lượng đã chọn + nút "Tạo bộ CV & Apply N công ty".
3. Bấm nút: tuần tự gọi `/api/tailor` cho các job đã chọn (hiển thị `Progress`), sau đó mở
   bảng tổng hợp: link CV PDF riêng từng công ty + link nộp đơn tương ứng.

### Hạng mục 5 — Seed dữ liệu việc làm khi DB trống

Tạo bộ seed jobs chất lượng (Frontend, Backend, Fullstack, Mobile, Data, AI, QA, BA, DevOps,
mô tả + `skills_json` thực tế), tự động seed vào bảng `jobs` khi bảng đang trống.

---

## PHẦN 3 — Kiểm thử & tài liệu

- Cập nhật `docs/decisions.md` (ADR mới: chuẩn hóa Zinc + bỏ public job board + Readiness
  Gate + Batch Apply), `docs/user-stories.md`, `docs/fdd.md` — **cùng commit với code**.
- `npm run build` và `npx vitest run` pass 100%.

---

## Đánh giá thẩm định (agent, 2026-10-19)

**Kết luận: NÊN làm — hướng nhất quán với quỹ đạo wallet-first (ADR-041) và sửa đúng các
lỗ hổng UX thật (dashboard "0 kết quả" trống, onboarding thiếu kỹ năng, guest thấy job thô).
Nhưng KHÔNG làm nguyên khối:** tách 2–3 phase, sửa 2 thiết kế dưới đây, và chốt 3 quyết định.

### Điểm đồng ý

- **Phần 1 rủi ro thấp nhất:** hệ design đã là Tailwind v4 + shadcn/ui (radix-nova) nên đổi
  Zinc chủ yếu là đổi CSS variables + `--radius` token. ADR-038 từng chọn zinc trung tính —
  đây là quay lại hướng đã từng được chấp nhận. Đúng workflow restyle của repo (tokens/classes).
- **Hạng mục 2 làm được ngay:** `getWalletBundle` đã load đủ 7 nhóm; khuyến nghị render item
  cards **read-only** trên mặt `/wallet`, nút sửa dẫn sang `/wallet/[slug]` (island có sẵn) —
  đừng inline form cho mọi mục. Onboarding gộp 3 nhóm (cơ bản + kỹ năng + học vấn) là thay đổi
  lớn nhất mục này nhưng làm Readiness Gate có ý nghĩa: user vượt gate ngay trong 1 màn.
- **Hạng mục 3 là đề xuất hay nhất:** biến "0 kết quả" thành checklist hành động.
  `isWalletReady` tính trực tiếp từ projection.
- **Hạng mục 5:** đồng ý có seed, nhưng **không seed trong request path** (anti-pattern trên
  Workers). Đặt hook vào cron sync worker (`COUNT(jobs) == 0` → insert qua adapter `manual`)
  hoặc script `wrangler d1 execute` chạy 1 lần. Seed phải đi qua `normalize.ts` đúng schema.

### Điểm phải sửa trước khi làm

1. **Hạng mục 4 — đổi tên "Apply":** hệ thống KHÔNG thể apply hộ lên
   Freelancer/vLance (cần account platform, không có API submission). Thứ có thể build là
   *"Tạo bộ CV theo batch + bảng tổng hợp link CV riêng từng công ty + link tin gốc để tự
   nộp"*. UI không được hứa "Apply". Kỹ thuật: **không cần endpoint mới** — client loop qua
   `/api/tailor` (giữ nguyên check session/origin), thêm cap số job/batch (5–10) vì mỗi job
   = 1 lần gọi LLM premium (tính tiền).
2. **Hạng mục 3 — auto-run match ngầm cần 3 van chi phí** (hard constraint #3):
   (a) chỉ tự chạy khi `profile.updatedAt > created_at` của match mới nhất; (b) tái dùng
   cache match sẵn có; (c) chặn double-trigger khi mở 2 tab. Thiếu van nào là mỗi lần mở
   dashboard đốt quota LLM miễn phí của user.

### Điểm cần chú ý khi triển khai

- **Tabs thay GET form filter trên `/dashboard`:** dashboard render server qua query params
  (`?source=&minScore=`). Cách rẻ: Tabs điều khiển query param (`?band=all|ready|gap`),
  server re-render — không cần island nặng. Score band đổi 60/80 → ngưỡng 70: cập nhật
  label + filter cũ.
- **Middleware:** `'/jobs'` vào `PRIVATE_PREFIXES` là phủ cả `/jobs` và `/jobs/[id]`
  (startsWith); nên đưa vào luôn `FORCE_ONBOARDING_PREFIXES` vì trang đã cá nhân hóa.
  Thứ tự: guest hit `/jobs` → login; user đã onboarded hit `/jobs` → redirect `/dashboard`.
- **Landing page:** sau khi gỡ `/jobs`, guest chỉ còn landing + login — chấp nhận mất kênh
  SEO/acquisition duy nhất có nội dung public. Dải stats "04 sàn việc làm" và section nguồn
  cào trên landing phải gỡ theo.
- **Giữ branding RESUFORGE, chỉ đổi lớp visual** (khuyến nghị) — tránh đụng ADR-032.

### ADR cần supersede / cập nhật

| ADR / doc | Ảnh hưởng | Cách xử lý |
|---|---|---|
| ADR-042 (Career Folio visual) | Phần 1 thay toàn bộ hình ảnh | ADR mới `supersedes ADR-042` |
| ADR-038 (zinc trung tính) | Được quay lại, mở rộng | Tham chiếu trong ADR mới |
| ADR-035 (nút "Làm mới" chỉ reload) | Nút bị xóa hẳn | Ghi chú trong ADR bỏ public job board |
| ADR-028 (bỏ UI upload) | Không đổi | Giữ nguyên |
| ADR-032 (branding RESUFORGE) | Không đổi (khuyến nghị) | Giữ nguyên |
| US-04 / US-05 (duyệt việc làm public) | Bị bãi bỏ | Viết lại user-stories.md |
| FDD F2.3 (UI job list), F3.3 | UI public removed | Cập nhật fdd.md; thêm node Batch Apply |

### Lưu ý về preference cá nhân

Plan này **đảo ngược chủ đích** preference đã chốt khi rebuild ví (2026-10-18): "không
cards/grids, danh sách hairline một cột, identity card nhẹ chứ không clone CCCD" → giờ là
"kiểu VNeID" + sub-cards. Cần xác nhận đây là đảo có chủ đích (đã xác nhận trong hội thoại
— chủ project viết plan này) và ghi vào ADR mới.

### 6. Quyết định cần chốt trước khi làm

1. **Chấp nhận mất guest funnel public** (`/jobs` không còn public → mất SEO/acquisition).
2. **Xác nhận đảo preference "no cards"** sang wallet kiểu VNeID + sub-cards.
3. **Đổi tên "Apply"** thành "Tạo bộ CV + link nộp đơn" (không tự submit hồ sơ).

### 7. Phasing đề xuất

| Phase | Nội dung | Số commit ước tính |
|---|---|---|
| A — Restyle Zinc | Tokens + typography + markup component (ADR supersede ADR-042) | 1–2 |
| B — Wallet-gating | Bỏ public jobs + wallet VNeID + onboarding 3 mục + Readiness Gate + Tabs | 3–4 |
| C — Batch + Seed | Batch tailor (client loop, cap) + seed qua cron/script | 2–3 |

Mỗi commit: một mảnh logic + docs cùng commit (`decisions.md`, `user-stories.md`, `fdd.md`),
`npm run build` + `npx vitest run` pass trước khi chuyển mảnh kế.
