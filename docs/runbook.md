# CV-Match — Runbook vận hành

> Hướng dẫn từng bước dựng hạ tầng Cloudflare, cấu hình secrets, deploy và vận hành CV-Match trên 2 môi trường **staging** và **production**.
>
> Ràng buộc (ADR-004): mọi lệnh deploy / migration / secret **phải** chỉ định `--env staging` hoặc `--env production`. Secrets không bao giờ commit vào repo.

## Mục lục

1. [Tạo tài nguyên Cloudflare](#1-tạo-tài-nguyên-cloudflare)
2. [Apply D1 migrations](#2-apply-d1-migrations)
3. [Set secrets per environment](#3-set-secrets-per-environment)
4. [OAuth providers](#4-oauth-providers)
5. [Email xác minh và đặt lại mật khẩu](#5-email-xác-minh-và-đặt-lại-mật-khẩu)
6. [Freelancer.com API](#6-freelancercom-api)
7. [LLM keys](#7-llm-keys)
8. [Deploy](#8-deploy)
9. [Pipeline phát hành (CI/CD)](#9-pipeline-phát-hành-cicd)

---

## 1. Tạo tài nguyên Cloudflare

Yêu cầu: đã cài dependency (`npm install`) và đăng nhập wrangler (`npx wrangler login`) hoặc có `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` trong biến môi trường.

### 1.1 Tạo D1 database

```bash
npx wrangler d1 create cvmatch-staging
npx wrangler d1 create cvmatch-production
```

Mỗi lệnh in ra `database_id`. Mở 2 file config và thay **tất cả** placeholder `TODO_REPLACE_AFTER_wrangler_d1_create` bằng id thật (4 chỗ):

- `wrangler.jsonc` — `env.staging.d1_databases[0].database_id` và `env.production.d1_databases[0].database_id`
- `wrangler.ingest.jsonc` — 2 env dùng **chung** D1 database với app chính cùng môi trường, điền cùng id tương ứng

### 1.2 Tạo R2 bucket

```bash
npx wrangler r2 bucket create cvmatch-staging
npx wrangler r2 bucket create cvmatch-production
```

Tên bucket đã khớp sẵn trong `wrangler.jsonc` — không cần sửa gì. (Nếu tài khoản chưa bật R2: bật trong Dashboard → R2; gói free 10 GB/tháng là đủ MVP.)

## 2. Apply D1 migrations

```bash
# Local dev (workerd cục bộ qua wrangler dev / astro dev)
npm run migrate:local                # wrangler d1 migrations apply cvmatch-staging --env staging --local

# Staging (remote D1)
npm run migrate:staging:remote       # ... apply cvmatch-staging --env staging --remote

# Production (remote D1)
npm run migrate:production:remote    # ... apply cvmatch-production --env production --remote
```

Lưu ý: CI/CD **tự động** apply migrations `--remote` cho môi trường tương ứng trước mỗi lần deploy (xem `.github/workflows/deploy.yml`). Chạy tay chỉ cần khi muốn migrate độc lập với deploy.

## 3. Set secrets per environment

Local dev: copy `.dev.vars.example` → `.dev.vars` và điền giá trị (không commit `.dev.vars`).

Môi trường deploy: set bằng `wrangler secret put`. Danh sách đầy đủ:

| Secret | Dùng để | Bắt buộc |
|---|---|---|
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google OAuth login (mục 4) | Có |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | GitHub OAuth login (mục 4) | Cần để bật GitHub |
| `RESEND_API_KEY` | Email xác minh / đặt lại mật khẩu (mục 5) | Cần để bật email/password |
| `AUTH_SECRET` | Ký/mã hóa OAuth state + session — chuỗi ngẫu nhiên ≥ 32 ký tự | Có |
| `GEMINI_API_KEY` | LLM bulk — primary (Gemini AI Studio) | Ít nhất 1 key bulk |
| `GROQ_API_KEY` | LLM bulk — fallback (console.groq.com) | Ít nhất 1 key bulk |
| `MISTRAL_API_KEY` | LLM bulk — fallback tuỳ chọn | Tuỳ chọn |
| `CEREBRAS_API_KEY` | LLM bulk — fallback tuỳ chọn | Tuỳ chọn |
| `PREMIUM_LLM_BASE_URL` / `PREMIUM_LLM_API_KEY` / `PREMIUM_LLM_MODEL` | LLM premium viết CV (mục 7); thiếu → fallback về bulk | Tuỳ chọn |
| `FREELANCER_CLIENT_ID` / `FREELANCER_CLIENT_SECRET` | Freelancer.com API (mục 6) | Cần cho nguồn freelancer |
| `INGEST_TOKEN` | Bảo vệ endpoint `POST /api/jobs/sync` | Có |

`AUTH_EMAIL_FROM` và `AUTH_BASE_URL` không phải secret; cấu hình trong `vars` của từng environment trong `wrangler.jsonc`. Dùng đúng origin public đang chạy app.

### App chính (`wrangler.jsonc`)

```bash
for SECRET in GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET GITHUB_CLIENT_ID GITHUB_CLIENT_SECRET RESEND_API_KEY AUTH_SECRET GEMINI_API_KEY GROQ_API_KEY FREELANCER_CLIENT_ID FREELANCER_CLIENT_SECRET INGEST_TOKEN; do
  npx wrangler secret put "$SECRET" --env staging
  npx wrangler secret put "$SECRET" --env production
done
# Tuỳ chọn (chạy khi dùng):
#   MISTRAL_API_KEY, CEREBRAS_API_KEY,
#   PREMIUM_LLM_BASE_URL, PREMIUM_LLM_API_KEY, PREMIUM_LLM_MODEL
```

### Ingest worker (`wrangler.ingest.jsonc`)

Ingest worker chạy cron `0 */6 * * *` và gọi thẳng `syncAll` (không HTTP tới app chính) — **không cần `INGEST_TOKEN`**. Nguồn Freelancer cần OAuth secret; secret là **per-worker** nên phải set riêng cho worker này (set trên app chính không ăn sang):

```bash
npx wrangler secret put FREELANCER_CLIENT_ID --config wrangler.ingest.jsonc --env staging
npx wrangler secret put FREELANCER_CLIENT_SECRET --config wrangler.ingest.jsonc --env staging
# và tương tự với --env production khi đưa worker lên production
```

Thiếu 2 secret này thì nguồn freelancer ghi `sync_runs` lỗi "Freelancer OAuth thất bại" mỗi lần chạy — các nguồn khác (RemoteOK/Remotive/vLance) vẫn bình thường.

Sau khi set secret, deploy worker (không deploy thì cron không tồn tại):

```bash
npx wrangler deploy --config wrangler.ingest.jsonc --env staging
npx wrangler deploy --config wrangler.ingest.jsonc --env production
```

Khuyến nghị bảo mật: `AUTH_SECRET` (app chính) nên **khác nhau** giữa staging và production.

## 4. OAuth providers

1. Vào [console.cloud.google.com](https://console.cloud.google.com) → tạo/chọn project.
2. **APIs & Services → OAuth consent screen**: cấu hình (External), thêm email test user nếu app ở chế độ Testing.
3. **APIs & Services → Credentials → Create credentials → OAuth client ID** → loại **Web application**.
4. Điền **Authorized redirect URIs** (thay `<your-subdomain>` bằng subdomain workers.dev của account — xem trong Dashboard → Workers & Pages; nếu dùng custom domain thì thay bằng domain thật):

```text
http://localhost:4321/api/auth/callback                                      # dev
https://cv-match-staging.<your-subdomain>.workers.dev/api/auth/callback      # staging
https://cv-match-production.<your-subdomain>.workers.dev/api/auth/callback   # production
```

5. Copy **Client ID** / **Client secret** → secrets `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` (mục 3) và `.dev.vars` cho local.

### GitHub OAuth App

1. Tạo OAuth App tại GitHub Developer Settings → OAuth Apps.
2. Đặt callback URL theo từng môi trường:

```text
http://localhost:4321/api/auth/github/callback
https://<staging-domain>/api/auth/github/callback
https://<production-domain>/api/auth/github/callback
```

3. Lưu Client ID và Client secret vào `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` cho local, staging và production. App chỉ xin quyền đọc hồ sơ và email; tài khoản phải có email chính đã xác minh.

## 5. Email xác minh và đặt lại mật khẩu

1. Tạo API key tại [Resend](https://resend.com/api-keys) và thêm domain gửi đã xác minh.
2. Lưu key thành secret `RESEND_API_KEY` per environment.
3. Đặt `AUTH_EMAIL_FROM` (ví dụ `VIECNHANHAI <no-reply@yourdomain.com>`) và `AUTH_BASE_URL` trong `.dev.vars` local hoặc `vars` đúng environment trong `wrangler.jsonc`. `AUTH_BASE_URL` phải là origin HTTPS chính xác; local dùng `http://localhost:4321`.
4. Link xác minh có hạn 30 phút, chỉ dùng một lần. Email chưa xác minh không thể đăng nhập. Sau khi reset mật khẩu, các session cũ bị thu hồi.
5. Người dùng đã đăng nhập tự đổi mật khẩu tại `/profile` (ADR-034): bắt buộc mật khẩu hiện tại, rate limit 10 lần/15 phút; đổi xong thu hồi mọi session khác, giữ session hiện tại. Tài khoản Google/GitHub không có mật khẩu (không dùng luồng này).

## 6. Freelancer.com API

1. Đăng ký app tại [developers.freelancer.com](https://developers.freelancer.com) (miễn phí) — tạo OAuth 2.0 application.
2. Lấy client id / client secret → secrets `FREELANCER_CLIENT_ID` / `FREELANCER_CLIENT_SECRET` (mục 3).
3. Các nguồn còn lại không cần key: RemoteOK + Remotive là API public; vLance là crawler best-effort (tôn trọng robots.txt); import JSON/CSV thủ công trong app.

## 7. LLM keys

Tier **bulk** (extract profile, matching, roadmap) — free tier rotation, điền ít nhất 1:

- **Gemini** (primary): tạo key tại [aistudio.google.com/apikey](https://aistudio.google.com/apikey) → `GEMINI_API_KEY`
- **Groq** (fallback): tạo key tại [console.groq.com/keys](https://console.groq.com/keys) → `GROQ_API_KEY`
- **Tuỳ chọn**: Mistral ([console.mistral.ai](https://console.mistral.ai)) → `MISTRAL_API_KEY`; Cerebras ([cloud.cerebras.ai](https://cloud.cerebras.ai)) → `CEREBRAS_API_KEY`

Tier **premium** (viết CV tailored) — provider trả phí, endpoint OpenAI-compatible. Mặc định GLM/Z.ai:

```text
PREMIUM_LLM_BASE_URL = https://api.z.ai/api/paas/v4
PREMIUM_LLM_API_KEY  = <key từ z.ai / provider tuỳ chọn>
PREMIUM_LLM_MODEL    = <tên model, ví dụ model GLM hiện hành>
```

Thiếu bộ `PREMIUM_LLM_*` → adapter tự fallback về tier bulk (ADR-007).

## 8. Deploy

### 7.1 App chính

```bash
npm run deploy:staging      # = astro build && wrangler deploy --env staging
npm run deploy:production   # = astro build && wrangler deploy --env production
```

### 7.2 Deploy ingest worker (cron 6h)

Ingest worker được bundle trực tiếp từ `workers/ingest.ts` (không cần `astro build`). Lưu ý `--config`:

```bash
npx wrangler deploy --config wrangler.ingest.jsonc --env staging
npx wrangler deploy --config wrangler.ingest.jsonc --env production
```

Cron trigger: `0 */6 * * *` (mỗi 6 giờ) — khai báo trong `wrangler.ingest.jsonc`.

### 7.2b Deploy MCP worker (`wrangler.mcp.jsonc`, ADR-064)

CI (deploy.yml) tự deploy worker này cùng app chính khi push main. Deploy thủ công khi cần:

```bash
npx wrangler deploy --config wrangler.mcp.jsonc --env staging
npx wrangler deploy --config wrangler.mcp.jsonc --env production
```

Tool `run_match` gọi LLM tier bulk nên worker cần secret LLM **riêng** (per-worker, không kế thừa từ app chính) — thiếu thì tools đọc vẫn chạy, chỉ run_match báo failed:

```bash
npx wrangler secret put BULK_LLM_BASE_URL --config wrangler.mcp.jsonc --env staging
npx wrangler secret put BULK_LLM_API_KEY --config wrangler.mcp.jsonc --env staging
npx wrangler secret put BULK_LLM_MODEL --config wrangler.mcp.jsonc --env staging
# hoặc free tier: GEMINI_API_KEY / GROQ_API_KEY / MISTRAL_API_KEY / CEREBRAS_API_KEY
```

Sau deploy lần đầu, điền URL workers.dev của worker vào var `MCP_PUBLIC_URL` của **app chính** (wrangler.jsonc env tương ứng) để trang `/mcp` hiển thị endpoint. Smoke-test: `curl -s -X POST https://<mcp-host>/ -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}'` → 401 thiếu token là đúng.

### 7.3 Sync job thủ công (không đợi cron)

```bash
# Header Origin là BẮT BUỘC khi gọi từ curl/CI: Astro 5 bật CSRF origin-check
# cho POST form — thiếu Origin sẽ bị 403. Giá trị Origin phải trùng host đích.
curl -X POST https://<staging-host>/api/jobs/sync \
  -H "Origin: https://<staging-host>" \
  -H "x-ingest-token: <GIÁ_TRỊ_INGEST_TOKEN>"

# production: thay <staging-host> bằng host production
```

Xem log tại Dashboard → Workers → chọn worker → Logs (hoặc `npx wrangler tail`).

## 9. Pipeline phát hành (CI/CD)

Luồng chuẩn:

1. **Pull request** → workflow **CI** (`.github/workflows/ci.yml`): `npm ci` → `tsc --noEmit` → `vitest` → `astro build`. Không cần secrets, không đụng tài nguyên Cloudflare.
2. **Merge vào `main`** → workflow **Deploy** (`.github/workflows/deploy.yml`) tự chạy job `deploy-staging`: build → `d1 migrations apply cvmatch-staging --env staging --remote` → `wrangler deploy --env staging`.
3. **Production** → chạy thủ công: tab **Actions → Deploy → Run workflow** (`workflow_dispatch`). Job `deploy-production` gắn GitHub environment `production` và chỉ chạy sau khi được duyệt tay.

### Thiết lập lần đầu cho CI/CD

**GitHub secrets** (repo → Settings → Secrets and variables → Actions → New repository secret):

| Secret | Giá trị |
|---|---|
| `CLOUDFLARE_API_TOKEN` | Custom token với quyền: `Workers Scripts:Edit`, `D1:Edit`, `R2:Edit`, `Account Settings:Read` |
| `CLOUDFLARE_ACCOUNT_ID` | Account ID — xem tại Dashboard → Workers & Pages, hoặc chạy `npx wrangler whoami` |

**GitHub environment** (repo → Settings → Environments):

- Tạo environment tên `production` → bật **Required reviewers** và chọn người duyệt → mỗi lần `workflow_dispatch` sẽ phải approve trước khi job chạy.
- (Tuỳ chọn) giới hạn branch: chỉ `main` được deploy vào environment này.
