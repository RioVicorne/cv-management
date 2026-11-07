# CV-Match — Runbook chuyển domain go-to-market (viecnhanhai.com)

> Kế hoạch chuyển production sang domain thương mại **viecnhanhai.com** (brand VIECNHANHAI, ADR-182). Tài liệu này là **kế hoạch — chưa thực thi**. Production là môi trường deploy-gated: mọi lệnh `--env production` chỉ chạy khi owner ra lệnh trong hội thoại (Hard constraint #14).
>
> Ngày lập: 2026-11-07. Trạng thái lúc lập: staging = `app.khoa.engineer`, production = `cv-match-production.cv-match.workers.dev` (chưa có custom domain), MCP staging = `mcp.khoa.engineer`.

## ✅ Thực thi ngày 07/11/2026 (owner ra lệnh "deploy lên domain mới")

Deploy xong, smoke pass: `https://viecnhanhai.com` 200 + health production ok (d1/r2), `www` 200, `mcp.viecnhanhai.com` custom domain gắn (worker sống, trả `not_found` vì `MCP_ENABLED=false` production như thiết kế), well-known issuer = `https://viecnhanhai.com`. Khác kế hoạch ở 3 điểm:

1. **Apex + www dùng CLASSIC ROUTE** (`"viecnhanhai.com/*"`, `"www.viecnhanhai.com/*"`), KHÔNG phải `custom_domain: true`. Lý do: zone có sẵn record A/AAAA proxied do Cloudflare sinh lúc add site (kèm SPF email-forwarding Namecheap) → Workers custom domain từ chối hostname có record (code 100117); token wrangler thiếu scope `dns_records:edit` không xóa được. Route Workers đè lên origin proxied, không cần đụng DNS. Nếu sau này dọn record (cần token DNS Edit hoặc dashboard) có thể chuyển về custom domain.
2. **www serve app trực tiếp** (route thứ 2), chưa có Redirect Rule 301 → apex. SEO canonical thuộc Phase 3.
3. **`"workers_dev": true` phải khai báo tường minh** — wrangler mặc định TẮT workers.dev khi config có `routes` (lần deploy đầu quên → production mù URL ~2 phút, lỗi 1042). Đã thêm vào config làm đường rollback sống song song.

Còn chờ owner (console, ngoài repo): Google Console thêm redirect URI `https://viecnhanhai.com/api/auth/callback` (giữ URI cũ); GitHub OAuth App thứ 2 (callback `https://viecnhanhai.com/api/auth/github/callback`) + secrets; Resend giữ sender `no-reply@khoa.engineer` (option A) hoặc verify domain mới; quyết định bật `MCP_ENABLED` production. Passkey cũ (rpID workers.dev) không dùng được trên domain mới — user đăng ký lại.

**Bổ sung cùng ngày — owner bỏ hẳn domain khoa.engineer, chuyển TOÀN BỘ staging (14:32):** `staging.viecnhanhai.com` + `mcp-staging.viecnhanhai.com` deploy xong (custom domain, giữ routes cũ song song; smoke pass, health + MCP unauthorized đúng thiết kế). Passkey staging gắn rpID `app.khoa.engineer` gãy trên domain mới. **Phải làm trước khi khoa.engineer hết hạn/sẽ chết:**

1. **`llm.khoa.engineer` (gateway gpt-load) — account Cloudflare này KHÔNG có worker nào tên đó** (chỉ 5 worker repo: app×2, mcp×2, ingest). Gateway deploy ngoài account → owner tự chuyển sang `llm.viecnhanhai.com` (redeploy hoặc DNS record trỏ về chỗ gpt-load đang chạy). Secrets `BULK_LLM_BASE_URL`/`PREMIUM_LLM_BASE_URL` (staging+prod) đang trỏ llm.khoa.engineer — domain chết thì TOÀN BỘ tính năng AI chết.
2. **Resend**: verify `viecnhanhai.com` → records Resend đưa. ⚠️ zone đã có TXT SPF của Namecheap email-forwarding (`spf.efwd.registrar-servers.com`) — GỘP include vào 1 record SPF duy nhất, đừng tạo 2 record SPF riêng. Sau đó đổi secret `AUTH_EMAIL_FROM` 2 env.
3. **Google Console** (thêm, giữ URI cũ): JS origins + redirect URIs cho `https://viecnhanhai.com` và `https://staging.viecnhanhai.com` (+ `www` nếu login qua www).
4. **GitHub**: OAuth App thứ 2 callback `https://viecnhanhai.com/api/auth/github/callback`.
5. **Tunnel dev** `localhost.khoa.engineer`: đổi public hostname sang `*.viecnhanhai.com` trong Zero Trust dashboard; xong báo agent sửa `allowedHosts` trong `astro.config.mjs`.
6. **Sau khi mọi thứ ổn định**: bỏ routes cũ (`app.khoa.engineer`, `mcp.khoa.engineer`) khỏi 2 wrangler config + dọn hosts CSP `form-action`, rồi mới bỏ zone/gia hạn khoa.engineer.

## Mục lục

1. [Mục tiêu & phạm vi](#1-mục-tiêu--phạm-vi)
2. [Nguyên tắc cutover](#2-nguyên-tắc-cutover)
3. [Hiện trạng: cái gì gắn với domain nào](#3-hiện-trạng-cái-gì-gắn-với-domain-nào)
4. [Phase 0 — Mua & chuẩn bị domain](#4-phase-0--mua--chuẩn-bị-domain)
5. [Phase 1 — Chuẩn bị code (làm trước, không cần đợi domain)](#5-phase-1--chuẩn-bị-code-làm-trước-không-cần-đợi-domain)
6. [Phase 2 — Checklist cutover production](#6-phase-2--checklist-cutover-production)
7. [Phase 3 — Sau cutover](#7-phase-3--sau-cutover)
8. [Rollback](#8-rollback)

---

## 1. Mục tiêu & phạm vi

| Môi trường | Trước | Sau |
|---|---|---|
| Production (app) | `cv-match-production.cv-match.workers.dev` | `viecnhanhai.com` + `www.viecnhanhai.com` (redirect → apex); URL workers.dev **giữ sống song song** làm đường rollback |
| Production (MCP) | chưa deploy riêng | `mcp.viecnhanhai.com` |
| Staging (app + MCP) | `app.khoa.engineer` / `mcp.khoa.engineer` | **giữ nguyên** — môi trường dev/test không GTM |
| LLM gateway | `llm.khoa.engineer` | **KHÔNG đụng** — domain riêng của gateway, base URL nằm trong secrets `BULK_LLM_BASE_URL` / `PREMIUM_LLM_BASE_URL` |
| Email sender | `no-reply@khoa.engineer` (Resend đã verify) | chuyển dần sang `no-reply@viecnhanhai.com` (xem Phase 2 bước 4) |

Dev tunnels (`localhost.khoa.engineer`, `dev.khoa.engineer` — Cloudflare Zero Trust + `astro.config.mjs` `allowedHosts`) không đổi.

## 2. Nguyên tắc cutover

1. **Zero-downtime bằng song song:** thêm route/URI mới *trước khi* bỏ bất cứ thứ gì. Custom domain của wrangler tự tạo DNS + cert; workers.dev cũ vẫn sống.
2. **Code tự thích nghi origin** — OAuth callback, passkey rpID, MCP well-known, cookie, `assertSameOrigin` đều suy từ request URL (`src/lib/api.ts` `effectiveOrigin`, `src/lib/auth/passkey.ts` `passkeyRp`, `src/pages/api/auth/*`). Không có gì hardcode domain app ngoài danh sách ở mục 3.
3. **Mọi lệnh production có `--env production`**, deploy do owner trigger (CI chỉ tự deploy staging khi push main).
4. **Không đổi tên tài nguyên nội bộ** (`cvmatch-*` D1/R2, worker `cv-match-mcp`) — chỉ đổi hostname trỏ tới.

## 3. Hiện trạng: cái gì gắn với domain nào

### 3.1 Tự thích nghi (không phải sửa khi đổi domain)

| Bề mặt | Vị trí |
|---|---|
| Same-origin check + CORS | `src/lib/api.ts` (`effectiveOrigin`, `assertSameOrigin`, `PUBLIC_POST_CORS` wildcard) |
| Google/GitHub callback URL | `src/pages/api/auth/login.ts`, `callback.ts`, `github/login.ts`, `github/callback.ts` — build từ request origin |
| Passkey rpID/origin (đăng ký **mới**) | `src/lib/auth/passkey.ts` `passkeyRp()` |
| MCP well-known + issuer | `src/lib/mcp/server.ts`, `src/pages/.well-known/oauth-authorization-server.ts` |
| Cookie session/admin | host-only, không thuộc tính `domain` (`src/lib/auth/session.ts`, `src/pages/api/admin/login.ts`) — user domain cũ không bị rò cookie sang domain mới |

### 3.2 Hardcode trong repo (phải sửa khi cutover)

| Vị trí | Nội dung hiện tại | Sửa thành |
|---|---|---|
| `src/middleware.ts:41` | CSP `form-action 'self' https://app.khoa.engineer https://mcp.khoa.engineer` | thêm `https://viecnhanhai.com https://mcp.viecnhanhai.com` (giữ hosts cũ trong giai đoạn chuyển, dọn sau) |
| `wrangler.jsonc` env.production | chưa có `routes` | thêm `{ "pattern": "viecnhanhai.com", "custom_domain": true }` (+ redirect www xem bước 2 Phase 2) |
| `wrangler.jsonc:121` | `AUTH_BASE_URL = https://cv-match-production.cv-match.workers.dev` | `https://viecnhanhai.com` |
| `wrangler.jsonc` env.production | chưa có `MCP_PUBLIC_URL` | thêm `https://mcp.viecnhanhai.com` |
| `wrangler.mcp.jsonc` env.production:59 | `MCP_APP_URL = ...workers.dev` | `https://viecnhanhai.com`; thêm route `mcp.viecnhanhai.com` |
| `wrangler.jsonc:77` + `wrangler.mcp.jsonc:43` (staging) | `app.khoa.engineer` | giữ nguyên |

### 3.3 Config ngoài repo (must-do trên provider console)

| Provider | Việc |
|---|---|
| Cloudflare DNS | zone `viecnhanhai.com` trên account hiện tại; custom domain wrangler tự tạo record |
| Google Cloud Console | thêm Authorized redirect URI `https://viecnhanhai.com/api/auth/callback` vào OAuth client hiện có (**giữ URI cũ**) |
| GitHub | OAuth App bị kẹt **1 callback/app** → tạo OAuth App **thứ 2** với callback `https://viecnhanhai.com/api/auth/github/callback`, set secrets `GITHUB_CLIENT_ID`/`GITHUB_CLIENT_SECRET` env production |
| Resend | verify domain `viecnhanhai.com` (SPF/DKIM/DMARC records) nếu đổi sender; `AUTH_EMAIL_FROM` là secret per env |
| MCP clients (Claude/ChatGPT/Cursor) | user tự trỏ connector về `https://mcp.viecnhanhai.com/mcp` — endpoint cũ ngừng hoạt động sau khi bỏ route |

## 4. Phase 0 — Mua & chuẩn bị domain

1. Mua `viecnhanhai.com` (registrar bất kỳ; ~10 USD/năm).
2. Thêm site vào Cloudflare (account hiện tại, Free plan đủ): **Add a domain** → chọn plan → Cloudflare quét NS → đổi nameserver tại registrar theo hướng dẫn.
3. Chờ zone active (thường < 1 giờ). Kiểm tra: `npx wrangler zones list` hoặc dashboard hiển thị zone Active.

Không cần tạo DNS record tay — bước deploy Phase 2 dùng `custom_domain: true` sẽ tự tạo.

## 5. Phase 1 — Chuẩn bị code (làm trước, không cần đợi domain)

Các commit an toàn, deploy staging bình thường:

1. **CSP form-action** — sửa `src/middleware.ts:41` thành:
   ```
   "form-action 'self' https://app.khoa.engineer https://mcp.khoa.engineer https://viecnhanhai.com https://mcp.viecnhanhai.com",
   ```
2. *(Tùy chọn, nên làm cho GTM SEO — hiện repo chưa có gì)* `public/robots.txt`, sitemap (`@astrojs/sitemap` cần `site` trong `astro.config.mjs`), thẻ canonical/OG trong `src/layouts/Base.astro`. Đây là việc mới, không thuộc cutover — làm riêng trước hoặc sau cutover đều được.

## 6. Phase 2 — Checklist cutover production

> ⚠️ Từ bước này trở đi là thao tác production — chỉ chạy khi owner ra lệnh.

1. **Routes + vars trong repo:**
   - `wrangler.jsonc` env.production: thêm `routes: [{ "pattern": "viecnhanhai.com", "custom_domain": true }]`; `AUTH_BASE_URL` → `https://viecnhanhai.com`; thêm `MCP_PUBLIC_URL = https://mcp.viecnhanhai.com`.
   - `wrangler.mcp.jsonc` env.production: `MCP_APP_URL` → `https://viecnhanhai.com`; thêm route `{ "pattern": "mcp.viecnhanhai.com", "custom_domain": true }`.
   - **www:** Cloudflare dashboard → `viecnhanhai.com` → Rules → Redirect Rule: `www.viecnhanhai.com/*` → `https://viecnhanhai.com/$1` (301). Record `www` tạo loại proxied trong dashboard.
2. **Google Console:** OAuth client → Authorized redirect URIs → thêm `https://viecnhanhai.com/api/auth/callback` (giữ URI cũ). Lưu ngay, không cần chờ deploy.
3. **GitHub:** tạo OAuth App thứ 2 (callback `https://viecnhanhai.com/api/auth/github/callback`) → `npx wrangler secret put GITHUB_CLIENT_ID --env production` + `GITHUB_CLIENT_SECRET`.
4. **Email:** 2 lựa chọn —
   - **A (gọn, khuyến nghị lúc đầu):** giữ sender `no-reply@khoa.engineer` (Resend đã verify sẵn) — không phải đợi verify domain mới. Đổi chỉ display name: `npx wrangler secret put AUTH_EMAIL_FROM --env production` với giá trị `VIECNHANHAI <no-reply@khoa.engineer>`.
   - **B (chuyên nghiệp hơn cho GTM):** Resend → Domains → Add `viecnhanhai.com` → thêm DNS records theo hướng dẫn → chờ verified → `AUTH_EMAIL_FROM = VIECNHANHAI <no-reply@viecnhanhai.com>`.
5. **Secrets khác:** rà lại `.dev.vars.example` — không secret nào khác chứa hostname app.
6. **Deploy (owner ra lệnh):**
   ```bash
   npx wrangler deploy --env production          # app — tự tạo DNS + cert cho viecnhanhai.com
   npx wrangler deploy --config wrangler.mcp.jsonc --env production
   ```
   Migrations không cần chạy lại (production đã ở migration mới nhất).
7. **Smoke production:**
   ```bash
   curl -sI https://viecnhanhai.com/ | head -5
   curl -s https://viecnhanhai.com/login | grep -o "VIECNHANHAI" | head -1
   curl -sI https://mcp.viecnhanhai.com/mcp | head -3
   curl -s https://viecnhanhai.com/.well-known/oauth-authorization-server | head -c 300   # issuer phải là https://viecnhanhai.com
   ```
   Login thử Google + GitHub + email verification (link trong email phải trỏ `https://viecnhanhai.com/...` — kiểm tra `AUTH_BASE_URL` đã vào env: `npx wrangler deployments list --env production | head`).

## 7. Phase 3 — Sau cutover

- **Session:** cookie host-only → ai đang đăng nhập ở workers.dev phải đăng nhập lại. Thông báo trước nếu đã có user thật.
- **Passkey:** credential cũ gắn rpID `cv-match-production.cv-match.workers.dev` → **không dùng được** trên domain mới, user đăng ký lại passkey. Không có migration (rpID nằm trong credential id của authenticator).
- **MCP connectors:** connector đang trỏ `https://mcp.khoa.engineer/mcp` hay workers.dev phải trỏ lại `https://mcp.viecnhanhai.com/mcp` (mcp production trước giờ chưa có domain riêng — chỉ workers.dev).
- **Dọn CSP** sau khi chắc chắn không ai còn dùng domain cũ: bỏ hosts workers.dev/app.khoa.engineer khỏi `form-action` nếu muốn (giữ `app.khoa.engineer` vì staging vẫn dùng).
- **SEO GTM (việc mới, làm sau cutover):** `site` trong `astro.config.mjs` = `https://viecnhanhai.com`, sitemap, canonical/OG tags, Google Search Console submit sitemap, Cloudflare Web Analytics (beacon đã có trong CSP ADR-098).

## 8. Rollback

Vì workers.dev URL vẫn sống song song (không bị bỏ):

1. Đổi `AUTH_BASE_URL` (và `MCP_APP_URL`) về `https://cv-match-production.cv-match.workers.dev` trong config, redeploy `--env production`.
2. Google/GitHub URI cũ chưa từng bị xoá (nguyên tắc song song) → OAuth tiếp tục hoạt động qua workers.dev.
3. Domain mới trỏ nhầm vẫn chỉ là DNS/route dư — gỡ route khỏi config + redeploy; DNS do wrangler tạo có thể xóa trong dashboard Cloudflare.
4. Không có dữ liệu cần rollback: D1/R2/secrets gắn worker, không gắn domain.
