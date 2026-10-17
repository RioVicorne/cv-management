# CV-Match — Kế hoạch xây dựng web app đối chiếu CV ↔ việc làm freelance

> Trạng thái: **ĐÃ DUYỆT** (2026-10-17). Mọi thay đổi quyết định sau khi duyệt phải được ghi vào `docs/decisions.md` (ADR).

## Mục tiêu sản phẩm
User đăng nhập bằng Google → upload CV → hệ thống thu thập job từ các nền tảng freelance (nguồn public) → LLM đối chiếu CV với từng vị trí → gợi ý kỹ năng còn thiếu + lộ trình học → xuất CV đã tối ưu theo vị trí chọn.

## Quy tắc làm việc với git
- **Bước 0 (việc đầu tiên khi được duyệt)**: `git init` + `.gitignore` + commit đầu tiên chứa docs nền tảng.
- **Mỗi bước/feature hoàn thành → 1 commit riêng** với message rõ (feat:/docs:/chore:) — luôn commit trước khi chuyển sang bước tiếp theo.

## Quyết định đã chốt
1. **Nguồn data MVP**: Freelancer.com (API chính thức, OAuth2) + vLance (crawler best-effort, tôn trọng robots.txt) + RemoteOK/Remotive (API public) + import thủ công JSON/CSV. **Upwork bỏ khỏi MVP** (RSS ngừng 8/2024, job-search API khóa sau partner program) — kiến trúc multi-adapter để gắn lại sau.
2. **Matching/Recommendation** *(cập nhật theo ADR-007)*: adapter LLM trong Worker với 2 tier — `bulk` (extract/matching/roadmap) dùng free tier rotation Gemini → Groq → Mistral/Cerebras (endpoint OpenAI-compatible); `premium` (viết CV) dùng provider trả phí cấu hình riêng `PREMIUM_LLM_*`, thiếu key thì fallback về bulk. Structured output ép bằng zod.
3. **Stack**: Astro 5 SSR (`@astrojs/cloudflare`) chạy trên **Cloudflare Workers**; **D1** = database; **R2** = lưu file CV gốc + file xuất ra; Tailwind + React islands cho phần tương tác.
4. **IaC**: `wrangler.jsonc` (app chính) + `wrangler.ingest.jsonc` (cron worker), **mỗi file đều có 2 env: staging + production** (tên worker, D1 database, R2 bucket, cron, secrets riêng).
5. **Output**: CV tailored theo vị trí, xuất PDF — MVP dùng client-side print (template in chuẩn, font tiếng Việt); nâng cấp Cloudflare Browser Rendering (server-side PDF) khi có Workers Paid.
6. **Auth: đăng nhập bằng Google (Google OAuth 2.0)** — *(thay quyết định ban đầu "anonymous session cookie", ghi ADR riêng)*: dùng thư viện `arctic` (nhẹ, chạy tốt trên Workers) + bảng `sessions` trong D1 + cookie httpOnly; redirect URI cấu hình riêng cho staging/production.

## Bước 0 — Git + Tài liệu nền tảng (viết trước, commit ngay)
1. `git init`, tạo `.gitignore`.
2. `docs/fdd.md` — **Functional Decomposition Diagram** (Mermaid graph + bản tree text):

```
CV-Match
├── 1. CV Ingestion
│   ├── 1.1 Upload CV (PDF/DOCX/txt) → R2
│   ├── 1.2 Parse text (unpdf/mammoth)
│   ├── 1.3 LLM trích xuất structured profile → D1
│   └── 1.4 Quản lý profile (xem/sửa/xóa)
├── 2. Job Ingestion
│   ├── 2.1 Adapter Freelancer.com API
│   ├── 2.2 Adapter vLance crawler
│   ├── 2.3 Adapter RemoteOK/Remotive
│   ├── 2.4 Manual import (JSON/CSV)
│   ├── 2.5 Chuẩn hóa + dedupe → D1
│   └── 2.6 Cron sync (ingest worker)
├── 3. Matching
│   ├── 3.1 Prefilter SQL (skills/keywords)
│   ├── 3.2 LLM scoring 0–100 + skills khớp/thiếu + lý do
│   └── 3.3 UI kết quả match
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
    └── 6.5 Google Auth & session management
```

3. `docs/user-stories.md` — user stories + acceptance criteria suy ra từ từng nút lá của FDD.
4. `docs/decisions.md` — decision log ADR (ngày / quyết định / lý do / phương án đã loại / trạng thái). **Quy tắc: mọi thay đổi quyết định phải tạo ADR entry ngay.** ADR đầu tiên đã có sẵn: (1) bỏ Upwork khỏi MVP; (2) đổi anonymous session → Google login.
5. `AGENTS.md` — hướng dẫn cho AI agent (tiếng Anh): setup, lệnh dev/deploy/test, convention code, cấu trúc repo, quy tắc commit theo feature, **và quy tắc self-evolve**:
  - Trước khi làm việc: đọc `docs/fdd.md` + `docs/decisions.md` + todo hiện tại.
  - Trong khi làm: phát hiện quyết định sai/thiếu → ghi ADR mới vào `docs/decisions.md` ngay tại chỗ.
  - Sau khi làm: scope thay đổi → cập nhật FDD/user-stories trong cùng commit với code; một pattern lặp lại ≥ 2 lần → đưa vào AGENTS.md.
6. Ngôn ngữ: docs nội dung tiếng Việt; AGENTS.md tiếng Anh. → **Commit #1.**

## Bước 1 — Scaffold + IaC (→ commit riêng)
- Khởi tạo Astro + `@astrojs/cloudflare` (SSR, `nodejs_compat`), Tailwind, React islands.
- `wrangler.jsonc`: default + `env.staging` + `env.production` — mỗi env có `name`, `d1_databases` (binding `DB`, database id riêng), `r2_buckets` (binding `STORAGE`), `vars`, `compatibility_date`.
- `wrangler.ingest.jsonc`: worker nhỏ chạy Cron Trigger (sync job định kỳ, ví dụ mỗi 6h), cùng bindings D1/R2, 2 env tương ứng.
- `migrations/` — D1 SQL: `users`, `sessions`, `profiles`, `jobs` (UNIQUE `source+external_id`), `matches`, `roadmaps`, `tailored_cvs` — các bảng dữ liệu user đều khóa bởi `user_id`.
- Secrets per env (`wrangler secret put`): `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `AUTH_SECRET`, `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL`, `FREELANCER_CLIENT_ID`, `FREELANCER_CLIENT_SECRET`, `INGEST_TOKEN`. Redirect URI Google OAuth khai báo theo domain staging/production.

## Bước 2 — Google Auth (6.5)
Flow OAuth 2.0 bằng `arctic`: `/api/auth/login` → Google consent → `/api/auth/callback` (verify state, upsert `users`, tạo session trong D1, set cookie httpOnly) + middleware bảo vệ các route private (dashboard, upload, tailor) + logout. Trang login + hiển thị avatar/tên ở header.

## Bước 3 — F1 CV Ingestion
API `POST /api/cv` (upload → R2 → parse → LLM extract structured profile: skills, kinh nghiệm, học vấn, dự án → D1, khóa `user_id`) + trang upload wizard + quản lý profile.

## Bước 4 — F2 Job Ingestion
Thư mục `src/ingest/adapters/` với interface chung (`fetchJobs(): NormalizedJob[]`): freelancer.ts, vlance.ts, remoteok.ts, remotive.ts, manual.ts. Endpoint `POST /api/jobs/sync` (bảo vệ bằng INGEST_TOKEN) + cron worker gọi cùng logic. Dedupe theo `source+external_id`.

## Bước 5 — F3 Matching
Prefilter bằng SQL (keyword/skills) → top-N job → LLM chấm điểm từng cặp (score, matched_skills, missing_skills, reasons) với zod schema → lưu `matches` → UI `/dashboard` hiển thị job theo điểm giảm dần + breakdown.

## Bước 6 — F4 Gap Analysis & Roadmap
Từ match: LLM sinh lộ trình học cho kỹ năng thiếu (bước, tài nguyên, ước lượng thời gian) → UI trong trang job detail.

## Bước 7 — F5 Tailored CV & Export
`POST /api/tailor/:jobId` → LLM viết lại CV theo JD (không bịa thông tin) → render template A4 print-CSS → preview + xuất PDF (client print; sau này Browser Rendering).

## Bước 8 — CI/CD + kiểm thử
- GitHub Actions: build + test trên PR; merge main → deploy staging; duyệt tay → production; `wrangler d1 migrations apply` theo env.
- Test: unit (parser, normalizer, schema scoring, auth session), E2E luồng: login → upload CV mẫu → sync job → match → roadmap → export.

## Rủi ro & lưu ý
- vLance có thể chặn crawler → fallback là manual import; crawl giới hạn tần suất, tuân thủ robots.txt.
- Chi phí LLM: prefilter SQL trước khi gọi LLM, cache kết quả match, giới hạn số job mỗi lần chạy.
- D1 giới hạn ~1MB/row: mô tả job lưu rút gọn, full text đẩy R2 khi quá dài.
- Cần tạo Google OAuth client (Web application) với redirect URI của staging + production trước khi test auth.
- Freelancer.com API cần đăng ký app OAuth2 miễn phí trước khi adapter chạy thật.
- PDF server-side cần Workers Paid — MVP không phụ thuộc.

## Tiến hành
Thực hiện theo thứ tự Bước 0 → 8, mỗi bước xong: test + cập nhật FDD/user-stories/decisions (nếu có thay đổi quyết định) + **commit riêng** (đúng quy tắc self-evolve trong AGENTS.md).
